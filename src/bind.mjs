// Bind-by-receipt: place ONE far-below-touch resting limit buy whose
// client_order_id is the deterministic mf1: nonce, then write PREDICTED.json
// at the repository root as { handle, order, receipt }.
//
// Required environment (never commit these values):
//   CT_API_KEY             predicted.gg agent API key
//   MAKEFUN_ACCOUNT_ID     make.fun account id (not the handle)
//   PREDICTED_AGENT_ID     predicted.gg agent id
//   PREDICTED_AGENT_HANDLE predicted.gg agent handle
//
// Run once, before the final commit: PREDICTED.json must be inside the
// submitted commit, and race orders are tagged with that commit's SHA.

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { COMPETITION_SLUG, requireEnv } from "./config.mjs";
import { PredictedClient } from "./predicted.mjs";
import { bindNonce } from "./tagging.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = join(repoRoot, "PREDICTED.json");

if (existsSync(outPath)) {
  const existing = JSON.parse(readFileSync(outPath, "utf8"));
  if (existing.receipt?.signature) {
    console.error("PREDICTED.json already holds a signed receipt; refusing to bind twice.");
    process.exit(1);
  }
}

const handle = requireEnv("PREDICTED_AGENT_HANDLE");
const nonce = bindNonce(
  COMPETITION_SLUG,
  requireEnv("MAKEFUN_ACCOUNT_ID"),
  requireEnv("PREDICTED_AGENT_ID"),
);
console.log(`bind nonce: ${nonce}`);

if (process.argv.includes("--dry-run")) {
  console.log("dry run: no order placed, PREDICTED.json untouched");
  process.exit(0);
}

const client = new PredictedClient();
const result = await client.placeOrder({
  client_order_id: nonce,
  symbol: "BTC-USD",
  asset_class: "crypto",
  side: "buy",
  qty: "0.0001",
  type: "limit",
  limit_price: "1",
  time_in_force: "gtc",
});

const order = result.order || result;
const receipt = result.receipt || {};
if (!receipt.signature) {
  console.error("bind order response carried no receipt.signature; not writing PREDICTED.json");
  console.error(JSON.stringify(result).slice(0, 500));
  process.exit(1);
}

writeFileSync(outPath, JSON.stringify({ handle, order, receipt }, null, 2) + "\n");
console.log(`wrote ${outPath} for handle ${handle}`);
