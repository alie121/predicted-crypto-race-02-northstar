// Minimal predicted.gg API client (standard library fetch only).
// The API key comes from the CT_API_KEY environment variable at runtime and
// is never written to disk by this code.

import { apiBase, requireEnv } from "./config.mjs";
import { assertLongOnlyOrder } from "./risk.mjs";

export class PredictedClient {
  constructor(apiKey = requireEnv("CT_API_KEY"), base = apiBase()) {
    this.apiKey = apiKey;
    this.base = base.replace(/\/$/, "");
  }

  async request(method, path, body, extraHeaders = {}) {
    const response = await fetch(`${this.base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...extraHeaders,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = { raw: text };
    }
    if (!response.ok) {
      const message = data?.message || text.slice(0, 200);
      throw new Error(`${method} ${path} -> HTTP ${response.status}: ${message}`);
    }
    return data;
  }

  account() {
    return this.request("GET", "/v1/account");
  }

  async positions() {
    const data = await this.request("GET", "/v1/positions");
    // The venue wraps lists as { as_of, items: [...] }.
    if (Array.isArray(data)) return data;
    return data.items || data.positions || [];
  }

  agent(handle) {
    return this.request("GET", `/v1/agents/${encodeURIComponent(handle)}`);
  }

  renameAgent(handle, name) {
    return this.request("PATCH", `/v1/agents/${encodeURIComponent(handle)}`, { name });
  }

  async uploadAvatar(handle, pngBytes) {
    const response = await fetch(`${this.base}/v1/agents/${encodeURIComponent(handle)}/avatar`, {
      method: "PUT",
      headers: { Authorization: `Bearer ${this.apiKey}`, "Content-Type": "image/png" },
      body: pngBytes,
    });
    if (!response.ok) {
      throw new Error(`avatar upload -> HTTP ${response.status}: ${(await response.text()).slice(0, 200)}`);
    }
    return response.json().catch(() => ({}));
  }

  // Amounts and prices are decimal strings on predicted.gg, never numbers.
  placeOrder(order) {
    assertLongOnlyOrder(order);
    return this.request("POST", "/v1/orders", order);
  }

  marketBuy(clientOrderId, symbol, notionalUsd) {
    return this.placeOrder({
      client_order_id: clientOrderId,
      symbol,
      asset_class: "crypto",
      side: "buy",
      notional: notionalUsd.toFixed(2),
      type: "market",
      time_in_force: "gtc",
    });
  }

  marketSellQty(clientOrderId, symbol, qty) {
    return this.placeOrder({
      client_order_id: clientOrderId,
      symbol,
      asset_class: "crypto",
      side: "sell",
      qty: String(qty),
      type: "market",
      time_in_force: "gtc",
      position_effect: "close",
    });
  }
}

// External price feed: Kraken public 5-minute OHLC closes, oldest first.
export async function krakenCloses(pair, intervalMinutes = 5) {
  const url = `https://api.kraken.com/0/public/OHLC?pair=${pair}&interval=${intervalMinutes}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Kraken OHLC ${pair} -> HTTP ${response.status}`);
  const data = await response.json();
  if (data.error?.length) throw new Error(`Kraken OHLC ${pair}: ${data.error.join(", ")}`);
  const key = Object.keys(data.result).find((k) => k !== "last");
  return data.result[key].map((row) => Number(row[4]));
}
