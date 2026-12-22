// Pure signal and sizing math. No I/O here, so the offline backtest and the
// live bot share exactly the same decisions.

import { RISK, SIGNAL } from "./config.mjs";

export function ema(values, period) {
  if (values.length === 0) return null;
  const k = 2 / (period + 1);
  let current = values[0];
  for (let i = 1; i < values.length; i += 1) {
    current = values[i] * k + current * (1 - k);
  }
  return current;
}

export function pctChange(values, barsBack) {
  if (values.length <= barsBack) return null;
  const then = values[values.length - 1 - barsBack];
  const now = values[values.length - 1];
  if (!then) return null;
  return now / then - 1;
}

// Realized volatility of log returns over the last `bars` bars, scaled to
// one hour. barsPerHour is 12 for 5-minute bars, 1 for hourly bars.
export function hourlyVolatility(closes, bars, barsPerHour) {
  const slice = closes.slice(-(bars + 1));
  if (slice.length < 3) return null;
  const returns = [];
  for (let i = 1; i < slice.length; i += 1) {
    returns.push(Math.log(slice[i] / slice[i - 1]));
  }
  const mean = returns.reduce((a, b) => a + b, 0) / returns.length;
  const variance =
    returns.reduce((a, b) => a + (b - mean) ** 2, 0) / Math.max(1, returns.length - 1);
  return Math.sqrt(variance) * Math.sqrt(barsPerHour);
}

// Momentum gate. `closes` are oldest first; barsPerHour is 12 for the live
// 5-minute feed and 1 for the hourly backtest, so both evaluate the same
// 1h/4h EMA and momentum windows in wall-clock time.
export function entrySignal(closes, barsPerHour = 12) {
  const fastBars = Math.max(2, Math.round(barsPerHour));
  const slowBars = Math.max(4, Math.round(4 * barsPerHour));
  if (closes.length < slowBars + 1) {
    return { enter: false, reason: "not enough bars" };
  }
  const price = closes[closes.length - 1];
  const fast = ema(closes, fastBars);
  const slow = ema(closes, slowBars);
  const dailyTrend = ema(closes, Math.max(8, Math.round(24 * barsPerHour)));
  const mom4h = pctChange(closes, 4 * barsPerHour);
  const mom1h = pctChange(closes, barsPerHour);
  const vol = hourlyVolatility(closes, 4 * barsPerHour, barsPerHour);
  const detail = { price, fast, slow, dailyTrend, mom4h, mom1h, vol };
  if (!(price > dailyTrend)) return { enter: false, reason: "below 24h trend EMA", ...detail };
  if (!(fast > slow)) return { enter: false, reason: "fast EMA below slow EMA", ...detail };
  if (!(mom4h >= SIGNAL.momentum4hMin)) return { enter: false, reason: "4h momentum too weak", ...detail };
  if (!(mom1h > SIGNAL.momentum1hMin)) return { enter: false, reason: "1h momentum not rising", ...detail };
  if (vol !== null && vol > SIGNAL.maxHourlyVol) {
    return { enter: false, reason: "hourly volatility too high", ...detail };
  }
  return { enter: true, reason: "momentum gate passed", ...detail };
}

// Volatility-targeted notional, clamped by every hard cap. Returns 0 when
// the caps leave no room, so callers simply skip the trade.
export function positionNotional({ equity, hourlyVol, grossExposureUsd, symbolExposureUsd }) {
  if (!(equity > 0)) return 0;
  const vol = hourlyVol && hourlyVol > 0 ? hourlyVol : 0.0035;
  let notional = (equity * RISK.hourlyRiskBudget) / vol;
  notional = Math.min(notional, RISK.maxOrderUsd);
  notional = Math.min(notional, equity * RISK.maxPerSymbol - symbolExposureUsd);
  notional = Math.min(notional, equity * RISK.maxGrossExposure - grossExposureUsd);
  if (notional < RISK.minOrderUsd) return 0;
  return Math.floor(notional);
}

// Exit decision for one long position. peakReturn is the best unrealized
// return seen since entry (tracked by the caller).
export function exitSignal({ avgCost, markPrice, peakReturn }) {
  if (!(avgCost > 0) || !(markPrice > 0)) return { exit: false, reason: "no mark" };
  const ret = markPrice / avgCost - 1;
  if (ret <= RISK.stopLoss) return { exit: true, reason: "stop-loss", ret };
  if (ret >= RISK.takeProfit) return { exit: true, reason: "take-profit", ret };
  if (peakReturn >= RISK.trailingArm && ret <= peakReturn - RISK.trailingGap) {
    return { exit: true, reason: "trailing stop", ret };
  }
  return { exit: false, reason: "hold", ret };
}
