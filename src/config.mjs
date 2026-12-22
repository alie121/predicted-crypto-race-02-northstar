// Northstar Steady Momentum — configuration for predicted-crypto-race-02.
//
// Design intent (MPPM gamma=10): the score annualizes two UTC daily splits
// and punishes variance roughly (gamma/2)*sigma^2, so this bot trades small,
// long-only, unlevered spot positions, enters rarely, and keeps most equity
// in cash. A liquidation or ruin split scores -100, so leverage and shorting
// are banned outright in code, not just by convention.

export const COMPETITION_SLUG = "predicted-crypto-race-02";
export const RACE_END_UTC = "2026-12-22T21:15:00Z";
// Flatten everything this many minutes before the deadline so the closing
// equity is realized cash, not a mark that can still move against us.
export const FLATTEN_MINUTES_BEFORE_END = 25;

export const SYMBOLS = ["BTC-USD", "ETH-USD", "SOL-USD"];
// Kraken public pair names for the external price feed (predicted.gg serves
// no quotes; entrants bring their own market data).
export const KRAKEN_PAIRS = { "BTC-USD": "XBTUSD", "ETH-USD": "ETHUSD", "SOL-USD": "SOLUSD" };

export const RISK = {
  // Hard caps, as fractions of current equity.
  maxGrossExposure: 0.15, // never more than 15% of equity in crypto
  maxPerSymbol: 0.075, // never more than 7.5% in one symbol
  minOrderUsd: 150,
  maxOrderUsd: 7500,
  // Volatility targeting: size so a one-hour 1-sigma move costs about
  // 0.035% of equity per position before stops.
  hourlyRiskBudget: 0.00035,
  // Per-position exits (fractions from average cost).
  stopLoss: -0.006, // -0.60% hard stop: caps one trade's loss near 0.045% of equity at max size
  takeProfit: 0.009, // +0.90% bank it; gamma=10 prefers locked gains over open variance
  trailingArm: 0.0045, // trailing stop arms after +0.45%
  trailingGap: 0.003, // ...and exits 0.30% below the peak mark
  // Portfolio circuit breaker: stop opening risk trades after -0.30% equity.
  maxDrawdownStop: -0.003,
  maxRiskEntries: 6, // total momentum entries for the whole race: fees kill churn
  reentryCooldownMinutes: 120,
};

export const SIGNAL = {
  // Momentum gate: EMA(1h) above EMA(4h), price above EMA(24h) (the daily
  // trend filter cut backtest drawdown roughly in half), on the external feed.
  momentum4hMin: 0.003, // +0.30% over 4h
  momentum1hMin: 0.0, // still rising over the last hour
  maxHourlyVol: 0.008, // skip entries when 1h realized vol exceeds 0.80% (news spikes)
};

export const QUOTA = {
  // The race needs >= 10 window fills and >= 80% tagged accepted orders
  // (the untagged bind order counts as accepted). If momentum never fires,
  // a flat bot would be invalid, so the bot first places a handful of tiny
  // calibration round-trips. At $200 on ~$100k equity the spread cost is a
  // few cents and directional exposure is negligible.
  microNotionalUsd: 200,
  microRoundTrips: 6, // 6 buys + 6 sells = 12 fills, all tagged
  spacingMinutes: 5,
};

export function apiBase() {
  return process.env.PREDICTED_API_URL || process.env.CT_API_URL || "https://api.predicted.gg";
}

export function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`missing required environment variable ${name}`);
  return value;
}
