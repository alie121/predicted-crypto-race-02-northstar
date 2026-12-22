// Offline sanity backtest on Kraken hourly closes (last ~30 days).
// This is an approximation of the live 5-minute logic, not a promise: it
// exists to confirm the risk caps keep drawdown small and turnover low.
// Fees/spread are charged at 5 bps per side, deliberately pessimistic for
// BTC/ETH spot. Equity starts at $100,000, matching predicted.gg paper.
//
//   node tools/backtest.mjs

import { KRAKEN_PAIRS, RISK, SYMBOLS } from "../src/config.mjs";
import { krakenCloses } from "../src/predicted.mjs";
import { entrySignal, exitSignal, hourlyVolatility, positionNotional } from "../src/strategy.mjs";

const FEE = 0.0005;
let equity = 100_000;
let peak = equity;
let maxDrawdown = 0;
let trades = 0;
let wins = 0;

const series = {};
for (const symbol of SYMBOLS) {
  series[symbol] = await krakenCloses(KRAKEN_PAIRS[symbol], 60);
}
const bars = Math.min(...SYMBOLS.map((s) => series[s].length));
const open = {}; // symbol -> { qty, avgCost, peakReturn, notional }
const lastEntryBar = {};
const entryBars = []; // live bot allows 6 risk entries per race; mirror as 6 per 24h

for (let i = 60; i < bars; i += 1) {
  let gross = Object.values(open).reduce((sum, p) => sum + p.notional, 0);
  for (const symbol of SYMBOLS) {
    const closes = series[symbol].slice(0, i + 1);
    const price = closes.at(-1);
    const position = open[symbol];
    if (position) {
      const ret = price / position.avgCost - 1;
      position.peakReturn = Math.max(position.peakReturn, ret);
      const decision = exitSignal({
        avgCost: position.avgCost,
        markPrice: price,
        peakReturn: position.peakReturn,
      });
      const heldBars = i - position.entryBar;
      if (decision.exit || heldBars >= 48) {
        const proceeds = position.qty * price * (1 - FEE);
        const pnl = proceeds - position.notional;
        equity += pnl;
        if (pnl > 0) wins += 1;
        trades += 1;
        delete open[symbol];
      }
      continue;
    }
    if (i - (lastEntryBar[symbol] ?? -99) < 2) continue; // 2h re-entry cooldown
    if (entryBars.filter((bar) => i - bar < 24).length >= RISK.maxRiskEntries) continue;
    const signal = entrySignal(closes, 1); // hourly bars
    if (!signal.enter) continue;
    const notional = positionNotional({
      equity,
      hourlyVol: hourlyVolatility(closes, 48, 1),
      grossExposureUsd: gross,
      symbolExposureUsd: 0,
    });
    if (notional <= 0) continue;
    open[symbol] = {
      qty: (notional * (1 - FEE)) / price,
      avgCost: price,
      peakReturn: 0,
      notional,
      entryBar: i,
    };
    gross += notional;
    lastEntryBar[symbol] = i;
    entryBars.push(i);
  }
  const marked =
    equity +
    Object.entries(open).reduce(
      (sum, [symbol, p]) => sum + p.qty * series[symbol][i] - p.notional,
      0,
    );
  peak = Math.max(peak, marked);
  maxDrawdown = Math.max(maxDrawdown, 1 - marked / peak);
}

// Close anything still open at the last price.
for (const [symbol, p] of Object.entries(open)) {
  const price = series[symbol].at(-1);
  equity += p.qty * price * (1 - FEE) - p.notional;
  trades += 1;
}

console.log(`bars=${bars} (~${Math.round(bars / 24)} days hourly) fee=${FEE * 10000}bps/side`);
console.log(`trades=${trades} wins=${wins}`);
console.log(`final equity=${equity.toFixed(2)} return=${((equity / 100_000 - 1) * 100).toFixed(3)}%`);
console.log(`max drawdown=${(maxDrawdown * 100).toFixed(3)}%`);
console.log(`risk caps: gross<=${RISK.maxGrossExposure * 100}% per-symbol<=${RISK.maxPerSymbol * 100}%`);
