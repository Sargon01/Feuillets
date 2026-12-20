import test from "node:test";
import assert from "node:assert/strict";
import { MarkdownView, TFile } from "obsidian";
import { readMarkdownSource, writeMarkdown } from "../src/services/markdown-write.js";
import {
  editFrontmatter, FrontmatterConflictError, rawFrontmatterOf, replaceFrontmatterValue, writePhysicalFrontmatterField,
} from "../src/services/frontmatter.js";

const original = "---\nState: draft\nOther: native\n---\nBody.";
const update = (current) => current.replace("State: draft", "State: ready");

function deferred() {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
}

function fixture(buffer = original, disk = original) {
  const file = new TFile("Scene.md", disk);
  const changes = [];
  const views = [];
  const cached = { frontmatter: { State: "draft", Other: "native" } };
  let saved = 0;
  let processed = 0;
  let existed = true;
  let selection = [{ anchor: { line: 4, ch: 3 }, head: { line: 4, ch: 1 } }];
  let onSave = async () => { file.content = buffer; };
  let onProcess = async (edit) => { file.content = edit(file.content); };
  const editor = {
    getValue: () => buffer,
    listSelections: () => selection,
    offsetToPos(offset) {
      const prefix = buffer.slice(0, offset).split("\n");
      return { line: prefix.length - 1, ch: prefix[prefix.length - 1].length };
    },
    posToOffset({ line, ch }) {
      return buffer.split("\n").slice(0, line).reduce((offset, text) => offset + text.length + 1, ch);
    },
    transaction(spec) {
      changes.push(spec);
      const edits = spec.changes.map(({ from, to, text }) => ({
        from: editor.posToOffset(from), to: editor.posToOffset(to), text,
      }));
      for (const { from, to, text } of edits.reverse()) buffer = buffer.slice(0, from) + text + buffer.slice(to);
      selection = spec.selections.map(({ from, to }) => ({ anchor: from, head: to }));
    },
  };
  const view = Object.assign(new MarkdownView(), {
    file, editor, data: disk, getMode: () => "source",
    containerEl: { ownerDocument: { defaultView: globalThis } },
    save: async () => { saved++; await onSave(); },
  });
  const app = {
    workspace: { getLeavesOfType: () => views.map((view) => ({ view })) },
    metadataCache: { getFileCache: () => cached },
    fileManager: { processFrontMatter: () => { throw new Error("Unexpected disk frontmatter write"); } },
    vault: {
      getAbstractFileByPath: (path) => existed && path === file.path ? file : null,
      read: async () => file.content,
      process: async (_file, edit) => { processed++; await onProcess(edit); return file.content; },
    },
  };
  return {
    app, file, view, editor, views, changes,
    get saved() { return saved; },
    get processed() { return processed; },
    interceptSave(fn) { onSave = fn; },
    interceptProcess(fn) { onProcess = fn; },
    removeFile() { existed = false; },
  };
}

test("open property edits keep the native body, foreign YAML and selection direction", async () => {
  const f = fixture(original + " Native draft.");
  f.views.push(f.view);

  await writePhysicalFrontmatterField(f.app, f.file, "State", (current) =>
    replaceFrontmatterValue(current, "draft", "ready"));

  assert.equal(f.file.content, update(original) + " Native draft.");
  assert.equal(f.processed, 0);
  assert.equal(f.saved, 1);
  assert.equal(f.changes.length, 1);
  assert.deepEqual(f.editor.listSelections(), [{ anchor: { line: 4, ch: 3 }, head: { line: 4, ch: 1 } }]);
});

test("successive open edits read the buffer and report stale edits to the same property", async () => {
  const f = fixture();
  f.views.push(f.view);
  const one = writePhysicalFrontmatterField(f.app, f.file, "State", () => "ready");
  const conflict = writePhysicalFrontmatterField(f.app, f.file, "State", (current) =>
    replaceFrontmatterValue(current, "draft", "other"));
  const rejected = assert.rejects(conflict, FrontmatterConflictError);
  const two = writePhysicalFrontmatterField(f.app, f.file, "Other", () => "also changed");

  await Promise.all([one, rejected, two]);
  assert.equal(f.file.content, update(original).replace("Other: native", "Other: also changed"));
  assert.equal(f.changes.length, 2);
});

test("a save returning with an older disk snapshot must report unconfirmed persistence", async () => {
  const f = fixture(original + " Native draft.");
  const olderSnapshot = f.editor.getValue();
  f.views.push(f.view);
  f.interceptSave(async () => { f.file.content = olderSnapshot; });

  await assert.rejects(writePhysicalFrontmatterField(f.app, f.file, "State", () => "ready"),
    { reason: "unconfirmed", draft: update(olderSnapshot) });
  assert.equal(rawFrontmatterOf(f.app, f.file).State, "draft");
  assert.equal(f.editor.getValue(), update(olderSnapshot));
  assert.equal(f.file.content, olderSnapshot);
});

test("a reentrant native save waits for disk confirmation and then publishes the YAML patch", async () => {
  const f = fixture(original + " Native draft.");
  const olderSnapshot = f.editor.getValue();
  const checkedDisk = deferred();
  const listeners = new Set();
  f.views.push(f.view);
  f.app.vault.on = (_event, listener) => { listeners.add(listener); return listener; };
  f.app.vault.offref = (ref) => { listeners.delete(ref); };
  f.app.vault.read = async () => { checkedDisk.resolve(); return f.file.content; };
  f.interceptSave(async () => {
    assert.equal(listeners.size, 1);
    f.file.content = olderSnapshot;
    for (const listener of listeners) listener(f.file);
    // TextFileView's second save returns while its queued save is pending.
  });

  const accepted = writePhysicalFrontmatterField(f.app, f.file, "State", () => "ready");
  await checkedDisk.promise;
  assert.equal(rawFrontmatterOf(f.app, f.file).State, "draft");
  for (const listener of listeners) listener(new TFile("Other.md"));
  f.file.content = f.editor.getValue();
  for (const listener of listeners) listener(f.file);
  await accepted;

  assert.equal(rawFrontmatterOf(f.app, f.file).State, "ready");
  assert.equal(f.file.content, update(olderSnapshot));
  assert.equal(f.saved, 1);
  assert.equal(listeners.size, 0);
});

test("a missing native save event releases the queue without publishing the pending patch", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const f = fixture();
  const checkedDisk = deferred();
  const originalRead = f.app.vault.read;
  const listeners = new Set();
  f.views.push(f.view);
  f.app.vault.on = (_event, listener) => { listeners.add(listener); return listener; };
  f.app.vault.offref = (ref) => { listeners.delete(ref); };
  f.app.vault.read = () => {
    const reading = originalRead();
    // Let the coordinator schedule its confirmation deadline after the read.
    void reading.then(() => queueMicrotask(checkedDisk.resolve));
    return reading;
  };
  f.interceptSave(async () => {});

  const rejected = assert.rejects(writePhysicalFrontmatterField(f.app, f.file, "State", () => "ready"),
    { reason: "unconfirmed", draft: update(original) });
  await checkedDisk.promise;
  context.mock.timers.runAll();
  await rejected;
  assert.equal(rawFrontmatterOf(f.app, f.file).State, "draft");
  assert.equal(listeners.size, 0);

  f.interceptSave(async () => { f.file.content = f.editor.getValue(); });
  await writeMarkdown(f.app, f.file, (current) => current + " Retry.");
  assert.equal(f.file.content, update(original) + " Retry.");
});

test("closed YAML no-ops skip native serialization", async () => {
  const f = fixture();
  f.app.fileManager.processFrontMatter = async (_file, edit) => {
    edit({ State: "draft", Other: "native" });
    f.file.content = "Reformatted";
  };
  await editFrontmatter(f.app, f.file, (data) => { data.State = "draft"; });
  assert.equal(f.file.content, original);
});

test("reading Markdown uses a unique source buffer and rejects ambiguous buffers", async () => {
  const f = fixture(original + " Native draft.");
  const preview = Object.assign(new MarkdownView(), { file: f.file, getMode: () => "preview" });
  f.views.push(preview);
  assert.equal(await readMarkdownSource(f.app, f.file), original);
  f.views.push(f.view);
  assert.equal(await readMarkdownSource(f.app, f.file), original + " Native draft.");
  f.views.push(Object.assign(new MarkdownView(), f.view));
  await assert.rejects(readMarkdownSource(f.app, f.file), { reason: "editors" });
});

test("multiple native source editors refuse an edit before either buffer or disk changes", async () => {
  const f = fixture(original + " Native draft.");
  f.views.push(f.view, Object.assign(new MarkdownView(), f.view));

  await assert.rejects(writeMarkdown(f.app, f.file, update), { reason: "editors" });
  assert.equal(f.changes.length, 0);
  assert.equal(f.processed, 0);
  assert.equal(f.file.content, original);
});

test("opening a native editor while a closed edit waits for the atomic callback refuses the disk mutation", async () => {
  const f = fixture();
  const started = deferred();
  const proceed = deferred();
  f.interceptProcess(async (edit) => {
    started.resolve();
    await proceed.promise;
    f.file.content = edit(f.file.content);
  });

  const writing = writeMarkdown(f.app, f.file, update);
  const rejected = assert.rejects(writing, { reason: "source" });
  await started.promise;
  f.views.push(f.view);
  proceed.resolve();
  await rejected;

  assert.equal(f.file.content, original);
  assert.equal(f.changes.length, 0);
});

test("rename and deletion during a queued disk operation cannot write through a stale file handle", async () => {
  for (const invalidate of [(f) => { f.file.path = "Renamed.md"; }, (f) => f.removeFile()]) {
    const f = fixture();
    f.interceptProcess(async (edit) => {
      invalidate(f);
      f.file.content = edit(f.file.content);
    });
    await assert.rejects(writeMarkdown(f.app, f.file, update), { reason: "identity" });
    assert.equal(f.file.content, original);
  }
});
