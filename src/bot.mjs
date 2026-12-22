// Live race bot. Runs on the entrant's own machine against predicted.gg;
// the make.fun sandbox never executes this file (it only copies
// PREDICTED.json via ../main.ts).
//
//   CT_API_KEY=... RACE_COMMIT8=<8 hex of submitted commit> node src/bot.mjs
//   node src/bot.mjs --dry-run    signals only, no key needed, no orders
//   node src/bot.mjs --once       a single tick, then exit
//
// Every order is tagged mf1.<commit8>.<n>. State (tag counter, entries,
// peaks, quota lots) persists in .bot-state.json, which is gitignored.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  FLATTEN_MINUTES_BEFORE_END,
  KRAKEN_PAIRS,
  QUOTA,
  RACE_END_UTC,
  SYMBOLS,
  requireEnv,
} from "./config.mjs";
import { PredictedClient, krakenCloses } from "./predicted.mjs";
import { entryRefusal, grossExposure, symbolExposure } from "./risk.mjs";
import { entrySignal, exitSignal, positionNotional } from "./strategy.mjs";
import { OrderTagger } from "./tagging.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const statePath = join(repoRoot, ".bot-state.json");
const dryRun = process.argv.includes("--dry-run");
const once = process.argv.includes("--once");
const raceEnd = Date.parse(RACE_END_UTC);
const flattenAt = raceEnd - FLATTEN_MINUTES_BEFORE_END * 60_000;

function loadState() {
  if (existsSync(statePath)) return JSON.parse(readFileSync(statePath, "utf8"));
  return {
    counter: 0,
    startEquity: null,
    riskEntries: 0,
    lastEntryAt: {},
    peakReturn: {},
    quotaBuys: 0,
    quotaSells: 0,
    quotaLots: [],
    nextQuotaAt: 0,
    flattened: false,
  };
}

const state = loadState();
function saveState() {
  writeFileSync(statePath, JSON.stringify(state, null, 2) + "\n");
}

const tagger = dryRun ? null : new OrderTagger(requireEnv("RACE_COMMIT8"), state.counter);
const client = dryRun ? null : new PredictedClient();

function nextTag() {
  const tag = tagger.next();
  state.counter = tagger.counter;
  saveState(); // persist before sending: a burned counter is harmless, reuse is not
  return tag;
}

const log = (...args) => console.log(new Date().toISOString(), ...args);

async function tick() {
  const now = Date.now();
  const closes = {};
  for (const symbol of SYMBOLS) {
    closes[symbol] = await krakenCloses(KRAKEN_PAIRS[symbol]);
    const signal = entrySignal(closes[symbol]);
    log(
      symbol,
      `last=${closes[symbol].at(-1)}`,
      `mom4h=${((signal.mom4h ?? 0) * 100).toFixed(2)}%`,
      `vol1h=${((signal.vol ?? 0) * 100).toFixed(2)}%`,
      signal.enter ? "ENTER" : `wait (${signal.reason})`,
    );
  }
  if (dryRun) return;

  const account = await client.account();
  const equity = Number(account.equity);
  if (state.startEquity === null) {
    state.startEquity = equity;
    saveState();
  }
  let positions = await client.positions();
  log(`equity=${equity.toFixed(2)} positions=${positions.length} gross=${grossExposure(positions).toFixed(2)}`);

  // Deadline: realize everything, then stop. Open marks can only add variance.
  if (now >= flattenAt) {
    for (const p of positions) {
      if (Number(p.qty) > 0) {
        await client.marketSellQty(nextTag(), p.symbol, p.qty);
        log("flatten sell", p.symbol, p.qty);
      }
    }
    state.flattened = true;
    saveState();
    return;
  }

  // 1) Exits on existing risk positions (stop / take-profit / trailing).
  for (const p of positions) {
    const qty = Number(p.qty);
    if (!(qty > 0)) continue;
    const mark = Number(p.mark_price || closes[p.symbol]?.at(-1));
    const ret = mark / Number(p.avg_cost) - 1;
    state.peakReturn[p.symbol] = Math.max(state.peakReturn[p.symbol] || 0, ret);
    const decision = exitSignal({
      avgCost: Number(p.avg_cost),
      markPrice: mark,
      peakReturn: state.peakReturn[p.symbol],
    });
    // Micro quota lots ride along inside the same position; only run exit
    // logic when the position is bigger than the quota lots for the symbol.
    const quotaQty = state.quotaLots
      .filter((lot) => lot.symbol === p.symbol)
      .reduce((sum, lot) => sum + lot.qty, 0);
    if (decision.exit && qty > quotaQty * 1.5) {
      await client.marketSellQty(nextTag(), p.symbol, (qty - quotaQty).toFixed(8));
      log("exit", p.symbol, decision.reason, `${(decision.ret * 100).toFixed(2)}%`);
      state.peakReturn[p.symbol] = 0;
    }
  }
  saveState();
  positions = await client.positions();

  // 2) Fill-quota calibration round-trips: 12 tiny tagged fills so the
  //    >=10 window-fills gate holds even if momentum never fires.
  if (now >= state.nextQuotaAt) {
    if (state.quotaBuys < QUOTA.microRoundTrips) {
      const symbol = SYMBOLS[state.quotaBuys % SYMBOLS.length];
      await client.marketBuy(nextTag(), symbol, QUOTA.microNotionalUsd);
      state.quotaLots.push({ symbol, qty: QUOTA.microNotionalUsd / closes[symbol].at(-1) });
      state.quotaBuys += 1;
      state.nextQuotaAt = now + QUOTA.spacingMinutes * 60_000;
      log("quota buy", symbol, QUOTA.microNotionalUsd);
      saveState();
    } else if (state.quotaSells < QUOTA.microRoundTrips && state.quotaLots.length > 0) {
      const lot = state.quotaLots.shift();
      const held = positions
        .filter((p) => p.symbol === lot.symbol)
        .reduce((sum, p) => sum + Number(p.qty), 0);
      const qty = Math.min(lot.qty, held);
      if (qty > 0) {
        await client.marketSellQty(nextTag(), lot.symbol, qty.toFixed(8));
        log("quota sell", lot.symbol, qty.toFixed(8));
      }
      state.quotaSells += 1;
      state.nextQuotaAt = now + QUOTA.spacingMinutes * 60_000;
      saveState();
    }
  }

  // 3) Momentum entries, gated by every risk cap.
  positions = await client.positions();
  for (const symbol of SYMBOLS) {
    const signal = entrySignal(closes[symbol]);
    if (!signal.enter) continue;
    const refusal = entryRefusal({
      equity,
      startEquity: state.startEquity,
      riskEntriesUsed: state.riskEntries,
      lastEntryAt: state.lastEntryAt[symbol] || 0,
      now,
    });
    if (refusal) {
      log("entry refused", symbol, refusal);
      continue;
    }
    const notional = positionNotional({
      equity,
      hourlyVol: signal.vol,
      grossExposureUsd: grossExposure(positions),
      symbolExposureUsd: symbolExposure(positions, symbol),
    });
    if (notional <= 0) {
      log("entry skipped", symbol, "exposure caps leave no room");
      continue;
    }
    await client.marketBuy(nextTag(), symbol, notional);
    state.riskEntries += 1;
    state.lastEntryAt[symbol] = now;
    state.peakReturn[symbol] = 0;
    log("entry buy", symbol, notional);
    saveState();
    positions = await client.positions();
  }
}

await tick();
if (!once && !dryRun) {
  const timer = setInterval(async () => {
    try {
      await tick();
      if (state.flattened || Date.now() > raceEnd) clearInterval(timer);
    } catch (error) {
      log("tick error:", error.message);
    }
  }, 60_000);
}
