import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const RULES = "engine/rules";
const TARGET = "engine/bridge/engine_wasm.ts";

/** Hashes everything that decides the compiled engine: rules, toolchain and build script. */
export function engineSourceHash(): string {
  const rules = readdirSync(path.join(ROOT, RULES))
    .filter((name) => /^\w+\.blood$/.test(name) && !name.endsWith("_tests.blood"))
    .toSorted()
    .map((name) => `${RULES}/${name}`);
  const hash = createHash("sha256");
  const inputs = [`${RULES}/package.lock`, "engine/toolchain/mise.lock", "scripts/engine.sh"];
  for (const file of [...rules, ...inputs]) {
    hash
      .update(`${file}\0`)
      .update(readFileSync(path.join(ROOT, file)))
      .update("\0");
  }
  return hash.digest("hex");
}

if (process.argv[1]?.endsWith("embed-engine.ts")) {
  const wasmPath = process.argv[2];
  if (!wasmPath) {
    throw new Error("Usage: node scripts/embed-engine.ts <engine.wasm>");
  }
  const wasm = readFileSync(wasmPath);
  writeFileSync(
    path.join(ROOT, TARGET),
    [
      "// Built from engine/rules by `vp run engine:build`. Do not edit.",
      "export const ENGINE_SOURCE_HASH =",
      `  "${engineSourceHash()}";`,
      "export const ENGINE_WASM_BASE64 =",
      `  "${wasm.toString("base64")}";`,
      "",
    ].join("\n"),
  );
  process.stdout.write(`Embedded ${wasm.length} bytes in ${TARGET}\n`);
}
