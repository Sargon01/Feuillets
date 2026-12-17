import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { auditCss } from "./css.mjs";
import { auditTypeScript } from "./typescript.mjs";
import { excess, inventory } from "./baseline.mjs";

const started = performance.now();
const root = fileURLToPath(new URL("../../", import.meta.url));
const baselinePaths = ["baseline.json", "chromium-baseline.json", "live-baseline.json"].map(name => `scripts/ui-contract/${name}`);
const baselineFile = new URL("./baseline.json", import.meta.url);
const findings = [];
const report = path => (rule, detail, line) => findings.push({ rule, path, detail, line });
auditCss(readFileSync(new URL("../../styles.css", import.meta.url), "utf8"), report("styles.css"));
const cssTime = performance.now() - started;
auditTypeScript(root, report);
const actual = inventory(findings);
const summary = Object.fromEntries(Object.entries(actual).map(([rule, group]) => [rule, Object.values(group).reduce((a, b) => a + b, 0)]));
const args = process.argv.slice(2);
const against = args.find(arg => arg.startsWith("--against-ref="))?.slice("--against-ref=".length);
const format = data => `${JSON.stringify(data, null, 2)}\n`;

if (args.includes("--json")) {
  process.stdout.write(format({ summary, findings, cssMs: cssTime, totalMs: performance.now() - started }));
} else if (args.includes("--inventory")) {
  process.stdout.write(format(actual));
} else {
  const baseline = JSON.parse(readFileSync(baselineFile, "utf8"));
  const added = excess(actual, baseline);
  const fixed = excess(baseline, actual);
  // Allow the first PR to add the baseline. Once tracked, every PR is
  // bounded by its base revision, including manual edits to baseline.json.
  const grown = against ? baselinePaths.flatMap(path => {
    const present = execFileSync("git", ["ls-tree", "--name-only", against, "--", path], { cwd: root, encoding: "utf8" });
    if (!present) return [];
    const base = JSON.parse(execFileSync("git", ["show", `${against}:${path}`], { cwd: root, encoding: "utf8" }));
    const current = JSON.parse(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), "utf8"));
    return excess(current, base).map(entry => ({ ...entry, path }));
  }) : [];
  for (const { rule, key, difference } of added) {
    const locations = findings.filter(finding => finding.rule === rule && `${finding.path} :: ${finding.detail}` === key);
    console.error(`+${difference} ${rule}: ${key} (lines ${locations.map(finding => finding.line).join(", ")})`);
  }
  for (const { rule, key, difference, path } of grown) console.error(`+${difference} ${path} ${rule}: ${key}`);
  if (added.length || grown.length) {
    process.exitCode = 1;
  } else if (fixed.length && args.includes("--prune")) {
    writeFileSync(baselineFile, format(actual));
    console.log(`Removed ${fixed.reduce((sum, finding) => sum + finding.difference, 0)} resolved violations.`);
  } else if (fixed.length) {
    console.error(`${fixed.length} resolved entries. Run npm run lint:ui -- --prune to remove them from the baseline.`);
    process.exitCode = 1;
  }
  console.log(`UI static audit: ${findings.length} findings, ${Object.keys(summary).length} rules, CSS ${Math.round(cssTime)} ms, total ${Math.round(performance.now() - started)} ms`);
}
