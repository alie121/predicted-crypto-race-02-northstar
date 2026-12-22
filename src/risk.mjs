// Portfolio-level risk checks, kept separate from signal math so every
// refusal is explicit and testable.

import { RISK } from "./config.mjs";

export function grossExposure(positions) {
  return positions.reduce((sum, p) => sum + Math.abs(Number(p.market_value || 0)), 0);
}

export function symbolExposure(positions, symbol) {
  return positions
    .filter((p) => p.symbol === symbol)
    .reduce((sum, p) => sum + Math.abs(Number(p.market_value || 0)), 0);
}

// Returns a refusal reason, or null when a new risk entry is allowed.
export function entryRefusal({ equity, startEquity, riskEntriesUsed, lastEntryAt, now }) {
  if (!(equity > 0) || !(startEquity > 0)) return "equity unknown";
  if (equity / startEquity - 1 <= RISK.maxDrawdownStop) {
    return "drawdown circuit breaker tripped";
  }
  if (riskEntriesUsed >= RISK.maxRiskEntries) return "risk entry budget exhausted";
  if (lastEntryAt && now - lastEntryAt < RISK.reentryCooldownMinutes * 60_000) {
    return "re-entry cooldown";
  }
  return null;
}

// Long-only spot guard: this bot never shorts and never uses leverage, so
// a liquidation (score -100) should be structurally impossible.
export function assertLongOnlyOrder(order) {
  if (order.asset_class !== "crypto") throw new Error("refusing non-crypto order");
  if (!["buy", "sell"].includes(order.side)) throw new Error("refusing unknown side");
  if ("leverage" in order) throw new Error("refusing leveraged order");
  return order;
}
