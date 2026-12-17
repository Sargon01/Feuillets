import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFile, mkdir, mkdtemp, readFile, realpath, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { chromium } from "playwright";
import { inspectPanel, PANEL_LOCALES, PANEL_THEMES, PANEL_WIDTHS, recordPanelCase } from "../../test/helpers/ui-contract-browser.js";
import { excess, inventory } from "./baseline.mjs";

const started = performance.now();
const binary = process.env.FEUILLETS_OBSIDIAN_BINARY ?? "/Applications/Obsidian.app/Contents/MacOS/Obsidian";
const output = await realpath(await mkdtemp("/tmp/feuillets-ui-obsidian-"));
const profile = join(output, "profile");
const vault = join(output, "vault");
const config = join(vault, ".obsidian");
const install = join(config, "plugins", "feuillets");
const manuscript = "Projet/Manuscrit/Chapitre/Une scène au titre particulièrement long pour un panneau étroit.md";
const editorial = "Projet/_Edition/Lettre de présentation.md";
const json = (path, data) => writeFile(path, `${JSON.stringify(data, null, 2)}\n`);
await mkdir(profile);
await mkdir(install, { recursive: true });
for (const name of ["manifest.json", "main.js", "styles.css"]) await copyFile(new URL(`../../${name}`, import.meta.url), join(install, name));
for (const [path, content] of [[manuscript, "# Une scène\n\nTexte de recette.\n"], [editorial, "# Lettre\n\nTexte éditorial de recette.\n"]]) {
  await mkdir(join(vault, path, ".."), { recursive: true });
  await writeFile(join(vault, path), content);
}
await json(join(profile, "obsidian.json"), { vaults: { [randomBytes(8).toString("hex")]: { path: vault, open: true } } });
await json(join(config, "community-plugins.json"), ["feuillets"]);
await json(join(install, "data.json"), { language: PANEL_LOCALES[0], projectFolder: "Projet/Manuscrit", projects: ["Projet/Manuscrit"] });
const child = spawn(binary, [`--user-data-dir=${profile}`, "--remote-debugging-address=127.0.0.1", "--remote-debugging-port=0", "--disable-background-networking", "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-backgrounding-occluded-windows"], { stdio: ["ignore", "pipe", "pipe"] });
let appLog = "";
let browser;
let runtime;
const findings = [];
const results = [];
console.log(`Isolated Obsidian artifacts: ${output}`);
try {
  const url = await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("Obsidian did not start an isolated CDP endpoint")), 15000);
    function read(chunk) {
      appLog += chunk.toString();
      const address = appLog.match(/DevTools listening on (ws:\/\/127\.0\.0\.1:[^\s]+)/)?.[1];
      if (address) { clearTimeout(timeout); resolve(address); }
    }
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("error", error => { clearTimeout(timeout); reject(error); });
    child.once("exit", code => { clearTimeout(timeout); reject(new Error(`Obsidian exited (${code})`)); });
  });
  browser = await chromium.connectOverCDP(url, { timeout: 10000 });
  const context = browser.contexts()[0];
  const page = context.pages().find(candidate => candidate.url().startsWith("app://obsidian.md/")) ?? await context.waitForEvent("page", { timeout: 15000 });
  page.setDefaultTimeout(5000);
  await page.waitForFunction(() => window.app?.vault?.adapter?.basePath, null, { timeout: 15000 });
  assert.equal(await page.evaluate(() => window.app.vault.adapter.basePath), vault, "The launched renderer must own the temporary vault");
  page.on("pageerror", error => { appLog += `\n[renderer] ${error.stack}\n`; });
  page.on("console", message => { if (["error", "warning"].includes(message.type()) || /plugin|feuillets/i.test(message.text())) appLog += `\n[renderer] ${message.text()}\n`; });
  await page.waitForFunction(() => window.app?.workspace?.layoutReady && window.app?.plugins?.manifests?.feuillets,
    null, { timeout: 15000 });
  await page.evaluate(async () => {
    const plugins = window.app.plugins;
    // New Obsidian vaults can start in Restricted Mode. This setting is
    // changed only after verifying the newly created vault's exact path.
    if (!plugins.isEnabled()) await plugins.setEnable(true);
    if (!plugins.plugins.feuillets) await plugins.enablePluginAndSave("feuillets");
  });
  await page.waitForFunction(() => window.app?.plugins?.plugins?.feuillets, null, { timeout: 8000 });
  runtime = await page.evaluate(() => navigator.userAgent);
  await page.clock.setFixedTime(new Date(2026, 11, 15, 12));
  const binder = page.locator(".feuillets-container:visible");
  const sidebar = page.locator(".feuillets-sidebar-container:visible");
  const tab = id => sidebar.locator(`#feuillets-tab-${id}`);
  const back = sidebar.locator(".feuillets-notes-back-bar button:visible");
  const nav = () => sidebar.locator(".feuillets-sidebar-project .feuillets-notes-section-head.feuillets-clickable");
  const editorialToggle = binder.locator(".feuillets-binder-editorial-toggle");
  const chooseTab = async id => {
    await tab(id).click();
    await page.waitForFunction(tabId => document.querySelector(`#feuillets-tab-${tabId}`)?.getAttribute("aria-selected") === "true", id);
  };
  const open = async path => {
    await page.evaluate(path => window.app.workspace.openLinkText(path, "", false), path);
    await page.waitForFunction(path => window.app.workspace.getMostRecentLeaf(window.app.workspace.rootSplit)?.view?.file?.path === path, path);
    await page.evaluate(async () => {
      const plugin = window.app.plugins.plugins.feuillets;
      await plugin.activateSidebarView("project");
      const view = window.app.workspace.getLeavesOfType("feuillets-sidebar-view")[0].view;
      await view.openEditionPage("home");
    });
  };
  for (const locale of PANEL_LOCALES) {
    await page.evaluate(async ({ locale, path }) => {
      const { plugins, workspace } = window.app;
      const plugin = plugins.plugins.feuillets;
      if (plugin.settings.language !== locale) {
        plugin.settings.language = locale;
        await plugin.saveSettings();
        await plugins.disablePlugin("feuillets");
        await plugins.enablePlugin("feuillets");
      }
      await workspace.openLinkText(path, "", false);
      await plugins.plugins.feuillets.activateSidebar();
      await plugins.plugins.feuillets.activateSidebarView("project");
    }, { locale, path: manuscript });
    assert.equal(await tab("project").getAttribute("aria-label"), locale === "fr" ? "Édition" : "Edition");
    for (const theme of PANEL_THEMES) {
      await page.evaluate(theme => {
        window.app.vault.setConfig("theme", theme === "dark" ? "obsidian" : "moonstone");
        window.app.workspace.updateOptions();
      }, theme);
      await page.waitForFunction(theme => document.body.classList.contains(`theme-${theme}`), theme);
      for (const width of PANEL_WIDTHS) {
        const start = performance.now();
        const key = `${locale}/${theme}/${width}`;
        const capture = async (target, state) => {
          const box = await target.boundingBox();
          // Measure the permanent toolbar at rest, leaving the pointer in
          // the central workspace after every navigation click.
          await page.mouse.move(binder === target ? box.x + box.width + 12 : box.x - 12, box.y + 8);
          try {
            recordPanelCase(findings, `${key}/${state}`, await inspectPanel(target, width));
            const cta = target.locator(".feuillets-edition-quickexport-cta");
            if (await cta.count()) {
              const hasFill = await cta.evaluate(button => {
                const fill = getComputedStyle(button).backgroundColor;
                return fill !== "transparent" && !/^rgba\(.*?, 0\)$/.test(fill);
              });
              if (!hasFill) recordPanelCase(findings, `${key}/${state}`, [{ name: "export-cta-fill", detail: "button.mod-cta" }]);
            }
          } catch (error) {
            appLog += JSON.stringify(await target.evaluate(root => {
              const nodes = [];
              for (let el = root; el; el = el.parentElement) {
                const css = getComputedStyle(el);
                nodes.push([el.className, el.getBoundingClientRect().width, css.minWidth, css.maxWidth, el.getAttribute("style")]);
              }
              return nodes;
            }));
            throw error;
          }
        };
        const verify = (condition, name, detail) => { if (!condition) recordPanelCase(findings, key, [{ name, detail }]); };
        await open(manuscript);
        if (locale === PANEL_LOCALES[0] && theme === PANEL_THEMES[0] && width === PANEL_WIDTHS[0]) {
          // The temporary vault can still show its first-open confirmation
          // after enabling the local test plugin. It intercepts keyboard input.
          const confirmation = page.locator(".modal-container.mod-confirmation:visible");
          if (await confirmation.count()) {
            await page.keyboard.press("Escape");
            await confirmation.waitFor({ state: "hidden" });
          }
        }
        await page.evaluate(width => {
          const { leftSplit, rightSplit } = window.app.workspace;
          for (const split of [leftSplit, rightSplit]) {
            split.setSize(width);
            // Obsidian can restore a saved sidebar width after opening a
            // document. Lock the test split without altering plugin CSS.
            split.containerEl.style.minWidth = `${width}px`;
            split.containerEl.style.maxWidth = `${width}px`;
            // Obsidian keeps a wider child tab strip while animating the
            // dock. Measure the settled width instead of its transient strip.
            for (const tabs of split.containerEl.querySelectorAll(".workspace-tabs")) tabs.style.setProperty("min-width", "0", "important");
          }
        }, width);
        await capture(binder, "binder");
        await capture(sidebar, "edition");
        assert.equal(await nav().count(), 2);
        assert.equal(await sidebar.locator(".feuillets-editorial-navigation").count(), 0);
        await nav().first().focus();
        await page.keyboard.press("Enter");
        verify(await back.count() === 1, "keyboard-navigation", "Edition → Composition: Enter");
        if (!(await back.count())) await nav().first().click();
        await back.waitFor();
        await capture(sidebar, "composition");
        await back.press("Space");
        await nav().first().waitFor();
        await nav().last().click();
        await back.waitFor();
        await capture(sidebar, "layout");
        await back.press("Enter");
        await nav().first().waitFor();
        await tab("project").focus();
        await page.keyboard.press("ArrowRight");
        await page.waitForFunction(() => document.activeElement?.id === "feuillets-tab-stats");
        for (const id of ["notes", "research", "journal", "stats", "relecture", "carnets"]) {
          await chooseTab(id);
          await capture(sidebar, id);
        }
        const section = sidebar.locator(".feuillets-carnets-section-head").first();
        await section.waitFor();
        const expanded = await section.getAttribute("aria-expanded");
        assert.match(expanded, /^(true|false)$/);
        const controls = await section.getAttribute("aria-controls");
        assert.ok(controls);
        await section.press("Enter");
        assert.notEqual(await section.getAttribute("aria-expanded"), expanded);
        assert.equal(await page.locator(`[id="${controls}"]`).isVisible(), expanded === "false");
        await section.press("Space");
        assert.equal(await section.getAttribute("aria-expanded"), expanded);
        await editorialToggle.click();
        await binder.locator(".feuillets-editorial-navigation").waitFor();
        await capture(binder, "editorial-binder");
        await open(editorial);
        await sidebar.locator(".feuillets-editorial-context-title").waitFor();
        await capture(sidebar, "editorial-document");
        await nav().first().click();
        await back.waitFor();
        await capture(sidebar, "editorial-composition");
        await back.press("Enter");
        await nav().first().waitFor();
        if (width === 250) {
          await binder.screenshot({ path: join(output, `${locale}-${theme}-binder-editorial.png`) });
          await sidebar.screenshot({ path: join(output, `${locale}-${theme}-edition-editorial.png`) });
        }
        await editorialToggle.click();
        await binder.locator(".feuillets-editorial-navigation").waitFor({ state: "hidden" });
        results.push({ locale, theme, width, ms: Math.round(performance.now() - start) });
        console.log(`${key}: ${results.at(-1).ms} ms`);
      }
    }
  }
  const actual = inventory(findings);
  await json(join(output, "inventory.json"), actual);
  const mutation = await binder.evaluate(el => {
    const injected = el.createDiv({ cls: "feuillets-test-overflow" });
    injected.style.width = "2000px";
    return { width: el.clientWidth, name: injected.className };
  });
  const mutated = await inspectPanel(binder, mutation.width);
  await binder.locator(`.${mutation.name}`).evaluate(el => el.remove());
  assert.ok(mutated.some(finding => finding.name === "overflow" && finding.magnitude > 1000), "The controlled width violation must be detected in native Obsidian");
  const controlled = [];
  recordPanelCase(controlled, "controlled-mutation", mutated);
  assert.ok(excess(inventory([...findings, ...controlled]), actual).some(finding => finding.rule === "overflow"));
  await json(join(output, "controlled-violation.json"), controlled);
  const baselineFile = new URL("./live-baseline.json", import.meta.url);
  const baseline = JSON.parse(await readFile(baselineFile, "utf8"));
  const added = excess(actual, baseline);
  const fixed = excess(baseline, actual);
  for (const entry of added) console.error(`+${entry.difference} ${entry.rule}: ${entry.key}`);
  for (const entry of fixed) console.error(`-${entry.difference} ${entry.rule}: ${entry.key}`);
  if (!added.length && fixed.length && process.argv.includes("--prune")) await json(baselineFile, actual);
  else if (added.length || fixed.length) process.exitCode = 1;
} finally {
  await browser?.close();
  if (child.exitCode === null) child.kill();
  await writeFile(join(output, "obsidian.log"), appLog);
  await json(join(output, "results.json"), { runtime, ms: Math.round(performance.now() - started), results, findings });
}
