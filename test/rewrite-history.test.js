import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { hashReviewText } from "../src/services/native-review-package.js";
import { RewriteHistory } from "../src/services/rewrite-history.js";
import { RewriteHistoryStore, rewriteHistoryPath } from "../src/services/rewrite-history-store.js";
import { ScriveningsSession } from "../src/views/scrivenings-view.js";
import { buildScriveningsDocument } from "../src/services/scrivenings-document.js";
import { snapshotFile, listSnapshotFiles } from "../src/services/project-files.js";

function fixture(paths = ["Projet/A.md", "Projet/Partie/A.md", "Projet/C.md"]) {
  const root = new TFolder("Projet");
  const part = new TFolder("Projet/Partie"); part.parent = root;
  const files = paths.map((path, i) => { const file = new TFile(path, "Un texte"); file.stat = { ctime: i + 1, mtime: 100, size: 8 }; file.parent = path.includes("Partie/") ? part : root; return file; });
  root.children = [part, ...files.filter((f) => f.parent === root)]; part.children = files.filter((f) => f.parent === part);
  const { vault, fileManager } = createFakeVault([root, part, ...files]);
  const binary = vault.readBinary;
  vault.readBinary = async (file) => new TextEncoder().encode(await binary(file)).buffer;
  const app = { vault }; let time = 1000; const errors = [];
  const options = { now: () => time, inactivityMs: () => 600000, onError: (error) => errors.push(error) };
  const history = new RewriteHistory(new RewriteHistoryStore(app, root), options);
  return { app, root, files, vault, fileManager, errors, history, options, setTime: (value) => { time = value; }, restart: () => new RewriteHistory(new RewriteHistoryStore(app, root), options) };
}
function entries(history) { return Promise.all(history.store.eventPaths().map((path) => history.store.loadEntry(path))); }
async function content(history, hash) { return (await history.store.state(hash)).text; }

test("history: opening and listing do not create folders or snapshots", async () => {
  const f = fixture(); await f.history.list(f.files[0]);
  assert.equal(f.vault.getAbstractFileByPath(rewriteHistoryPath(f.root)), null);
});

test("history: first edit retains exact pre-edit source before the source is saved", async () => {
  const f = fixture(); const file = f.files[0];
  const before = "---\ntitle: A\n---\nLe texte initial";
  f.history.observe(file, before, "Le texte réécrit", "markdown-editor");
  file.content = "Une autre sauvegarde";
  await f.history.drain();
  const pending = (await entries(f.history))[0];
  assert.equal(await content(f.history, pending.before), before);
  assert.equal(pending.status, "pending");
  assert.equal((await f.history.list(file)).length, 0);
  await f.history.close(); const [entry] = await f.history.list(file);
  assert.equal(await content(f.history, entry.after), "Le texte réécrit");
  assert.equal(entry.initialWords, 3); assert.equal(entry.finalWords, 3); assert.equal(entry.delta, 0);
});

test("history: nearby edits coalesce, preserve start time and use the final content", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "A", "A B", "markdown-editor");
  f.setTime(2000); f.history.observe(file, "A B", "A B C", "markdown-editor");
  await f.history.tick(); assert.equal((await entries(f.history)).length, 1);
  f.setTime(602001); await f.history.tick();
  const [entry] = await f.history.list();
  assert.equal(entry.startedAt, 1000); assert.equal(entry.endedAt, 2000);
  assert.equal(entry.delta, 2); assert.equal(await content(f.history, entry.after), "A B C");
});

test("history: multiple interventions on the same day, even without a timer tick", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "A", "B", "markdown-editor");
  f.setTime(601000); f.history.observe(file, "B", "C", "markdown-editor");
  await f.history.close(); const entries = await f.history.list(file);
  assert.equal(entries.length, 2); assert.notEqual(entries[0].id, entries[1].id);
  assert.equal(entries[0].before, entries[1].after, "identical states are shared");
  assert.equal(await content(f.history, entries[1].after), "B");
});

test("history: arbitrary chapter order and homonymous sheets remain independent", async () => {
  const f = fixture();
  f.history.observe(f.files[0], "A", "A un", "markdown-editor");
  f.setTime(2000); f.history.observe(f.files[2], "C", "C deux", "markdown-editor");
  f.setTime(3000); f.history.observe(f.files[1], "B", "B trois", "continu");
  f.setTime(4000); f.history.observe(f.files[0], "A un", "A quatre", "markdown-editor");
  await f.history.close(); const all = await f.history.list();
  assert.equal(all.length, 3); assert.equal(new Set(all.map((e) => e.sheetId)).size, 3);
  assert.equal((await f.history.list(f.files[0]))[0].endedAt, 4000);
});

test("history: deletions have signed negative deltas and net-zero rewrites are retained", async () => {
  const f = fixture();
  f.history.observe(f.files[0], "Un deux trois", "Un", "markdown-editor");
  f.history.observe(f.files[1], "Le chat", "Un chien", "continu");
  await f.history.close();
  assert.equal((await f.history.list(f.files[0]))[0].delta, -2);
  assert.equal((await f.history.list(f.files[1]))[0].delta, 0);
});

test("history: metadata-only edits and undo back to the initial body produce no entry", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "---\ntitle: A\n---\nTexte", "---\ntitle: B\n---\nTexte", "markdown-editor");
  await f.history.close(); assert.equal((await entries(f.history)).length, 0);
  f.history.observe(file, "Texte", "Réécrit", "markdown-editor");
  f.history.observe(file, "Réécrit", "---\ntitle: C\n---\nTexte", "markdown-editor");
  await f.history.close(); assert.equal((await f.history.list()).length, 0);
});

test("history: redo after a closed undo intervention creates a new entry", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "A", "B", "markdown-editor");
  f.history.observe(file, "B", "A", "markdown-editor");
  await f.history.close(); f.history.observe(file, "A", "B", "markdown-editor");
  await f.history.close(); assert.equal((await f.history.list(file)).length, 1);
});

test("history: rename and move preserve sheet identity and current path", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "A", "B", "markdown-editor"); await f.history.close();
  const id = (await f.history.list(file))[0].sheetId;
  const old = file.path; await f.fileManager.renameFile(file, "Projet/Partie/Renommé.md"); f.history.rename(old, file.path);
  f.history.observe(file, "B", "C", "markdown-editor"); await f.history.close();
  const entries = await f.history.list(file); assert.equal(entries.length, 2);
  assert.ok(entries.every((entry) => entry.sheetId === id));
  assert.equal(f.history.currentPath(entries[1]), file.path);
  assert.equal((await f.restart().list(file)).length, 2);
});

test("history: deleted and recreated paths get a new identity", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "A", "B", "markdown-editor"); await f.history.close();
  const id = (await f.history.list(file))[0].sheetId;
  f.history.remove(file.path); await f.history.drain();
  const replacement = new TFile(file.path, "C"); replacement.stat = { ...file.stat };
  f.history.observe(replacement, "C", "D", "markdown-editor"); await f.history.close();
  const [entry] = await f.history.list(replacement); assert.notEqual(entry.sheetId, id);
  assert.equal((await f.history.list(replacement)).length, 1); assert.equal((await f.history.list()).length, 2);
});

test("history: pending intervention recovers from a durable checkpoint after restart", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "Avant", "Après", "markdown-editor"); await f.history.drain();
  f.history.observe(file, "Après", "Après encore", "markdown-editor"); await f.history.tick();
  const restarted = f.restart(); const [entry] = await restarted.list(file);
  assert.ok(entry.recovered); assert.equal(await content(restarted, entry.after), "Après encore");
  assert.equal(entry.status, "complete"); assert.equal(entry.checkpoint, undefined);
  assert.equal((await f.restart().list(file)).length, 1);
});

test("history: persistence failure keeps the exact initial state for ordered retry", async () => {
  const f = fixture(); const create = f.vault.create; let fail = true;
  f.vault.create = async (...args) => { if (fail) throw new Error("disk full"); return create(...args); };
  f.history.observe(f.files[0], "Avant", "Après", "continu"); await f.history.drain();
  assert.equal(f.history.hasError, true); assert.equal(f.errors.length, 1);
  f.history.observe(f.files[0], "Après", "Après encore", "continu");
  fail = false; f.setTime(16000); await f.history.close();
  assert.equal(f.history.hasError, false); const [entry] = await f.history.list();
  assert.equal(await content(f.history, entry.before), "Avant");
  assert.equal(await content(f.history, entry.after), "Après encore");
  assert.equal((await entries(f.history)).length, 1);
});

test("history: concurrent JSON changes are preserved and a failed write is reported", async () => {
  const f = fixture(); f.history.observe(f.files[0], "A", "B", "markdown-editor"); await f.history.drain();
  const index = f.vault.getAbstractFileByPath(`${f.history.store.path}/index.json`);
  const changed = index.content + "\n"; index.content = changed;
  f.history.observe(f.files[1], "C", "D", "markdown-editor"); await f.history.close();
  assert.equal(index.content, changed); assert.ok(f.history.hasError); assert.equal(f.errors.length, 1);
});

test("history: malformed index and missing or modified states fail safely", async () => {
  const f = fixture(); f.history.observe(f.files[0], "A", "B", "continu"); await f.history.close();
  const [entry] = await f.history.list(); const stored = await f.history.store.state(entry.before);
  const state = f.vault.getAbstractFileByPath(stored.path);
  state.content = JSON.stringify({ text: "altered" }); await assert.rejects(() => f.history.store.state(entry.before), /changed/);
  await f.vault.delete(state); await assert.rejects(() => f.history.store.state(entry.before), /missing/);
  const index = f.vault.getAbstractFileByPath(`${f.history.store.path}/index.json`); index.content = "{";
  const restarted = f.restart(); assert.deepEqual(await restarted.list(), []); assert.ok(restarted.hasError);
  assert.equal(index.content, "{");
});

test("history: same timestamps do not collide and repeated notifications are deduplicated", async () => {
  const f = fixture(); const file = f.files[0];
  for (let i = 0; i < 3; i++) {
    f.history.observe(file, `A${i}`, `B${i}`, "markdown-editor");
    f.history.observe(file, `A${i}`, `B${i}`, "external-or-other");
    await f.history.close();
  }
  const entries = await f.history.list(); assert.equal(entries.length, 3); assert.equal(new Set(entries.map((e) => e.id)).size, 3);
});

test("history: divergent editors preserve separate real chains without fabricating a baseline", async () => {
  const f = fixture(); const file = f.files[0];
  f.history.observe(file, "A", "B", "markdown-editor");
  f.history.observe(file, "A", "C", "continu"); await f.history.close();
  const entries = await f.history.list(); assert.equal(entries.length, 2); assert.equal(entries[0].before, entries[1].before);
});

test("history: Continu captures only accepted changed segments before deferred saves", async () => {
  const f = fixture(); const captured = [];
  const session = new ScriveningsSession({ app: f.app, scheduleTimeout: () => 1, cancelTimeout() {},
    observeRewrite: (file, before, after) => { captured.push(file.path); f.history.observe(file, before, after, "continu"); } });
  const document = buildScriveningsDocument(f.files.map((file) => ({ file, content: file.content })));
  session.load(document); assert.equal(captured.length, 0);
  session.handleChanges([{ from: 0, to: 2, insert: "Autre" }, { from: document.segments[2].from, to: document.segments[2].from + 2, insert: "Dernier" }]);
  assert.deepEqual(captured, [f.files[0].path, f.files[2].path]);
  assert.equal(f.files[0].content, "Un texte");
  await f.history.drain(); await session.flush(); await f.history.close();
  assert.equal((await f.history.list()).length, 2); assert.equal((await f.history.list(f.files[1])).length, 0);
  assert.equal(f.files[0].content, "Autre texte"); session.destroy();
});

test("history: legacy manual snapshots coexist untouched and remain discoverable", async () => {
  const f = fixture(); const file = f.files[0];
  await snapshotFile(f.app, file, f.root);
  const before = listSnapshotFiles(f.app, file, f.root); assert.equal(before.length, 1);
  f.history.observe(file, "Un texte", "Autre texte", "continu"); await f.history.close();
  assert.deepEqual(listSnapshotFiles(f.app, file, f.root).map((s) => s.path), before.map((s) => s.path));
  assert.equal(await f.vault.read(before[0]), "Un texte");
});

test("history: configured inactivity and simultaneous flushes keep one durable entry", async () => {
  const f = fixture(); f.options.inactivityMs = () => 60000;
  f.history.observe(f.files[0], "Avant", "Après", "markdown-editor");
  f.setTime(60999); await f.history.tick(); assert.equal((await f.history.list()).length, 0);
  f.setTime(61000); await Promise.all([f.history.tick(), f.history.close(), f.history.drain()]);
  assert.equal((await f.history.list()).length, 1);
});

test("history: a failed final-state write leaves a restartable checkpoint", async () => {
  const f = fixture(); f.history.observe(f.files[0], "Avant", "Après", "continu"); await f.history.drain();
  const create = f.vault.create;
  f.vault.create = async (path, text) => { if (path.includes("/states/")) throw new Error("disk full"); return create(path, text); };
  await f.history.close(); assert.ok(f.history.hasError);
  const pending = await entries(f.history); assert.equal(pending[0].status, "pending");
  f.vault.create = create; const restarted = f.restart(); const [entry] = await restarted.list();
  assert.ok(entry.recovered); assert.equal(await content(restarted, entry.before), "Avant");
  assert.equal(await content(restarted, entry.after), "Après");
});

test("history: a failing observer never prevents Continu edits and manuscript persistence", async () => {
  const f = fixture(); const notices = [];
  const session = new ScriveningsSession({ app: f.app, scheduleTimeout: () => 1, cancelTimeout() {}, notify: (message) => notices.push(message),
    observeRewrite: () => { throw new Error("history observer unavailable"); } });
  f.files[0].content = "Avant";
  session.load(buildScriveningsDocument([{ file: f.files[0], content: "Avant" }]));
  assert.ok(session.handleChanges([{ from: 0, to: 5, insert: "Après" }]));
  await session.flush(); assert.equal(f.files[0].content, "Après"); assert.equal(notices.length, 1); session.destroy();
});

test("history: pending writes never recreate a removed adopted project", async () => {
  const f = fixture();
  await f.vault.delete(f.root);
  f.history.observe(f.files[0], "Avant", "Après", "markdown-editor"); await f.history.close();
  assert.equal(f.vault.getAbstractFileByPath(f.root.path), null);
  assert.ok(f.history.hasError);
  assert.equal(f.vault.getAbstractFileByPath(rewriteHistoryPath(f.root)), null);
});

test("history: a sheet named after the history namespace keeps its manual snapshots separate", async () => {
  const f = fixture(["Projet/RewriteHistory.md"]); const file = f.files[0];
  await snapshotFile(f.app, file, f.root);
  f.history.observe(file, "Un texte", "Autre texte", "markdown-editor"); await f.history.close();
  const manual = listSnapshotFiles(f.app, file, f.root);
  assert.equal(manual.length, 1); assert.ok(manual[0].path.includes("Snapshots/RewriteHistory/"));
  assert.ok(f.history.store.path.endsWith("_Feuillets/RewriteHistory"));
  assert.equal((await f.history.list(file)).length, 1);
  assert.equal(await f.vault.read(manual[0]), "Un texte");
});

test("history states hash the original text and use strict JSON precedence over legacy Markdown", async () => {
  const f = fixture();
  const original = "\uFEFF# Auteur\r\nCafe\u0301\r\n";
  const hash = (await hashReviewText(original)).slice(7);
  const legacyPath = `${f.history.store.path}/states/${hash}.md`;
  await f.vault.createFolder(f.history.store.path + "/states");
  const legacy = await f.vault.create(legacyPath, original);
  assert.deepEqual(await f.history.store.state(hash), { path: legacyPath, text: original });
  assert.equal(await f.history.store.retain(original), hash);
  const jsonPath = legacyPath.replace(/\.md$/, ".json");
  const json = f.vault.getAbstractFileByPath(jsonPath);
  assert.deepEqual(JSON.parse(json.content), { text: original });
  assert.deepEqual(await f.history.store.state(hash), { path: jsonPath, text: original });

  legacy.content = "wrong legacy";
  assert.equal(await content(f.history, hash), original);
  legacy.content = original;
  json.content = JSON.stringify({ text: "wrong JSON" });
  await assert.rejects(() => f.history.store.state(hash), { kind: "integrity", path: jsonPath });
  await assert.rejects(() => f.history.store.retain(original), { kind: "integrity", path: jsonPath });
  assert.equal(legacy.content, original);
  assert.equal(JSON.parse(json.content).text, "wrong JSON");
});

test("history recovery skips bad pending and malformed events, saves new captures and retries the repaired file", async () => {
  const f = fixture();
  const [, , fresh] = f.files;
  const before = "Avant [[Ancien/Cible]]";
  const edited = "Avant [[Nouveau/Cible]]";
  f.history.observe(f.files[0], before, edited, "external-or-other");
  f.history.observe(f.files[1], "Texte", "Texte intact", "continu");
  await f.history.drain();
  const pending = await entries(f.history);
  const badEntry = pending.find((entry) => entry.path === f.files[0].path);
  const healthyEntry = pending.find((entry) => entry.path === f.files[1].path);
  const badFile = f.vault.getAbstractFileByPath(f.history.store.eventPath(badEntry.id));
  const pendingBytes = badFile.content;
  const retained = await f.history.store.state(badEntry.before);
  await f.vault.delete(f.vault.getAbstractFileByPath(retained.path));
  const legacy = await f.vault.create(retained.path.replace(/\.json$/, ".md"), edited);
  const malformed = await f.vault.create(f.history.store.eventPath("malformed"), "{");
  const restarted = f.restart();

  assert.deepEqual((await restarted.list()).map(({ id }) => id), [healthyEntry.id]);
  assert.equal(badFile.content, pendingBytes);
  assert.equal(malformed.content, "{");
  assert.ok(f.errors.some((issue) => issue.eventId === "malformed" && issue.path === malformed.path));
  const diagnostic = f.errors.find((issue) => issue.eventId === badEntry.id);
  assert.deepEqual([diagnostic.projectPath, diagnostic.projectId, diagnostic.role, diagnostic.path, diagnostic.expectedHash, diagnostic.actualHash],
    [f.root.path, badEntry.projectId, "before", legacy.path, badEntry.before, (await hashReviewText(edited)).slice(7)]);
  const errorCount = f.errors.length;
  f.setTime(120000);
  await restarted.tick();
  assert.equal(f.errors.length, errorCount);
  restarted.observe(fresh, "Original", "Nouvelle capture", "markdown-editor");
  await f.vault.modify(fresh, "Nouvelle capture");
  await restarted.close();
  assert.equal((await restarted.list(fresh)).length, 1);
  assert.equal(badFile.content, pendingBytes);
  assert.equal(legacy.content, edited);
  assert.equal(fresh.content, "Nouvelle capture");

  legacy.content = before;
  restarted.retryPath(legacy.path);
  const [recovered] = await restarted.list(f.files[0]);
  assert.equal(recovered.id, badEntry.id);
  assert.equal(recovered.recovered, true);
  assert.equal(await content(restarted, recovered.after), edited);
});

test("a missing synced state retries with backoff and eventually waits for a vault change", async () => {
  const f = fixture();
  f.history.observe(f.files[0], "Avant", "Après", "continu");
  await f.history.drain();
  const [entry] = await entries(f.history);
  const state = await f.history.store.state(entry.before);
  await f.vault.delete(f.vault.getAbstractFileByPath(state.path));
  const restarted = f.restart();
  let attempts = 0;
  const readState = restarted.store.state.bind(restarted.store);
  restarted.store.state = async (hash) => { attempts++; return readState(hash); };
  await restarted.drain();
  await restarted.tick();
  assert.equal(attempts, 1);
  for (const time of [16000, 46000, 106000, 180000]) {
    f.setTime(time);
    await restarted.tick();
  }
  assert.equal(attempts, 4);
  assert.equal(f.errors.length, 1);
  await f.vault.create(state.path, JSON.stringify({ text: state.text }));
  restarted.retryPath(state.path);
  assert.equal((await restarted.list())[0].id, entry.id);
  assert.equal(restarted.hasError, false);
});

test("a corrupt canonical state blocks only its capture and never overwrites it", async () => {
  const f = fixture();
  await f.history.drain();
  const text = "Before";
  const hash = await f.history.store.retain(text);
  const state = f.vault.getAbstractFileByPath((await f.history.store.state(hash)).path);
  state.content = JSON.stringify({ text: "Externally changed" });
  f.history.observe(f.files[0], text, "After", "markdown-editor");
  f.history.observe(f.files[1], "Independent", "Independent edit", "markdown-editor");
  await f.history.close();
  assert.equal((await f.history.list(f.files[0])).length, 0);
  assert.equal((await f.history.list(f.files[1])).length, 1);
  assert.equal(f.errors[0].role, "before");
  assert.equal(JSON.parse(state.content).text, "Externally changed");
});

test("a missing shared index with synced states is not replaced by a new project identity", async () => {
  const f = fixture();
  f.history.observe(f.files[0], "Before", "After", "markdown-editor");
  await f.history.close();
  const index = f.vault.getAbstractFileByPath(f.history.store.indexPath);
  const indexText = index.content;
  for (const eventPath of f.history.store.eventPaths()) await f.vault.delete(f.vault.getAbstractFileByPath(eventPath));
  await f.vault.delete(index);
  const restarted = f.restart();
  restarted.observe(f.files[1], "Different", "New capture", "markdown-editor");
  await restarted.close();
  assert.equal(f.vault.getAbstractFileByPath(index.path), null);
  assert.equal(f.errors[0].kind, "missing");
  await f.vault.create(index.path, indexText);
  await restarted.retry();
  assert.equal((await restarted.list(f.files[1]))[0].projectId, JSON.parse(indexText).projectId);
});
