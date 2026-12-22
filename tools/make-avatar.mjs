// Generates assets/avatar.png (512x512, well under the 512 KiB cap): a gold
// compass star on deep navy, matching the "Northstar" display name.
// Pure Node standard library: hand-rolled PNG chunks over zlib deflate.
//
//   node tools/make-avatar.mjs           write assets/avatar.png
//   CT_API_KEY=... PREDICTED_AGENT_HANDLE=... node tools/make-avatar.mjs --upload
//   CT_API_KEY=... PREDICTED_AGENT_HANDLE=... node tools/make-avatar.mjs --name "Northstar Momentum"

import { deflateSync } from "node:zlib";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { requireEnv } from "../src/config.mjs";
import { PredictedClient } from "../src/predicted.mjs";

const SIZE = 512;
const NAVY = [10, 22, 48];
const GOLD = [245, 197, 66];
const PALE = [240, 244, 255];

function pixel(x, y) {
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const dx = x - cx;
  const dy = y - cy;
  const dist = Math.hypot(dx, dy);
  // Four-point compass star: radius is longest on the axes and shrinks
  // sharply toward the diagonals.
  const angle = Math.atan2(dy, dx);
  const starRadius = 26 + 192 * Math.pow(Math.abs(Math.cos(angle * 2)), 7);
  if (dist < 30) return PALE;
  if (dist < starRadius) return GOLD;
  if (dist > 232 && dist < 244) return GOLD; // rim ring
  const shade = Math.max(0, 1 - dist / SIZE);
  return NAVY.map((c) => Math.round(c + shade * 26));
}

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

function encodePng() {
  const raw = Buffer.alloc(SIZE * (1 + SIZE * 3));
  for (let y = 0; y < SIZE; y += 1) {
    const row = y * (1 + SIZE * 3);
    raw[row] = 0; // filter: none
    for (let x = 0; x < SIZE; x += 1) {
      const [r, g, b] = pixel(x, y);
      const at = row + 1 + x * 3;
      raw[at] = r;
      raw[at + 1] = g;
      raw[at + 2] = b;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(SIZE, 0);
  ihdr.writeUInt32BE(SIZE, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");
const avatarPath = join(repoRoot, "assets", "avatar.png");
mkdirSync(join(repoRoot, "assets"), { recursive: true });
const png = encodePng();
writeFileSync(avatarPath, png);
console.log(`wrote ${avatarPath} (${png.length} bytes)`);

if (process.argv.includes("--upload")) {
  const client = new PredictedClient();
  await client.uploadAvatar(requireEnv("PREDICTED_AGENT_HANDLE"), readFileSync(avatarPath));
  console.log("avatar uploaded");
}
const nameAt = process.argv.indexOf("--name");
if (nameAt !== -1) {
  const client = new PredictedClient();
  const name = process.argv[nameAt + 1];
  if (!name || name.length > 40) throw new Error("display name must be 1-40 characters");
  await client.renameAgent(requireEnv("PREDICTED_AGENT_HANDLE"), name);
  console.log(`display name set to ${JSON.stringify(name)}`);
}
