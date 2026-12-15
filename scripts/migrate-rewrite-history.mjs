import { createHash, randomUUID } from "node:crypto";
import { link, lstat, open, readFile, readdir, realpath, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";

const [argument, mode, ...extra] = process.argv.slice(2);
if (!argument || (mode !== undefined && mode !== "--write") || extra.length) {
  console.error("Usage: node scripts/migrate-rewrite-history.mjs <_Feuillets/RewriteHistory/states> [--write]");
  process.exit(2);
}

const states = resolve(argument);
const write = mode === "--write";
const hash = (text) => createHash("sha256").update(text, "utf8").digest("hex");
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

async function readRegular(path) {
  if (!(await lstat(path)).isFile()) throw new Error("expected a regular file");
  return readFile(path);
}
async function readState(path, expected) {
  const value = JSON.parse(decoder.decode(await readRegular(path)));
  if (typeof value?.text !== "string" || hash(value.text) !== expected) throw new Error("target JSON fails integrity check");
  return value.text;
}
async function verifyTarget(path, expected, text) {
  if (await readState(path, expected) !== text) throw new Error("target JSON text differs from source");
}

try {
  const parent = dirname(states);
  if (basename(states) !== "states" || basename(parent) !== "RewriteHistory" || basename(dirname(parent)) !== "_Feuillets"
    || await realpath(states) !== states) throw new Error("expected a canonical _Feuillets/RewriteHistory/states folder without symlinks");

  const names = (await readdir(states)).sort();
  const files = [];
  let failed = false;
  for (const name of names.filter((file) => file.endsWith(".md"))) {
    try {
      if (!/^[a-f0-9]{64}\.md$/.test(name)) throw new Error("unexpected legacy filename");
      const expected = name.slice(0, -3);
      const source = join(states, name);
      const raw = await readRegular(source);
      const text = decoder.decode(raw);
      const actual = hash(text);
      if (actual !== expected) throw new Error(`expected ${expected}, found ${actual}`);
      const target = join(states, `${expected}.json`);
      const exists = names.includes(basename(target));
      if (exists) await verifyTarget(target, expected, text);
      files.push({ source, raw, expected, target, exists, text });
      console.log(`${exists ? "already verified" : "ready"} ${name}`);
    } catch (error) {
      failed = true;
      console.error(`${name}  ${error.message}`);
    }
  }
  if (failed) throw new Error("Preflight failed. This run made no changes.");
  if (!write) console.log(`Read-only preflight verified ${files.length} legacy states.`);
  else {
    for (const { source, raw, expected, target, exists, text } of files) {
      if (!(await readRegular(source)).equals(raw)) throw new Error(`source changed after preflight: ${source}`);
      if (!exists) {
        const temporary = join(states, `.rewrite-state-${randomUUID()}.tmp`);
        const handle = await open(temporary, "wx", 0o600);
        try {
          try {
            await handle.writeFile(JSON.stringify({ text }), "utf8");
            await handle.sync();
          } finally { await handle.close(); }
          await verifyTarget(temporary, expected, text);
          // Atomic publication without replacing a pre-existing destination.
          await link(temporary, target);
        } finally { await unlink(temporary); }
      }
      await verifyTarget(target, expected, text);
      if (!(await readRegular(source)).equals(raw)) throw new Error(`source changed during conversion: ${source}`);
      console.log(`verified ${basename(target)}`);
    }
    console.log(`Verified ${files.length} JSON states. Legacy files were retained.`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
