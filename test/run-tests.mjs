// Offline tests: no network, no API key. Run with `npm test`.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { entryRefusal } from "../src/risk.mjs";
import { entrySignal, exitSignal, positionNotional } from "../src/strategy.mjs";
import { OrderTagger, base32LowerUnpadded, bindNonce } from "../src/tagging.mjs";

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

// Base32 against the RFC 4648 test vectors (lowercased, unpadded).
assert.equal(base32LowerUnpadded(Buffer.from("")), "");
assert.equal(base32LowerUnpadded(Buffer.from("f")), "my");
assert.equal(base32LowerUnpadded(Buffer.from("fo")), "mzxq");
assert.equal(base32LowerUnpadded(Buffer.from("foo")), "mzxw6");
assert.equal(base32LowerUnpadded(Buffer.from("foob")), "mzxw6yq");
assert.equal(base32LowerUnpadded(Buffer.from("fooba")), "mzxw6ytb");
assert.equal(base32LowerUnpadded(Buffer.from("foobar")), "mzxw6ytboi");

// Bind nonce shape and determinism.
const nonce = bindNonce("predicted-crypto-race-02", "account-1", "agent-1");
assert.match(nonce, /^mf1:[a-z2-7]{40}$/);
assert.equal(nonce, bindNonce("predicted-crypto-race-02", "account-1", "agent-1"));
assert.notEqual(nonce, bindNonce("predicted-crypto-race-02", "account-1", "agent-2"));

// Tagging format and monotonic counter, including restart offset.
const tagger = new OrderTagger("0123abcd", 41);
assert.equal(tagger.next(), "mf1.0123abcd.42");
assert.equal(tagger.next(), "mf1.0123abcd.43");
assert.throws(() => new OrderTagger("not-hex!"));

// Sizing caps: $100k equity, calm vol -> per-symbol cap binds at $7,500.
assert.equal(
  positionNotional({ equity: 100_000, hourlyVol: 0.001, grossExposureUsd: 0, symbolExposureUsd: 0 }),
  7500,
);
// Gross cap full -> no room.
assert.equal(
  positionNotional({ equity: 100_000, hourlyVol: 0.001, grossExposureUsd: 15_000, symbolExposureUsd: 0 }),
  0,
);
// Wild vol -> volatility targeting shrinks size below the caps.
const wild = positionNotional({
  equity: 100_000,
  hourlyVol: 0.01,
  grossExposureUsd: 0,
  symbolExposureUsd: 0,
});
assert.ok(wild > 0 && wild < 7500, `wild-vol size ${wild}`);

// Signal: a steady uptrend enters, a flat line does not.
const uptrend = Array.from({ length: 120 }, (_, i) => 100 * Math.pow(1.0004, i));
assert.equal(entrySignal(uptrend).enter, true);
const flat = Array.from({ length: 120 }, () => 100);
assert.equal(entrySignal(flat).enter, false);
const downtrend = Array.from({ length: 120 }, (_, i) => 100 * Math.pow(0.9996, i));
assert.equal(entrySignal(downtrend).enter, false);

// Exits.
assert.equal(exitSignal({ avgCost: 100, markPrice: 99.3, peakReturn: 0 }).reason, "stop-loss");
assert.equal(exitSignal({ avgCost: 100, markPrice: 101, peakReturn: 0.01 }).reason, "take-profit");
assert.equal(
  exitSignal({ avgCost: 100, markPrice: 100.4, peakReturn: 0.008 }).reason,
  "trailing stop",
);
assert.equal(exitSignal({ avgCost: 100, markPrice: 100.2, peakReturn: 0.002 }).exit, false);

// Circuit breaker and entry budget.
assert.match(
  entryRefusal({ equity: 99_600, startEquity: 100_000, riskEntriesUsed: 0, lastEntryAt: 0, now: 0 }),
  /drawdown/,
);
assert.match(
  entryRefusal({ equity: 100_000, startEquity: 100_000, riskEntriesUsed: 6, lastEntryAt: 0, now: 0 }),
  /budget/,
);
assert.equal(
  entryRefusal({ equity: 100_100, startEquity: 100_000, riskEntriesUsed: 0, lastEntryAt: 0, now: 0 }),
  null,
);

// Entrypoint: two runs, byte-identical /output copy of PREDICTED.json.
const hashes = [];
for (let run = 0; run < 2; run += 1) {
  const outDir = mkdtempSync(join(tmpdir(), "northstar-out-"));
  execFileSync(process.execPath, [join(repoRoot, "main.ts")], {
    env: { ...process.env, OUTPUT_DIR: outDir },
    stdio: "pipe",
  });
  hashes.push(createHash("sha256").update(readFileSync(join(outDir, "PREDICTED.json"))).digest("hex"));
}
assert.equal(hashes[0], hashes[1]);
assert.equal(
  hashes[0],
  createHash("sha256").update(readFileSync(join(repoRoot, "PREDICTED.json"))).digest("hex"),
);

console.log("all tests passed");
