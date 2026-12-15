import assert from "node:assert/strict";

export const PANEL_WIDTHS = [250, 300, 400];
export const PANEL_THEMES = ["light", "dark"];
export const PANEL_LOCALES = ["fr", "en"];

export async function inspectPanel(panel, width) {
  const result = await panel.evaluate(root => {
    const failures = [];
    const bounds = root.getBoundingClientRect();
    const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
    const check = (condition, name, detail) => { if (!condition) failures.push({ name, detail }); };
    const label = element => `${element.tagName.toLowerCase()}${Array.from(element.classList).filter(name => name.startsWith("feuillets-")).map(name => `.${name}`).join("")}`;
    const surfaces = [root, ...root.querySelectorAll(".feuillets-sidebar-content, .feuillets-sidebar-tab-bar, .feuillets-header, .feuillets-sidebar-edition-actions, .feuillets-edition-quickexport, .feuillets-setting-compact, .setting-item, .feuillets-notes-back-bar")];
    for (const element of surfaces.filter(visible)) {
      const overflow = element.scrollWidth - element.clientWidth;
      if (overflow > 1) failures.push({ name: "overflow", detail: label(element), magnitude: overflow });
    }
    for (const control of Array.from(root.querySelectorAll("button, [role=button], [role=tab], select, input:not([type=hidden])")).filter(visible)) {
      const rect = control.getBoundingClientRect();
      const outside = Math.ceil(Math.max(bounds.left - rect.left, rect.right - bounds.right));
      if (outside > 1) failures.push({ name: "control-outside-panel", detail: label(control), magnitude: outside });
      check(!control.parentElement.closest('button, [role="button"], [role="tab"]'), "nested-control", label(control));
    }
    const editionToolbar = root.querySelector(".feuillets-sidebar-edition-actions");
    if (editionToolbar) {
      const exportButton = editionToolbar.querySelector(".feuillets-edition-quickexport-cta");
      check(exportButton?.matches("button.mod-cta"), "export-cta", "Édition");
    }
    for (const toolbar of root.querySelectorAll(".feuillets-sidebar-edition-actions, .feuillets-header .feuillets-actions")) {
      // Settle opacity transitions after moving the pointer out of the panel.
      // This also makes the check deterministic under Playwright's test clock.
      for (const button of toolbar.querySelectorAll("button")) {
        getComputedStyle(button).opacity;
        for (const animation of button.getAnimations()) if (animation.transitionProperty === "opacity") animation.finish();
      }
      for (const button of Array.from(toolbar.querySelectorAll("button")).filter(visible)) {
        let opacity = 1;
        for (let ancestor = button; ancestor && ancestor !== root; ancestor = ancestor.parentElement) opacity *= Number(getComputedStyle(ancestor).opacity);
        check(opacity > 0.25, "toolbar-opacity", label(button));
      }
    }
    const back = Array.from(root.querySelectorAll(".feuillets-notes-back-bar")).filter(visible);
    check(back.length <= 1, "back-bar-count", "sidebar");
    for (const bar of back) {
      const control = bar.querySelector("button.feuillets-back-btn");
      check(control?.querySelector("svg.lucide-arrow-left, svg[data-icon=arrow-left]"), "back-bar-icon", "arrow-left");
    }
    for (const row of Array.from(root.querySelectorAll(".feuillets-notes-section-head.feuillets-clickable, .feuillets-carnets-section-head, .feuillets-folder-row")).filter(visible)) {
      const chevron = row.querySelector("svg.lucide-chevron-right, svg.lucide-chevron-down, svg[data-icon=chevron-right], svg[data-icon=chevron-down]");
      const tree = row.matches(".feuillets-folder-row");
      const text = row.querySelector(tree ? ".feuillets-folder-label, .feuillets-folder-name" : ".feuillets-notes-section-title");
      if (!text || !chevron) continue;
      const iconBox = chevron.getBoundingClientRect();
      const textBox = text.getBoundingClientRect();
      check(tree ? iconBox.right <= textBox.left + 1 : textBox.right <= iconBox.left + 1, "chevron-position", label(row));
      if (row.matches(".feuillets-clickable")) check(getComputedStyle(text).textTransform !== "uppercase", "navigation-uppercase", label(row));
    }
    return { failures, width: bounds.width };
  });
  assert.ok(Math.abs(result.width - width) <= 1, `Fixture must exercise an actual ${width}px panel (measured ${result.width}px)`);
  return result.failures;
}

export function recordPanelCase(findings, scenario, failures) {
  for (const { name, detail, magnitude } of failures) {
    findings.push({ rule: name, path: scenario, detail });
    // Preserve magnitude independently of occurrence count. Worsening an
    // existing overflow must not be hidden by its existing baseline entry.
    if (magnitude) findings.push({ rule: `${name}-pixels`, path: scenario, detail, magnitude });
  }
}
