import test from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { builtinModules } from "node:module";
import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { chromium } from "playwright";

test("Markdown editor and Preview maintain bidirectional cursor sync across multiple pages", async (t) => {
  const bundle = await build({
    stdin: {
      contents: `export { PreviewView } from "./src/views/preview-view.ts";
      export { EditorState } from "@codemirror/state";
      export { EditorView, keymap } from "@codemirror/view";
      export { defaultKeymap } from "@codemirror/commands";
      export { createEditorCursorTrackingExtension, editorCorrespondenceExtension } from "./src/services/editor-cursor-tracking.ts";
      export { editorInfoField, MarkdownRenderer, MarkdownView, TFolder } from "obsidian";
      export { DEFAULT_SETTINGS } from "./src/default-settings.ts";
      export { createFakeVault } from "./test/helpers/fake-vault.ts";
      export { createFileScope, createProjectScope } from "./src/services/compile-scope.ts";`,
      resolveDir: resolve("."),
    },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "PreviewCursorTest",
    external: ["electron", ...builtinModules, ...builtinModules.map((name) => `node:${name}`)],
    plugins: [{
      name: "obsidian-runtime",
      setup(builder) {
        builder.onResolve({ filter: /^obsidian$/ }, () => ({ path: resolve("test/obsidian-runtime-stub.mjs") }));
        builder.onLoad({ filter: /obsidian-runtime-stub\.mjs$/ }, ({ path }) => ({
          contents: 'import { StateField } from "@codemirror/state";\n' + readFileSync(path, "utf8")
            .replace(
              'export const editorInfoField = { __brand: "editorInfoField" };',
              'export const editorInfoField = StateField.define({ create: () => ({ file: null }), update: (value) => value });',
            ),
          loader: "js",
        }));
      },
    }],
  });

  const browser = await chromium.launch({ headless: true });
  t.after(() => browser.close());

  async function open(context, options = {}) {
    const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.stack || error.message));
    context.after(async () => {
      await page.evaluate(() => window.harness?.view?.onClose());
      await page.close();
      assert.deepEqual(errors, []);
    });
    await page.addStyleTag({ content: readFileSync("styles.css", "utf8") });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    await page.evaluate(async (opts) => {
      const api = window.PreviewCursorTest;
      const make = (tag, spec = {}, parent) => {
        const el = document.createElement(tag);
        if (spec.cls) el.className = spec.cls;
        if (spec.text) el.textContent = spec.text;
        if (spec.type) el.type = spec.type;
        if (spec.value !== undefined) el.value = spec.value;
        for (const [k, v] of Object.entries(spec.attr || {})) el.setAttribute(k, v);
        parent?.appendChild(el);
        return el;
      };
      window.createEl = make;
      window.createDiv = (spec) => make("div", spec);
      window.createSpan = (spec) => make("span", spec);
      HTMLElement.prototype.createEl = function (tag, spec) { return make(tag, spec, this); };
      HTMLElement.prototype.createDiv = function (spec) { return this.createEl("div", spec); };
      HTMLElement.prototype.createSpan = function (spec) { return this.createEl("span", spec); };
      HTMLElement.prototype.empty = function () { this.replaceChildren(); };
      HTMLElement.prototype.setText = function (text) { this.textContent = text; return this; };
      HTMLElement.prototype.setAttr = function (name, value) { this.setAttribute(name, value); };
      HTMLElement.prototype.addClass = function (...names) { this.classList.add(...names.flatMap((n) => n.split(" "))); };
      HTMLElement.prototype.removeClass = function (...names) { this.classList.remove(...names); };
      HTMLElement.prototype.toggleClass = function (name, on) { this.classList.toggle(name, on); };
      HTMLElement.prototype.hasClass = function (name) { return this.classList.contains(name); };
      HTMLElement.prototype.setCssStyles = function (styles) { Object.assign(this.style, styles); };
      HTMLElement.prototype.isShown = function () { return !this.hidden; };

      api.MarkdownRenderer.render = async (_app, markdown, container) => {
        const footnotes = [];
        for (const rawBlock of markdown.split(/\n\n+/u)) {
          const block = rawBlock.trim();
          if (!block) continue;
          if (/^\[\^[^\]]+\]:/u.test(block)) { footnotes.push(block); continue; }
          if (/^\[[^\]^][^\]]*\]:\s*\S/u.test(block)) continue;
          if (/^%%[\s\S]*%%$/u.test(block)) { container.createEl("p"); continue; }
          if (block.startsWith("# ")) { container.createEl("h1", { text: block.slice(2) }); continue; }
          container.createEl("p", { text: block.replace(/\[\^[^\]]+\]/gu, "1") });
        }
        if (footnotes.length) {
          const section = container.createEl("section", { cls: "footnotes" });
          const ol = section.createEl("ol");
          footnotes.forEach((fn, index) => {
            ol.createEl("li", { attr: { id: `fn-${index + 1}` }, text: fn.replace(/^\[\^[^\]]+\]:\s*/u, "") });
          });
        }
      };

      const root = new api.TFolder("Projet/Manuscrit");
      const { vault, fileManager } = api.createFakeVault([root]);
      vault.cachedRead = vault.read;
      const metadata = new Map();

      const buildSections = (content, extraSections = []) => {
        const lines = content.split("\n");
        const sections = [];
        let line = 0;
        if (lines[0] === "---") {
          const close = lines.indexOf("---", 1);
          if (close > 0) {
            sections.push({ type: "yaml", position: { start: { line: 0, col: 0 }, end: { line: close, col: 3 } } });
            line = close + 1;
          }
        }
        while (line < lines.length) {
          if (!lines[line].trim()) { line++; continue; }
          const text = lines[line];
          const type = text.startsWith("# ") ? "heading"
            : /^\[\^[^\]]+\]:/u.test(text) ? "footnoteDefinition"
              : /^\[[^\]^][^\]]*\]:\s*\S/u.test(text) ? "definition"
                : "paragraph";
          sections.push({ type, position: { start: { line, col: 0 }, end: { line, col: text.length } } });
          line++;
        }
        for (const extra of extraSections) sections.push(extra);
        return sections;
      };

      const para = (n) =>
        `Paragraphe ${n}. Un long passage narratif avec des phrases ordinaires et suffisamment de mots pour remplir plusieurs pages dans l'aperçu paginé. `.repeat(4).trim();

      const s1Content = [
        "---",
        "title: Scène 1",
        "compile: true",
        "role: scene",
        "---",
        "",
        "# Première scène",
        "",
        ...Array.from({ length: 16 }, (_, i) => para(i + 1)).flatMap((p) => [p, ""]),
      ].join("\n");

      const s2Content = [
        "---",
        "title: Scène 2",
        "compile: true",
        "role: scene",
        "---",
        "",
        "# Deuxième scène",
        "",
        ...Array.from({ length: 12 }, (_, i) => para(i + 17)).flatMap((p) => [p, ""]),
      ].join("\n");

      const sFootnoteContent = [
        "---",
        "title: Scène annotée",
        "compile: true",
        "role: scene",
        "---",
        "",
        "# Scène annotée",
        "",
        "%% Commentaire bloc %%",
        "",
        "Introduction avec note[^1] et lien.",
        "",
        ...Array.from({ length: 10 }, (_, i) => para(i + 1)).flatMap((p) => [p, ""]),
        "[^1]: Note de bas de page réelle.",
        "",
        "[ref]: https://example.test",
        "",
      ].join("\n");

      const f1 = await vault.create(`${root.path}/Scene 1.md`, s1Content);
      const f2 = await vault.create(`${root.path}/Scene 2.md`, s2Content);
      const fNote = await vault.create(`${root.path}/Scene Note.md`, sFootnoteContent);

      metadata.set(f1.path, { frontmatter: { compile: true, role: "scene" }, sections: buildSections(s1Content) });
      metadata.set(f2.path, { frontmatter: { compile: true, role: "scene" }, sections: buildSections(s2Content) });
      // Include Obsidian's real phantom `text` and `element` sections emitted on files with footnotes.
      const lastLine = sFootnoteContent.split("\n").length - 1;
      metadata.set(fNote.path, {
        frontmatter: { compile: true, role: "scene" },
        sections: buildSections(sFootnoteContent, [
          { type: "text", position: { start: { line: lastLine, col: 0 }, end: { line: lastLine, col: 0 } } },
          { type: "element", position: { start: { line: lastLine, col: 0 }, end: { line: lastLine, col: 0 } } },
        ]),
      });

      const editorHost = make("div", {}, document.body);
      Object.assign(editorHost.style, { position: "fixed", left: "0px", top: "0px", width: "560px", height: "760px" });

      let activeFile = opts.initialFile === "note" ? fNote : f1;
      let activeViewRef = null;
      const listeners = new Map();
      const emit = (name) => { for (const cb of listeners.get(name) || []) cb(); };
      const opened = [];

      let view;
      let cm;
      const mountMarkdownFor = async (file) => {
        const text = await vault.read(file);
        if (cm) cm.destroy();
        editorHost.replaceChildren();
        cm = new api.EditorView({
          parent: editorHost,
          state: api.EditorState.create({
            doc: text,
            selection: { anchor: opts.initialCursorOffset ?? 0 },
            extensions: [
              api.keymap.of(api.defaultKeymap),
              api.EditorView.lineWrapping,
              api.EditorView.theme({ "&": { height: "760px", width: "560px" }, ".cm-scroller": { overflow: "auto" } }),
              api.editorInfoField.init(() => ({ file })),
              api.editorCorrespondenceExtension,
              api.createEditorCursorTrackingExtension((change) => view?.onEditorCursorChanged(change)),
            ],
          }),
        });
      };

      const editorAdapter = {
        get cm() { return cm; },
        getValue: () => cm.state.doc.toString(),
        getCursor: () => {
          const head = cm.state.selection.main.head;
          const line = cm.state.doc.lineAt(head);
          return { line: line.number - 1, ch: head - line.from };
        },
        setCursor: (pos) => {
          const lineNo = Math.max(1, Math.min(cm.state.doc.lines, pos.line + 1));
          const line = cm.state.doc.line(lineNo);
          const anchor = line.from + Math.max(0, Math.min(line.length, pos.ch));
          cm.dispatch({ selection: { anchor } });
        },
        scrollIntoView: (range) => {
          const lineNo = Math.max(1, Math.min(cm.state.doc.lines, range.from.line + 1));
          const line = cm.state.doc.line(lineNo);
          const pos = line.from + Math.max(0, Math.min(line.length, range.from.ch));
          cm.dispatch({ effects: api.EditorView.scrollIntoView(pos, { y: "center" }) });
        },
        focus: () => cm.focus(),
      };

      await mountMarkdownFor(activeFile);

      const mdView = Object.create(api.MarkdownView.prototype);
      mdView.file = activeFile;
      mdView.contentEl = editorHost;
      mdView.editor = editorAdapter;
      activeViewRef = mdView;

      const mdLeaf = {
        view: mdView,
        openFile: async (file) => {
          opened.push(file.path);
          const changed = activeFile.path !== file.path;
          activeFile = file;
          mdView.file = file;
          if (changed) {
            await mountMarkdownFor(file);
            // Simulate Obsidian placing a transient caret on the blank line right after YAML frontmatter.
            const lines = cm.state.doc.toString().split("\n");
            const afterYaml = lines[0] === "---" ? lines.indexOf("---", 1) + 1 : 0;
            const target = cm.state.doc.line(Math.min(cm.state.doc.lines, afterYaml + 1)).from;
            cm.dispatch({ selection: { anchor: target } });
          }
          emit("file-open");
        },
      };

      const previewHost = make("div", {}, document.body);
      Object.assign(previewHost.style, { position: "fixed", left: "580px", top: "0px", width: "680px", height: "760px" });
      const previewLeaf = { view: null };

      const app = {
        vault,
        fileManager,
        metadataCache: { getFileCache: (file) => metadata.get(file.path) || null },
        workspace: {
          on: (name, cb) => { (listeners.get(name) || listeners.set(name, []).get(name)).push(cb); return { name, cb }; },
          getActiveFile: () => activeFile,
          getActiveViewOfType: (ctor) => (ctor === api.MarkdownView && activeViewRef === mdView ? mdView : null),
          getLeavesOfType: (type) => (type === "markdown" ? [mdLeaf] : []),
          setActiveLeaf: (leaf) => {
            activeViewRef = leaf?.view ?? null;
            emit("active-leaf-change");
          },
          getLeaf: () => mdLeaf,
        },
      };

      const settings = { ...api.DEFAULT_SETTINGS, projectFolder: root.path, exportTemplate: "roman", previewMode: "scene" };
      const plugin = {
        settings,
        getProjectFolder: () => root,
        getLeafForOpeningFile: () => mdLeaf,
        saveSettings: async () => {},
      };

      view = new api.PreviewView({ app, contentEl: previewHost }, plugin);
      previewLeaf.view = view;
      view.app = app;
      view.contentEl = previewHost;
      if (opts.scope === "file") view._compileScope = api.createFileScope(root.path, activeFile.path);
      else if (opts.scope === "project") view._compileScope = api.createProjectScope(root.path);

      const settle = async () => {
        for (let i = 0; i < 6; i++) await new Promise(requestAnimationFrame);
      };

      await view.onOpen();
      await settle();

      window.harness = {
        api,
        app,
        vault,
        metadata,
        view,
        mdLeaf,
        mdView,
        previewLeaf,
        files: { f1, f2, fNote },
        opened,
        settle,
        emit,
        getCm: () => cm,
        setActiveView: (v) => { activeViewRef = v; emit("active-leaf-change"); },
        markerState: () => {
          const doc = view.previewFrame?.contentDocument;
          const marker = doc?.querySelector(".feuillets-preview-caret-marker");
          const vp = view.previewViewport;
          const frame = view.previewFrame;
          let inView = false;
          if (marker && vp && frame) {
            const m = marker.getBoundingClientRect();
            const f = frame.getBoundingClientRect();
            const v = vp.getBoundingClientRect();
            inView = (f.top - v.top + m.top) >= -1 && (f.top - v.top + m.bottom) <= v.height + 1;
          }
          return {
            pages: doc?.querySelectorAll(".pdf-page").length ?? 0,
            blocks: doc?.querySelectorAll("[data-source-block-path]").length ?? 0,
            vpScrollTop: Math.round(vp?.scrollTop ?? -1),
            cursor: editorAdapter.getCursor(),
            mdFile: mdView.file.path,
            activeIsMarkdown: activeViewRef === mdView,
            marker: marker ? { ...marker.dataset } : null,
            inView,
          };
        },
      };
    }, options);

    await page.waitForFunction(() => window.harness?.view?.frameLoaded && !window.harness?.view?.refreshInFlight);
    await page.evaluate(() => window.harness.settle());
    return page;
  }

  await t.test("Initial Preview load marks the active Markdown cursor and multi-page cursor jumps reveal the marker", async (context) => {
    // Line 8 is Paragraphe 1 (after YAML frontmatter + H1).
    const page = await open(context, { scope: "file", initialCursorOffset: 75 });
    const initial = await page.evaluate(() => window.harness.markerState());
    assert.ok(initial.pages >= 3, `Expected multi-page preview, got ${initial.pages}`);
    assert.ok(initial.marker, "Initial marker must render on load");
    assert.equal(initial.marker.precision, "line");
    assert.equal(Number(initial.marker.line), initial.cursor.line);
    assert.equal(initial.inView, true);

    // Jump cursor to Paragraphe 15 (near end of multi-page document).
    const onLastPage = await page.evaluate(async () => {
      const h = window.harness;
      const lines = h.mdView.editor.getValue().split("\n");
      const targetLine = lines.findIndex((line) => line.startsWith("Paragraphe 15."));
      h.mdView.editor.setCursor({ line: targetLine, ch: 22 });
      await h.settle();
      return { expectedLine: targetLine, state: h.markerState() };
    });
    assert.equal(onLastPage.state.marker?.precision, "line");
    assert.equal(Number(onLastPage.state.marker?.line), onLastPage.expectedLine);
    assert.equal(Number(onLastPage.state.marker?.ch), 22);
    assert.equal(onLastPage.state.inView, true);
    assert.ok(onLastPage.state.vpScrollTop > initial.vpScrollTop, "Preview must scroll to reveal off-screen page marker");

    // Moving one character within an already-visible line keeps Preview scroll stationary.
    const beforeArrow = onLastPage.state.vpScrollTop;
    const afterArrow = await page.evaluate(async () => {
      const h = window.harness;
      const cur = h.mdView.editor.getCursor();
      h.mdView.editor.setCursor({ line: cur.line, ch: cur.ch + 1 });
      await h.settle();
      return h.markerState();
    });
    assert.equal(Number(afterArrow.marker?.ch), 23);
    assert.equal(afterArrow.vpScrollTop, beforeArrow);

    // Jumping back to Paragraphe 1 (page 1) brings the marker back into view.
    const backToPage1 = await page.evaluate(async () => {
      const h = window.harness;
      const lines = h.mdView.editor.getValue().split("\n");
      const targetLine = lines.findIndex((line) => line.startsWith("Paragraphe 1."));
      h.mdView.editor.setCursor({ line: targetLine, ch: 12 });
      await h.settle();
      return { expectedLine: targetLine, state: h.markerState() };
    });
    assert.equal(Number(backToPage1.state.marker?.line), backToPage1.expectedLine);
    assert.equal(backToPage1.state.marker?.precision, "line");
    assert.equal(backToPage1.state.inView, true);
  });

  await t.test("Preview click navigates to the clicked character on a later page and preserves Preview scroll and focus transitions", async (context) => {
    const page = await open(context, { scope: "file", initialCursorOffset: 75 });

    // Scroll Preview to Paragraphe 13 and click inside its text.
    const target = await page.evaluate(async () => {
      const h = window.harness;
      const doc = h.view.previewFrame.contentDocument;
      const block = Array.from(doc.querySelectorAll("[data-source-block-path]"))
        .find((el) => (el.textContent || "").includes("Paragraphe 13."));
      const startLine = Number(block.getAttribute("data-source-start-line"));
      h.view.previewViewport.scrollTop = Math.max(0, block.getBoundingClientRect().top - 120);
      await h.settle();
      const b = block.getBoundingClientRect();
      const f = h.view.previewFrame.getBoundingClientRect();
      return {
        startLine,
        x: f.left + b.left + 120,
        y: f.top + b.top + 8,
        vpBefore: Math.round(h.view.previewViewport.scrollTop),
      };
    });

    await page.mouse.click(target.x, target.y);
    await page.evaluate(() => window.harness.settle());
    const afterClick = await page.evaluate(() => {
      const h = window.harness;
      const cm = h.mdView.editor.cm;
      return { ...h.markerState(), focused: cm.hasFocus, caret: !!cm.dom.querySelector(".cm-feuillets-preview-caret") };
    });
    assert.equal(afterClick.focused, false);
    assert.equal(afterClick.caret, true);
    assert.equal(afterClick.cursor.line, target.startLine);
    assert.ok(afterClick.cursor.ch > 0, `Expected exact clicked column > 0, got ${afterClick.cursor.ch}`);
    assert.equal(Number(afterClick.marker?.line), target.startLine);
    assert.equal(Number(afterClick.marker?.ch), afterClick.cursor.ch);
    assert.ok(Math.abs(afterClick.vpScrollTop - target.vpBefore) <= 2, "Preview scroll must remain stable on click");

    // Switching focus to Preview preserves both marker and Preview scroll.
    const afterFocusPreview = await page.evaluate(async () => {
      const h = window.harness;
      h.setActiveView(h.view);
      await h.settle();
      return h.markerState();
    });
    assert.equal(afterFocusPreview.activeIsMarkdown, false);
    assert.equal(Number(afterFocusPreview.marker?.line), target.startLine);
    assert.equal(afterFocusPreview.vpScrollTop, afterClick.vpScrollTop);

    // Moving cursor in the followed Markdown pane before active-leaf-change still updates the marker.
    const afterReturnMove = await page.evaluate(async () => {
      const h = window.harness;
      const lines = h.mdView.editor.getValue().split("\n");
      const targetLine = lines.findIndex((line) => line.startsWith("Paragraphe 14."));
      h.mdView.editor.focus();
      h.mdView.editor.setCursor({ line: targetLine, ch: 18 });
      await h.settle();
      return { expectedLine: targetLine, state: h.markerState() };
    });
    assert.equal(Number(afterReturnMove.state.marker?.line), afterReturnMove.expectedLine);
    assert.equal(Number(afterReturnMove.state.marker?.ch), 18);
  });

  await t.test("A source selection across pages highlights only the paginated text", async (context) => {
    const page = await open(context, { scope: "file" });
    const result = await page.evaluate(async () => {
      const h = window.harness;
      const cm = h.getCm();
      const text = cm.state.doc.toString();
      cm.focus();
      cm.dispatch({ selection: { anchor: text.indexOf("Paragraphe 2."), head: text.indexOf("Paragraphe 14.") } });
      await h.settle();
      const doc = h.view.previewFrame.contentDocument;
      const ranges = Array.from(doc.defaultView.CSS.highlights.get("feuillets-preview-selection") ?? []);
      const findPage = (node) => node.parentElement.closest(".pdf-page");
      return {
        spans: new Set(ranges.map((range) => findPage(range.startContainer))).size,
        confined: ranges.every((range) => findPage(range.startContainer) === findPage(range.endContainer)),
        nativeSelection: doc.getSelection().toString(),
      };
    });
    assert.ok(result.spans >= 3);
    assert.equal(result.confined, true);
    assert.equal(result.nativeSelection, "");
  });

  await t.test("Blank lines retain a block fallback marker and live edits survive refresh with stale metadataCache", async (context) => {
    const page = await open(context, { scope: "none", initialCursorOffset: 75 });

    // Moving cursor onto a blank line between paragraphs keeps a fallback marker on the nearest block.
    const onBlank = await page.evaluate(async () => {
      const h = window.harness;
      const lines = h.mdView.editor.getValue().split("\n");
      const blankLine = lines.findIndex((line, i) => i > 6 && line.trim() === "");
      h.mdView.editor.setCursor({ line: blankLine, ch: 0 });
      await h.settle();
      return { blankLine, state: h.markerState() };
    });
    assert.ok(onBlank.state.marker, "Blank line must retain a fallback marker instead of disappearing");
    assert.equal(onBlank.state.marker.precision, "block");
    assert.equal(Number(onBlank.state.marker.line), onBlank.blankLine);

    // Insert a brand-new paragraph in the live editor WITHOUT updating metadataCache.sections,
    // then refresh Preview in scene mode (applySingleFileBlockSourceMarkers).
    const afterLiveEdit = await page.evaluate(async () => {
      const h = window.harness;
      const cm = h.getCm();
      const lines = h.mdView.editor.getValue().split("\n");
      const p3Line = lines.findIndex((line) => line.startsWith("Paragraphe 3."));
      const lineInfo = cm.state.doc.line(p3Line + 1);
      const inserted = "\n\nNouveau paragraphe ajouté avant la sauvegarde disque.";
      cm.dispatch({
        changes: { from: lineInfo.to, insert: inserted },
        selection: { anchor: lineInfo.to + inserted.length },
      });
      h.emit("editor-change");
      h.mdView.editor.focus();
      await h.view.refreshPreview(true);
      await h.settle();
      return { expectedLine: p3Line + 2, state: h.markerState() };
    });
    assert.ok(afterLiveEdit.state.blocks > 0, "Live edit must not drop block source markers");
    assert.equal(afterLiveEdit.state.marker?.precision, "line");
    assert.equal(Number(afterLiveEdit.state.marker?.line), afterLiveEdit.expectedLine);
    assert.equal(afterLiveEdit.state.inView, true);
  });

  await t.test("Documents with footnotes, link definitions and comments keep cursor sync in scene mode and file scope", async (context) => {
    for (const scope of ["none", "file"]) {
      const page = await open(context, { scope, initialFile: "note", initialCursorOffset: 0 });
      const result = await page.evaluate(async () => {
        const h = window.harness;
        const lines = h.mdView.editor.getValue().split("\n");
        const targetLine = lines.findIndex((line) => line.startsWith("Paragraphe 8."));
        h.mdView.editor.setCursor({ line: targetLine, ch: 15 });
        await h.settle();
        return { expectedLine: targetLine, state: h.markerState() };
      });
      assert.ok(result.state.blocks > 0, `Expected mapped blocks for footnote file in scope=${scope}`);
      assert.equal(result.state.marker?.precision, "line", `scope=${scope}`);
      assert.equal(Number(result.state.marker?.line), result.expectedLine, `scope=${scope}`);
      assert.equal(result.state.inView, true, `scope=${scope}`);
    }
  });

  await t.test("Project scope click cancels pending auto-open timer and places cursor on the clicked scene block", async (context) => {
    const page = await open(context, { scope: "project", initialCursorOffset: 75 });

    const clickResult = await page.evaluate(async () => {
      const h = window.harness;
      const doc = h.view.previewFrame.contentDocument;
      const s2Path = h.files.f2.path;
      const block = Array.from(doc.querySelectorAll("[data-source-block-path]"))
        .find((el) => el.getAttribute("data-source-block-path") === s2Path && (el.textContent || "").includes("Paragraphe 22."));
      const expectedLine = Number(block.getAttribute("data-source-start-line"));
      h.view.previewViewport.scrollTop = Math.max(0, block.getBoundingClientRect().top - 100);
      h.view.previewViewport.dispatchEvent(new Event("scroll"));
      await h.settle();
      const b = block.getBoundingClientRect();
      const f = h.view.previewFrame.getBoundingClientRect();
      return { expectedLine, s2Path, x: f.left + b.left + 100, y: f.top + b.top + 8 };
    });

    // Click right inside the 300ms auto-open window.
    await page.waitForTimeout(180);
    await page.mouse.click(clickResult.x, clickResult.y);
    // Wait past the 300ms auto-open deadline to confirm it was cancelled and never overwrites the cursor.
    await page.waitForTimeout(350);
    await page.evaluate(() => window.harness.settle());

    const final = await page.evaluate(() => window.harness.markerState());
    assert.equal(final.mdFile, clickResult.s2Path);
    assert.equal(final.cursor.line, clickResult.expectedLine);
    assert.equal(final.marker?.path, clickResult.s2Path);
    assert.equal(Number(final.marker?.line), clickResult.expectedLine);
  });
});
