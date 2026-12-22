// Order tagging and bind-nonce helpers.
//
// Every race order carries client_order_id "mf1.<commit8>.<n>" where
// <commit8> is the first 8 hex chars of the submitted commit SHA and <n>
// increases monotonically. The one exception is the bind order, whose
// client_order_id is the deterministic nonce
//   "mf1:" + base32(sha256("makefun predicted bind v1\n" + slug + "\n"
//                          + makefunAccountId + "\n" + agentId))[:40]
// with lowercase, unpadded RFC 4648 base32.

import { createHash } from "node:crypto";

const BASE32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567";

export function base32LowerUnpadded(buffer) {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
}

export function bindNonce(competitionSlug, makefunAccountId, agentId) {
  if (!competitionSlug || !makefunAccountId || !agentId) {
    throw new Error("bindNonce needs competition slug, make.fun account id and agent id");
  }
  const material = `makefun predicted bind v1\n${competitionSlug}\n${makefunAccountId}\n${agentId}`;
  const digest = createHash("sha256").update(material, "utf8").digest();
  return "mf1:" + base32LowerUnpadded(digest).slice(0, 40);
}

export function isValidCommit8(commit8) {
  return typeof commit8 === "string" && /^[0-9a-f]{8}$/.test(commit8);
}

export class OrderTagger {
  // startAt is the last counter value already used (persisted by the bot so
  // a restart never reuses an id, which predicted.gg would treat as an
  // idempotent replay of the earlier order).
  constructor(commit8, startAt = 0) {
    if (!isValidCommit8(commit8)) {
      throw new Error(`RACE_COMMIT8 must be 8 lowercase hex chars, got ${JSON.stringify(commit8)}`);
    }
    this.commit8 = commit8;
    this.counter = startAt;
  }

  next() {
    this.counter += 1;
    return `mf1.${this.commit8}.${this.counter}`;
  }
}
