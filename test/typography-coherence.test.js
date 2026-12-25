import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "esbuild";
import { chromium } from "playwright";
import { TFile, TFolder } from "obsidian";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { SUPPORTED_LOCALES, setLocale } from "../src/i18n/index.js";
import {
  createFreshDefaultSettings,
  normalizeLoadedSettings,
} from "../src/services/settings-persistence.js";
import { editorialComposition } from "../src/services/editorial-document.js";
import { compile } from "../src/services/compile-export.js";
import { liveTypographyChanges } from "../src/utils/live-typography.js";
import { createFakeVault } from "./helpers/fake-vault.js";

function applyChanges(text, range, settings, paste = false, plain = undefined, autoPairedQuote = false) {
  let out = text;
  const changes = liveTypographyChanges(text, [range], settings, paste, plain, autoPairedQuote);
  for (const change of [...changes].reverse()) {
    out = out.slice(0, change.from) + change.insert + out.slice(change.to);
  }
  return out;
}

test("default typography settings across all 6 supported locales never impose French typography on non-French fresh installs while preserving explicit preferences", () => {
  // Neutral fallback defaults must not force French typography
  assert.equal(DEFAULT_SETTINGS.liveGuillemets, false);
  assert.equal(DEFAULT_SETTINGS.exportFrenchTypography, false);

  for (const locale of SUPPORTED_LOCALES) {
    const fresh = createFreshDefaultSettings(locale);
    const expectFrench = locale === "fr";
    assert.equal(fresh.liveGuillemets, expectFrench, `fresh liveGuillemets for ${locale}`);
    assert.equal(fresh.exportFrenchTypography, expectFrench, `fresh exportFrenchTypography for ${locale}`);
    assert.equal(fresh.epubLanguage, locale, `fresh epubLanguage for ${locale}`);
    assert.equal(fresh.liveApostrophe, true, `fresh liveApostrophe remains enabled for ${locale}`);
    assert.equal(fresh.liveEllipsis, true, `fresh liveEllipsis remains enabled for ${locale}`);
    assert.equal(fresh.liveDashes, true, `fresh liveDashes remains enabled for ${locale}`);
  }

  // Explicit Feuillets plugin language overrides Obsidian UI language when typography keys are omitted
  const enPlugin = normalizeLoadedSettings({ language: "en" }, { resolveLabels: () => [] }).settings;
  assert.equal(enPlugin.liveGuillemets, false);
  assert.equal(enPlugin.exportFrenchTypography, false);
  assert.equal(enPlugin.epubLanguage, "en");

  const frPlugin = normalizeLoadedSettings({ language: "fr" }, { resolveLabels: () => [] }).settings;
  assert.equal(frPlugin.liveGuillemets, true);
  assert.equal(frPlugin.exportFrenchTypography, true);
  assert.equal(frPlugin.epubLanguage, "fr");

  // Explicit user preferences are strictly preserved regardless of language!
  const explicitEnWithFrench = normalizeLoadedSettings(
    { language: "en", liveGuillemets: true, exportFrenchTypography: true, epubLanguage: "fr" },
    { resolveLabels: () => [] },
  ).settings;
  assert.equal(explicitEnWithFrench.liveGuillemets, true);
  assert.equal(explicitEnWithFrench.exportFrenchTypography, true);
  assert.equal(explicitEnWithFrench.epubLanguage, "fr");

  const explicitFrWithoutFrench = normalizeLoadedSettings(
    { language: "fr", liveGuillemets: false, exportFrenchTypography: false, epubLanguage: "en" },
    { resolveLabels: () => [] },
  ).settings;
  assert.equal(explicitFrWithoutFrench.liveGuillemets, false);
  assert.equal(explicitFrWithoutFrench.exportFrenchTypography, false);
  assert.equal(explicitFrWithoutFrench.epubLanguage, "en");
});

test("export and editorial document French typography inherit settings.exportFrenchTypography and honor per-document overrides", async () => {
  const project = new TFolder("Novel");
  const manuscript = new TFolder("Novel/Manuscript");
  const edition = new TFolder("Novel/Edition");
  const scene = new TFile("Novel/Manuscript/Scene.md", '---\ntitle: Scene\norder: 1\n---\nHe said: "hello"!\n');
  const pitch = new TFile("Novel/Edition/Pitch.md", '---\ntitle: Pitch\n---\nNote: "important"!\n');
  project.children = [manuscript, edition];
  manuscript.parent = project;
  edition.parent = project;
  manuscript.children = [scene];
  scene.parent = manuscript;
  edition.children = [pitch];
  pitch.parent = edition;

  const { vault } = createFakeVault([project, manuscript, edition, scene, pitch]);
  vault.cachedRead = vault.read;
  const app = { vault, metadataCache: { getFileCache: () => ({ frontmatter: {} }) } };

  // 1. Fresh English settings -> exportFrenchTypography = false -> NO French guillemets or NBSP on compile OR editorial doc
  const enSettings = createFreshDefaultSettings("en");
  enSettings.projectFolder = manuscript.path;
  enSettings.projects = [manuscript.path];
  enSettings.insertTitles = false;
  enSettings.insertSceneTitles = false;

  assert.equal(editorialComposition(enSettings, pitch).frenchTypography, false);

  const enCompiled = await compile(app, enSettings);
  assert.ok(enCompiled.manuscript.includes('He said: "hello"!'), "English compile must preserve straight quotes and ASCII colon spacing");
  assert.equal(enCompiled.manuscript.includes("\u00AB"), false);

  const enEditorial = await compile(app, enSettings, null, { type: "file", projectRoot: manuscript.path, path: pitch.path });
  assert.ok(enEditorial.manuscript.includes('Note: "important"!'), "Editorial document must inherit exportFrenchTypography=false");
  assert.equal(enEditorial.manuscript.includes("\u00AB"), false);

  // 2. Explicit per-document override `frenchTypography: true` works even when global is false
  enSettings.editorialDocuments = { [pitch.path]: { frenchTypography: true } };
  assert.equal(editorialComposition(enSettings, pitch).frenchTypography, true);
  const enEditorialForced = await compile(app, enSettings, null, { type: "file", projectRoot: manuscript.path, path: pitch.path });
  assert.ok(enEditorialForced.manuscript.includes("\u00AB\u202Fimportant\u202F\u00BB"));

  // 3. Fresh French settings -> exportFrenchTypography = true -> applies French typography unless explicitly disabled
  const frSettings = createFreshDefaultSettings("fr");
  frSettings.projectFolder = manuscript.path;
  frSettings.projects = [manuscript.path];
  frSettings.insertTitles = false;
  frSettings.insertSceneTitles = false;

  assert.equal(editorialComposition(frSettings, pitch).frenchTypography, true);
  const frCompiled = await compile(app, frSettings);
  assert.ok(frCompiled.manuscript.includes("\u00AB\u202Fhello\u202F\u00BB"));

  frSettings.editorialDocuments = { [pitch.path]: { frenchTypography: false } };
  assert.equal(editorialComposition(frSettings, pitch).frenchTypography, false);
  const frEditorialDisabled = await compile(app, frSettings, null, { type: "file", projectRoot: manuscript.path, path: pitch.path });
  assert.ok(frEditorialDisabled.manuscript.includes('Note: "important"!'));

  setLocale("en");
});

test("liveTypographyChanges handles guillemets and dashes on typing only, respects protected ranges, and never alters pasted quotes or dashes", () => {
  const full = { liveApostrophe: true, liveEllipsis: true, liveGuillemets: true, liveDashes: true };
  const noGuillemets = { liveApostrophe: true, liveEllipsis: true, liveGuillemets: false, liveDashes: true };

  // Opening and closing guillemets on typing
  assert.equal(applyChanges('"', { from: 0, to: 1 }, full, false), "\u00AB\u00A0");
  assert.equal(applyChanges('Il dit "', { from: 7, to: 8 }, full, false), "Il dit \u00AB\u00A0");
  assert.equal(applyChanges('\u00AB\u00A0Bonjour"', { from: 9, to: 10 }, full, false), "\u00AB\u00A0Bonjour\u00A0\u00BB");

  // Auto-paired quotes `""` from Obsidian's autoPairBrackets
  assert.equal(applyChanges('Il dit ""', { from: 7, to: 9 }, full, false, undefined, true), "Il dit \u00AB\u00A0");
  assert.equal(applyChanges('\u00AB\u00A0Bonjour !""', { from: 11, to: 13 }, full, false, undefined, true), "\u00AB\u00A0Bonjour !\u00A0\u00BB");

  // Disabled liveGuillemets leaves straight quotes untouched
  assert.equal(applyChanges('He said "', { from: 8, to: 9 }, noGuillemets, false), 'He said "');

  // Dashes on space typed after -- or --- (not ----)
  assert.equal(applyChanges("--- ", { from: 3, to: 4 }, full, false), "\u2014\u00A0");
  assert.equal(applyChanges("mot -- ", { from: 6, to: 7 }, full, false), "mot \u2013\u00A0");
  assert.equal(applyChanges("---- ", { from: 4, to: 5 }, full, false), "---- ");
  assert.equal(applyChanges("--- ", { from: 3, to: 4 }, { ...full, liveDashes: false }, false), "--- ");

  // Paste MUST NEVER rewrite straight quotes or dashes in historical text
  const pasted = 'Historical "quoted" text -- and --- dashes.';
  assert.equal(applyChanges(pasted, { from: 0, to: pasted.length }, full, true, pasted), pasted);

  // Protected ranges: YAML, fenced code, inline code, links, HTML attributes, math, escapes
  for (const [before, typed, after] of [
    ["---\ntitle: ", '"', "\n---"],
    ["```js\nconst s = ", '"', "\n```"],
    ["`const s = ", '"', "`"],
    ["<span class=", '"', ">"],
    ["\\", '"', ""],
    ["[[Note|", '"', "]]"],
    ["$x = ", '"', "$"],
    ["---\nkey: ---", " ", "\n---"],
    ["```txt\n---", " ", "\n```"],
    ["`---", " ", "`"],
  ]) {
    const src = before + typed + after;
    assert.equal(
      applyChanges(src, { from: before.length, to: before.length + typed.length }, full, false),
      src,
      `protected context must stay untouched: ${JSON.stringify(src)}`,
    );
  }
});

test("Feuillet and Continu share identical CM6 guillemets, dashes, undo/redo, auto-pair, and paste immunity", async (t) => {
  const bundle = await build({
    stdin: {
      contents: `
        export { EditorState, EditorSelection } from "@codemirror/state";
        export { EditorView } from "@codemirror/view";
        export { history, isolateHistory, undo, redo } from "@codemirror/commands";
        export { createLiveTypographyExtension, typographySegmentContext } from "./src/utils/cm-live-typography.ts";
        export { scriveningsBoundaryGuard, scriveningsBoundariesField, setScriveningsBoundaryOffsetsEffect } from "./src/utils/cm-scrivenings.ts";
      `,
      resolveDir: resolve("."),
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "TypoParityTest",
    alias: { "@codemirror/state": resolve("node_modules/@codemirror/state/dist/index.js") },
    plugins: [{
      name: "obsidian-runtime",
      setup(builder) {
        builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: resolve("test/obsidian-runtime-stub.mjs") }));
      },
    }],
  });

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (err) => errors.push(err.message));
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const runScenario = async (mode, liveGuillemets) => page.evaluate(({ mode, liveGuillemets }) => {
    const api = window.TypoParityTest;
    const isContinu = mode === "continu";
    const initialDoc = isContinu ? "Premier feuillet\n\nSecond feuillet" : "";
    const boundaries = isContinu ? [17] : null;
    const options = { liveApostrophe: true, liveEllipsis: true, liveGuillemets, liveDashes: true };
    const context = (state, from, to) => (
      boundaries === null
        ? { from: 0, to: state.doc.length }
        : api.typographySegmentContext(state, state.field(api.scriveningsBoundariesField), from, to)
    );
    const view = new api.EditorView({
      parent: document.body,
      state: api.EditorState.create({
        doc: initialDoc,
        extensions: [
          api.history(),
          api.createLiveTypographyExtension(() => options, context),
          ...(boundaries === null ? [] : [api.scriveningsBoundariesField, api.scriveningsBoundaryGuard]),
        ],
      }),
    });
    if (boundaries !== null) {
      view.dispatch({ effects: api.setScriveningsBoundaryOffsetsEffect.of(boundaries) });
    }
    const startOffset = isContinu ? initialDoc.length : 0;
    const typeText = (chars, autoPair = false) => {
      if (autoPair) {
        const pos = view.state.selection.main.head;
        view.dispatch({
          changes: { from: pos, to: pos, insert: '""' },
          selection: api.EditorSelection.cursor(pos + 1),
          userEvent: "input.type",
        });
        return;
      }
      for (const ch of chars) {
        const pos = view.state.selection.main.head;
        view.dispatch({
          changes: { from: pos, to: pos, insert: ch },
          selection: api.EditorSelection.cursor(pos + ch.length),
          userEvent: "input.type",
        });
      }
    };

    // Place cursor at end of second segment (Continu) or start (Feuillet)
    view.dispatch({ selection: api.EditorSelection.cursor(startOffset) });
    if (isContinu) typeText("\n");
    const lineStart = view.state.selection.main.head;

    // 1. Type em-dash + opening quote + word + closing quote (isolated undo step for closing quote)
    typeText("--- ");
    typeText('"', true); // simulates autoPairBrackets inserting "" with cursor inside
    typeText("Bonjour");
    {
      const pos = view.state.selection.main.head;
      view.dispatch({
        changes: { from: pos, to: pos, insert: '"' },
        selection: api.EditorSelection.cursor(pos + 1),
        annotations: api.isolateHistory.of("before"),
        userEvent: "input.type",
      });
    }
    const afterTyping = view.state.doc.sliceString(lineStart);

    // 2. Undo closing quote
    api.undo(view);
    const afterUndo = view.state.doc.sliceString(lineStart);

    // 3. Redo closing quote
    api.redo(view);
    const afterRedo = view.state.doc.sliceString(lineStart);

    // 4. Paste historical text with straight quotes and dashes -> MUST remain untouched
    const pastePos = view.state.selection.main.head;
    const historical = ' "old" -- keep';
    view.dispatch({
      changes: { from: pastePos, to: pastePos, insert: historical },
      selection: api.EditorSelection.cursor(pastePos + historical.length),
      userEvent: "input.paste",
    });
    const afterPaste = view.state.doc.sliceString(lineStart);

    view.destroy();
    return { afterTyping, afterUndo, afterRedo, afterPaste };
  }, { mode, liveGuillemets });

  // French mode: Feuillet and Continu MUST produce identical guillemets and dashes!
  const feuilletFr = await runScenario("feuillet", true);
  const continuFr = await runScenario("continu", true);
  assert.equal(feuilletFr.afterTyping, "\u2014\u00A0\u00AB\u00A0Bonjour\u00A0\u00BB");
  assert.deepEqual(continuFr, feuilletFr, "Continu must behave identically to Feuillet for guillemets, dashes, undo/redo, and paste");
  assert.equal(feuilletFr.afterUndo, "\u2014\u00A0\u00AB\u00A0Bonjour");
  assert.equal(feuilletFr.afterRedo, "\u2014\u00A0\u00AB\u00A0Bonjour\u00A0\u00BB");
  assert.equal(feuilletFr.afterPaste, '\u2014\u00A0\u00AB\u00A0Bonjour\u00A0\u00BB "old" -- keep');

  // Non-French mode (liveGuillemets: false): quotes stay straight, dashes still work identically in both editors!
  const feuilletEn = await runScenario("feuillet", false);
  const continuEn = await runScenario("continu", false);
  assert.equal(feuilletEn.afterTyping, '\u2014\u00A0"Bonjour""');
  assert.deepEqual(continuEn, feuilletEn, "Continu and Feuillet must remain identical when liveGuillemets is false");

  assert.deepEqual(errors, []);
});
