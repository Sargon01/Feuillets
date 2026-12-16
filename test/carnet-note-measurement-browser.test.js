import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";
import { build } from "esbuild";
import { chromium } from "playwright";

test("Carnet sizing releases a capped Canvas preview and stops resizing once its content fits", async (t) => {
  const bundle = await build({
    entryPoints: ["src/carnet/canvas/note-size.ts"], bundle: true, write: false,
    format: "iife", globalName: "NoteSizing",
    alias: { obsidian: resolve("test/obsidian-runtime-stub.mjs") },
  });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(`<div class="feuillets-carnet-canvas">
    <div class="canvas-node"><div class="canvas-node-container"><div class="canvas-node-content">
      <div class="markdown-embed-content"><div class="markdown-preview-view">
        <div class="markdown-preview-sizer"><div class="test-content"></div></div>
      </div></div>
    </div></div></div>
  </div>`);
  await page.addStyleTag({ content: `
    * { box-sizing: border-box; }
    .canvas-node { position: relative; width: 250px; height: 288px; transform-origin: top left; }
    .canvas-node-container { position: absolute; inset: 0; display: flex; flex-direction: column; border: 1px solid; padding: 3px 4px; }
    .canvas-node-content, .markdown-embed-content { height: 100%; }
    .markdown-embed-content { padding: 2px 3px; }
    .markdown-preview-view { display: flex; flex-direction: column; width: 100%; height: 100%; max-height: 286px; border: 1px solid; padding: 3.75px 6px; overflow: auto; }
    .markdown-preview-sizer { flex: 1 0 0px; min-height: 100px; }
    .test-content { width: 480px; height: 349.625px; max-width: 100%; }
  ` });
  await page.addStyleTag({ content: await readFile("styles.css", "utf8") });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });

  const result = await page.evaluate(() => {
    const nodeEl = document.querySelector(".canvas-node");
    const preview = nodeEl.querySelector(".markdown-preview-view");
    const content = preview.querySelector(".test-content");
    let data = { id: "text", type: "text", width: 250, height: 288, feuillets_note_width: "manual" };
    let saves = 0;
    let moves = 0;
    const node = {
      id: data.id, nodeEl, contentEl: nodeEl,
      getData: () => ({ ...data }),
      moveAndResize(size) {
        data = { ...data, ...size };
        nodeEl.style.width = `${data.width}px`;
        nodeEl.style.height = `${data.height}px`;
      },
      resize(size) { this.moveAndResize(size); },
    };
    const canvas = {
      nodes: new Map([[node.id, node]]),
      history: { current: 0, data: [] },
      getData: () => ({ nodes: [node.getData()], edges: [] }),
      requestSave() {},
      requestPushHistory: { run() {} },
      overrideHistory() { this.history.data[0] = this.getData(); saves++; },
    };
    canvas.history.data.push(canvas.getData());
    const binding = window.NoteSizing.attachNoteSizing(canvas, undefined, undefined, undefined, {
      geometryChanged() { moves++; }, moved() {}, beforeSave() {},
    });
    binding.refresh(new Set([node.id]));
    const run = () => {
      const heights = [];
      for (const zoom of [0.5, 1, 1.5, 1]) {
        nodeEl.style.transform = `scale(${zoom})`;
        binding.update(node);
        heights.push(data.height);
      }
      return { heights, saves, moves, width: data.width, history: canvas.history.data.length };
    };
    const capped = { client: preview.clientHeight, scroll: preview.scrollHeight };
    const grown = run();
    content.style.height = "77.125px";
    preview.firstElementChild.style.minHeight = "0";
    const shrunk = run();
    data = { ...data, width: 250, height: 60, feuillets_note_width: undefined };
    nodeEl.style.height = "60px";
    canvas.history.data[0] = canvas.getData();
    content.style.height = "349.625px";
    const auto = run();
    binding.cleanup();
    return { capped, grown, shrunk, auto };
  });
  assert.ok(result.capped.scroll > result.capped.client);
  assert.deepEqual(result.grown, { heights: [372, 372, 372, 372], saves: 1, moves: 1, width: 250, history: 1 });
  assert.deepEqual(result.shrunk, { heights: [99, 99, 99, 99], saves: 2, moves: 2, width: 250, history: 1 });
  assert.deepEqual(result.auto, { heights: [372, 372, 372, 372], saves: 3, moves: 3, width: 436, history: 1 });
});
