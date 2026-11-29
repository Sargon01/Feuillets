import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

test("the Continu banner reserves height while keeping the writing width and wrapping", async () => {
  const css = await readFile("styles.css", "utf8");
  const bundle = await build({
    stdin: {
      contents: 'export { EditorView } from "@codemirror/view";',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    globalName: "CodeMirror",
    write: false,
  });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.setContent(`
      <div class="workspace-leaf-content" data-type="feuillets-scrivenings">
        <div class="view-content feuillets-scrivenings-container"></div>
      </div>
      <style>
        .workspace-leaf-content { width: 100%; height: 400px; }
        .workspace-leaf-content * { box-sizing: border-box; }
        /* Obsidian makes .cm-content grow inside the scroller from a zero width. */
        .markdown-source-view.mod-cm6 { display: flex; flex-direction: column; }
        .markdown-source-view.mod-cm6 .cm-scroller { padding-inline: 32px; }
        .markdown-source-view.mod-cm6 .cm-content { flex-basis: unset !important; width: 0; }
      </style>
    `);
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: bundle.outputFiles[0].text });

    for (const [paneWidth, writingWidth] of [[960, 0], [960, 620], [420, 620]]) {
      await page.setViewportSize({ width: paneWidth, height: 480 });
      const { before, after } = await page.evaluate(({ writingWidth }) => {
        document.body.classList.toggle("feuillets-text-width", Boolean(writingWidth));
        document.body.style.setProperty("--feuillets-text-width", writingWidth + "px");
        const container = document.querySelector(".feuillets-scrivenings-container");
        const text = "The same paragraph has the same line breaks at the same writing width. ".repeat(7);
        function measure(hasBanner) {
          container.classList.toggle("feuillets-continu-has-bar", hasBanner);
          if (hasBanner) {
            const banner = document.createElement("div");
            banner.className = "feuillets-continu-bar";
            banner.textContent = "Chronological order";
            container.append(banner);
          }
          const host = document.createElement("div");
          host.className = "markdown-source-view mod-cm6 feuillets-scrivenings-view";
          container.append(host);
          const editor = new window.CodeMirror.EditorView({
            parent: host,
            doc: text,
            extensions: [window.CodeMirror.EditorView.lineWrapping],
          });
          const line = host.querySelector(".cm-line");
          const range = document.createRange();
          range.selectNodeContents(line);
          const result = {
            host: host.getBoundingClientRect().toJSON(),
            line: line.getBoundingClientRect().toJSON(),
            wraps: new Set(Array.from(range.getClientRects(), rect => rect.top)).size,
            bannerHeight: container.querySelector(".feuillets-continu-bar")?.offsetHeight ?? 0,
          };
          editor.destroy();
          container.replaceChildren();
          return result;
        }
        return { before: measure(false), after: measure(true) };
      }, { writingWidth });

      assert.ok(before.host.width > 300);
      assert.equal(after.host.width, before.host.width, "same host width");
      assert.equal(after.host.x, before.host.x, "same horizontal centering");
      assert.equal(after.line.width, before.line.width, "same writing width");
      assert.equal(after.wraps, before.wraps, "same rendered line count");
      assert.ok(after.bannerHeight > 0);
      assert.equal(after.host.top - before.host.top, after.bannerHeight);
      assert.equal(before.host.height - after.host.height, after.bannerHeight);
    }
  } finally {
    await browser.close();
  }
});
