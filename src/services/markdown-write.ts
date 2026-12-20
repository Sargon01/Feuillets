import { MarkdownView, type App, type TFile } from "obsidian";
import { diffChars } from "diff";
import { applyTextEditorChanges, type TextChange } from "./text-editor-changes.js";

type MarkdownWriteReason = "identity" | "editors" | "source" | "changed" | "unconfirmed";

export class MarkdownWriteError extends Error {
  constructor(readonly reason: MarkdownWriteReason, readonly path: string, readonly draft?: string, readonly cause?: unknown) {
    super(`Markdown write ${reason}: ${path}`);
  }
}

const queuesByApp = new WeakMap<App, Map<TFile, Promise<void>>>();

function checkFile(app: App, file: TFile, path: string): void {
  if (file.path !== path || app.vault?.getAbstractFileByPath && app.vault.getAbstractFileByPath(path) !== file) {
    throw new MarkdownWriteError("identity", path);
  }
}

export function markdownSourceView(app: App, file: TFile): MarkdownView | undefined {
  const sources = new Set<MarkdownView>();
  for (const { view } of app.workspace?.getLeavesOfType?.("markdown") ?? []) {
    if (view instanceof MarkdownView && view.file?.path === file.path && view.getMode() === "source") sources.add(view);
  }
  if (sources.size > 1) throw new MarkdownWriteError("editors", file.path);
  for (const view of sources) {
    if (view.file !== file || !view.editor) throw new MarkdownWriteError("source", file.path);
    return view;
  }
}

export async function readMarkdownSource(app: App, file: TFile): Promise<string> {
  const path = file.path;
  checkFile(app, file, path);
  const view = markdownSourceView(app, file);
  if (view) return view.editor.getValue();
  const disk = await app.vault.read(file);
  checkFile(app, file, path);
  return markdownSourceView(app, file)?.editor.getValue() ?? disk;
}

type CheckClosed = () => void;

interface MarkdownWriteOptions {
  editClosed?: (checkClosed: CheckClosed) => Promise<void>;
  editorRange?: (before: string, after: string) => TextChange;
}

function editedRanges(before: string, after: string) {
  let from = 0;
  let to = before.length;
  let end = after.length;
  while (from < to && from < end && before[from] === after[from]) from++;
  while (from < to && from < end && before[to - 1] === after[end - 1]) {
    to--;
    end--;
  }

  const ranges: TextChange[] = [];
  let offset = from;
  // Diff only the changed span. Keep disjoint edits separate for selection mapping.
  const parts = diffChars(before.slice(from, to), after.slice(from, end), { maxEditLength: 2048 });
  if (!parts) return [{ from, to, text: after.slice(from, end) }];
  for (const part of parts) {
    const length = part.value.length;
    const previous = ranges[ranges.length - 1];
    if (part.removed) {
      if (previous?.to === offset) previous.to += length;
      else ranges.push({ from: offset, to: offset + length, text: "" });
      offset += length;
    } else if (part.added) {
      if (previous?.to === offset) previous.text += part.value;
      else ranges.push({ from: offset, to: offset, text: part.value });
    } else offset += length;
  }
  return ranges;
}

async function saveMarkdownSource(app: App, file: TFile, view: MarkdownView, next: string, checkSource: () => void): Promise<void> {
  let modified = false;
  let wake: (() => void) | undefined;
  const ref = app.vault.on?.("modify", (changed) => {
    if (changed !== file) return;
    modified = true;
    wake?.();
  });
  let cancelDeadline: (() => void) | undefined;
  let expired = false;
  try {
    await view.save();
    for (;;) {
      modified = false;
      const disk = await app.vault.read(file);
      checkSource();
      if (disk.replace(/\r\n/g, "\n") === next) return;
      if (!ref || expired) throw new MarkdownWriteError("unconfirmed", file.path, next);
      // A reentrant save() can return before the queued save actually writes.
      // The deadline only bounds a missing notification or failed native save.
      if (!cancelDeadline) {
        const timerWindow = view.containerEl?.ownerDocument.defaultView ?? activeWindow;
        const deadline = timerWindow.setTimeout(() => { expired = true; wake?.(); }, 3000);
        cancelDeadline = () => timerWindow.clearTimeout(deadline);
      }
      if (!modified) await new Promise<void>((resolve) => { wake = resolve; });
    }
  } finally {
    cancelDeadline?.();
    if (ref) app.vault.offref(ref);
  }
}

/** Coordinate Feuillets writers. The Obsidian source editor owns its own saves. */
export function writeMarkdown(
  app: App, file: TFile, edit: (current: string) => string,
  { editClosed, editorRange }: MarkdownWriteOptions = {},
): Promise<void> {
  const path = file.path;
  let queues = queuesByApp.get(app);
  if (!queues) queuesByApp.set(app, queues = new Map<TFile, Promise<void>>());
  const fileQueues = queues;
  const previous = fileQueues.get(file) ?? Promise.resolve();
  const task = previous.then(async () => {
    checkFile(app, file, path);
    const view = markdownSourceView(app, file);
    const checkSource = (): void => {
      checkFile(app, file, path);
      if (markdownSourceView(app, file) !== view) throw new MarkdownWriteError("source", path);
    };
    if (!view) {
      try {
        if (editClosed) await editClosed(checkSource);
        else await app.vault.process(file, (current) => {
          checkSource();
          return edit(current);
        });
      } catch (error) {
        checkFile(app, file, path);
        throw error;
      }
      checkSource();
      return;
    }

    const editor = view.editor;
    const before = editor.getValue();
    const next = edit(before);
    if (next === before) {
      const disk = await app.vault.read(file);
      checkSource();
      if (editor.getValue() !== before) throw new MarkdownWriteError("changed", path);
      if (disk.replace(/\r\n/g, "\n") === before) return;
    }
    if (next !== before) {
      const differences = editedRanges(before, next);
      const range = editorRange?.(before, next);
      applyTextEditorChanges(editor, before, range ? [range] : differences, "feuillets-markdown-write",
        differences, range?.to === 0);
    }
    try {
      await saveMarkdownSource(app, file, view, next, checkSource);
    } catch (error) {
      if (error instanceof MarkdownWriteError && error.reason === "unconfirmed") throw error;
      throw new MarkdownWriteError("unconfirmed", path, next, error);
    }
  });
  const tracked = task.catch(() => undefined).finally(() => {
    if (fileQueues.get(file) === tracked) fileQueues.delete(file);
  });
  fileQueues.set(file, tracked);
  return task;
}

export function isUnconfirmedMarkdownWrite(error: unknown): boolean {
  return error instanceof MarkdownWriteError && error.reason === "unconfirmed";
}
