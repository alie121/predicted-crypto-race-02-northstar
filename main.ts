// Sandbox entrypoint (Node 22, network-isolated, env_secrets: false).
// Copies PREDICTED.json byte-for-byte to /output/PREDICTED.json and writes
// nothing else, so two runs produce byte-identical output. The live trading
// bot is src/bot.mjs and runs outside the sandbox on the entrant's machine.

import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const candidates = ["/bot/PREDICTED.json", join(here, "PREDICTED.json")];
const source = candidates.find((path) => existsSync(path));
if (!source) {
  throw new Error("PREDICTED.json not found in /bot or beside main.ts");
}

const outputDir = process.env.OUTPUT_DIR || "/output";
mkdirSync(outputDir, { recursive: true });
copyFileSync(source, join(outputDir, "PREDICTED.json"));
