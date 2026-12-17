import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { auditCss } from "./css.mjs";
import { auditTypeScript } from "./typescript.mjs";
import { assertWithinBaseline, excess, inventory } from "./baseline.mjs";

function cssFindings(sheet) {
  const findings = [];
  auditCss(sheet, (rule, detail, line) => findings.push({ rule, path: "styles.css", detail, line }));
  return findings;
}

test("CSS guards reject duplicates, conflicts, leaks and specificity escalations", () => {
  const original = `/* .modal { color: red !important } */
    .feuillets-test, :is(.feuillets-other, .cm-plugin) { color: var(--text-normal); }
    .feuillets-example[data-name="#text;{}"] { content: "/* literal */;{}"; }
    .feuillets-nested { &:hover { color: var(--text-muted); } }
    @media (hover: none) { .feuillets-test { color: var(--text-muted); } }
    @keyframes feuillets-test { 0%, 25% { opacity: 0; } 100% { opacity: 1; } }`;
  assert.deepEqual(cssFindings(original), []);
  const changed = cssFindings(`${original}
    .feuillets-test { color: var(--text-muted); color: var(--interactive-accent); }
    .feuillets-nested, .modal button { background: transparent; }
    :is(.feuillets-other, .modal) button, :not(.feuillets-test) { color: red; }
    .feuillets-test + .modal, .feuillets-test .item + .item { color: red; }
    .feuillets-test #temporary { color: red ! important; }
    .feuillets-header .clickable-icon { opacity: .25; }`);
  const totals = inventory(changed);
  assert.equal(Object.keys(totals["css-unscoped"]).length, 4);
  assert.equal(Object.keys(totals["css-conflicting-property"]).length, 2);
  assert.deepEqual(Object.keys(totals), ["css-action-opacity", "css-conflicting-property", "css-duplicate-property",
    "css-duplicate-selector", "css-id", "css-important", "css-unscoped"]);
  assert.throws(() => assertWithinBaseline(totals, {}), /New violations/);
});

test("TypeScript guards detect injected styles and shared-component violations", t => {
  const root = mkdtempSync(join(tmpdir(), "feuillets-ui-ts-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  const filename = join(root, "src", "controls.ts");
  const correct = `
    function render(host: HTMLElement, width: number, item: MenuItem) {
      host.style.width = \`\${width}px\`;
      host.setCssProps({ height: \`\${width}px\` });
      host.style.width = "";
      const button = host.createEl("button", { cls: "clickable-icon", attr: { type: "button", "aria-label": t("actions.open") } });
      setIcon(button, "folder");
      setTooltip(button, t("actions.open"));
      if (!Platform.isMobile && typeof item.setSubmenu === "function") item.setSubmenu();
    }
    class GoodModal extends Modal { onClose() { this.contentEl.empty(); } }
  `;
  const audit = source => {
    writeFileSync(filename, source);
    const findings = [];
    auditTypeScript(root, path => (rule, detail, line) => findings.push({ rule, path, detail, line }));
    return findings;
  };
  assert.deepEqual(audit(correct), []);
  const changed = audit(`${correct}
    function mutate(host: HTMLElement, width: number, item: MenuItem) {
      const attr = "style";
      host.setAttribute(attr, \`width: \${width}px; margin: 4px\`);
      host.createDiv({ attr: { style: "display: flex" } });
      host.style["backgroundColor"] = "red";
      host.style.setProperty("--border", "red");
      Object.assign(host.style, { padding: "2px" });
      host.setCssProps({ "min-width": "80px" });
      host.createSpan({ text: "▸" });
      const button = host.createDiv({ cls: "clickable-icon", attr: { title: "Open" } });
      setTooltip(button, "Open");
      const other = host.createEl("button", { cls: "clickable-icon" });
      if (!Platform.isMobile || typeof item.setSubmenu === "function") item.setSubmenu();
    }
    class BadModal extends Modal { onClose() { console.log("clean"); } }`);
  assert.equal(changed.filter(finding => finding.rule === "ts-static-style").length, 6);
  assert.deepEqual(Object.keys(inventory(changed)), ["ts-chevron-glyph", "ts-duplicate-tooltip", "ts-icon-button-element",
    "ts-icon-button-icon", "ts-icon-button-label", "ts-icon-button-tooltip", "ts-icon-button-type", "ts-modal-cleanup",
    "ts-static-style", "ts-unguarded-submenu"]);
});

test("fixing debt cannot offset a new violation and moving source lines keeps its identity", () => {
  const original = { rule: "css-id", path: "styles.css", detail: ".feuillets-x #old", line: 7 };
  const baseline = inventory([original]);
  assert.deepEqual(inventory([{ ...original, line: 113 }]), baseline);
  assert.throws(() => assertWithinBaseline(inventory([{ ...original, detail: ".feuillets-x #new" }]), baseline));
  assert.throws(() => assertWithinBaseline(inventory([original, original]), baseline));
  assert.doesNotThrow(() => assertWithinBaseline({}, baseline));
  assert.deepEqual(excess(baseline, {}), [{ rule: "css-id", key: "styles.css :: .feuillets-x #old", difference: 1 }]);
});
