import { TFile, TFolder, normalizePath, type App } from "obsidian";
import { feuilletsAuxiliaryRootPath } from "./folder-structure.js";
import { ensureFolderPath } from "./native-review-session.js";
import { hashReviewText } from "./native-review-package.js";

export const AUTOMATIC_HISTORY_FOLDER = "RewriteHistory";
export function rewriteHistoryPath(root: TFolder): string {
  return normalizePath(`${feuilletsAuxiliaryRootPath(root)}/${AUTOMATIC_HISTORY_FOLDER}`);
}
/** Match only our reserved namespace, including linked Research exports. */
export function isRewriteHistoryPath(path: string): boolean {
  return /(?:^|\/)_Feuillets\/RewriteHistory(?:\/|$)/.test(path);
}
export type RewriteOrigin = "markdown-editor" | "continu" | "external-or-other";
export interface RewriteSheet { id: string; path: string; ctime: number; deleted: boolean }
export interface RewriteIndex { version: 1; projectId: string; sheets: RewriteSheet[] }
export interface RewriteEntry {
  version: 1;
  id: string;
  sheetId: string;
  projectId: string;
  path: string;
  startedAt: number;
  endedAt: number;
  initialWords: number;
  finalWords: number;
  delta: number;
  before: string;
  after?: string;
  origins: RewriteOrigin[];
  status: "pending" | "complete" | "unchanged";
  /** Coalesced recovery checkpoint; removed once the final Markdown exists. */
  checkpoint?: string;
  recovered?: boolean;
}
const idPattern = /^[a-zA-Z0-9-]+$/;
const hashPattern = /^[a-f0-9]{64}$/;
function record(value: unknown): value is Record<string, unknown> { return typeof value === "object" && value !== null && !Array.isArray(value); }
function validIndex(value: unknown): value is RewriteIndex {
  return record(value) && value.version === 1 && typeof value.projectId === "string" && idPattern.test(value.projectId)
    && Array.isArray(value.sheets) && value.sheets.every((sheet: unknown) => record(sheet)
      && typeof sheet.id === "string" && idPattern.test(sheet.id) && typeof sheet.path === "string"
      && typeof sheet.ctime === "number" && typeof sheet.deleted === "boolean");
}
function validEntry(value: unknown): value is RewriteEntry {
  return record(value) && value.version === 1
    && [value.id, value.sheetId, value.projectId].every((id) => typeof id === "string" && idPattern.test(id))
    && typeof value.path === "string" && typeof value.before === "string" && hashPattern.test(value.before)
    && (value.after === undefined || (typeof value.after === "string" && hashPattern.test(value.after)))
    && [value.startedAt, value.endedAt, value.initialWords, value.finalWords, value.delta].every((n) => typeof n === "number" && Number.isFinite(n))
    && Array.isArray(value.origins) && value.origins.every((origin: unknown) => origin === "markdown-editor" || origin === "continu" || origin === "external-or-other")
    && ["pending", "complete", "unchanged"].includes(String(value.status))
    && (value.checkpoint === undefined || typeof value.checkpoint === "string");
}

export interface RewriteState { path: string; text: string }
export type RewriteHistoryErrorKind = "invalid" | "integrity" | "missing" | "conflict" | "io";
export class RewriteHistoryError extends Error {
  constructor(
    readonly kind: RewriteHistoryErrorKind, readonly path: string, message: string,
    readonly expectedHash?: string, readonly actualHash?: string, readonly underlying?: unknown,
  ) {
    super(message);
    this.name = "RewriteHistoryError";
  }
  get retryable(): boolean {
    if (this.kind === "missing") return true;
    if (this.kind !== "io") return false;
    const code = record(this.underlying) ? this.underlying.code : undefined;
    return code === undefined || (typeof code === "string" && ["EAGAIN", "EBUSY", "EINTR", "EIO", "ENOENT", "EEXIST", "ENOSPC", "ETIMEDOUT"].includes(code));
  }
}

/** Serialized by RewriteHistory. Vault.process rejects stale local writes. */
export class RewriteHistoryStore {
  private readonly known = new Map<string, string>();
  private readonly anchor: TFolder | null;
  constructor(readonly app: App, readonly root: TFolder) {
    const auxiliary = feuilletsAuxiliaryRootPath(root);
    const anchor = app.vault.getAbstractFileByPath(auxiliary.slice(0, auxiliary.lastIndexOf("/")));
    this.anchor = anchor instanceof TFolder ? anchor : null;
  }
  get path(): string { return rewriteHistoryPath(this.root); }
  get indexPath(): string { return `${this.path}/index.json`; }
  eventPath(id: string): string { return `${this.path}/events/${id}.json`; }
  private assertAnchor(path: string): void {
    if (!this.anchor || this.app.vault.getAbstractFileByPath(this.anchor.path) !== this.anchor) {
      throw new RewriteHistoryError("conflict", path, "History project was removed or replaced");
    }
  }
  private async read(file: TFile): Promise<string> {
    try { return await this.app.vault.read(file); }
    catch (error) { throw new RewriteHistoryError("io", file.path, "History file could not be read", undefined, undefined, error); }
  }
  private parse(text: string, path: string, expectedHash?: string): unknown {
    try { return JSON.parse(text); }
    catch { throw new RewriteHistoryError("invalid", path, "Invalid history JSON", expectedHash); }
  }
  private async readJson(path: string): Promise<unknown> {
    const file = this.app.vault.getAbstractFileByPath(path);
    if (!file) return undefined;
    if (!(file instanceof TFile)) throw new RewriteHistoryError("invalid", path, "History path is not a file");
    const text = await this.read(file);
    const parsed = this.parse(text, path);
    this.known.set(path, text);
    return parsed;
  }
  private async writeJson(path: string, value: unknown): Promise<void> {
    this.assertAnchor(path);
    const text = JSON.stringify(value, null, 2);
    const file = this.app.vault.getAbstractFileByPath(path);
    try {
      if (file instanceof TFile) {
        const expected = this.known.get(path);
        if (expected === undefined) throw new RewriteHistoryError("conflict", path, "Unobserved history file");
        await this.app.vault.process(file, (current) => {
          if (current !== expected) throw new RewriteHistoryError("conflict", path, "Concurrent history modification");
          return text;
        });
      } else {
        if (file || this.known.has(path)) throw new RewriteHistoryError("conflict", path, "History file disappeared or was replaced");
        await ensureFolderPath(this.app, path.slice(0, path.lastIndexOf("/")));
        this.assertAnchor(path);
        await this.app.vault.create(path, text);
      }
    } catch (error) {
      if (error instanceof RewriteHistoryError) throw error;
      throw new RewriteHistoryError("io", path, "History file could not be written", undefined, undefined, error);
    }
    this.known.set(path, text);
  }
  remapKnownPaths(oldPath: string, newPath: string): void {
    for (const [path, text] of [...this.known]) {
      if (path !== oldPath && !path.startsWith(`${oldPath}/`)) continue;
      this.known.delete(path);
      this.known.set(newPath + path.slice(oldPath.length), text);
    }
  }
  async loadIndex(): Promise<RewriteIndex> {
    const value = await this.readJson(this.indexPath);
    if (value === undefined) {
      const states = this.app.vault.getAbstractFileByPath(`${this.path}/states`);
      if (this.eventPaths().length || (states instanceof TFolder && states.children.length)) {
        throw new RewriteHistoryError("missing", this.indexPath, "History index missing for existing history files");
      }
      return { version: 1, projectId: crypto.randomUUID(), sheets: [] };
    }
    if (!validIndex(value)) throw new RewriteHistoryError("invalid", this.indexPath, "Invalid history index");
    if (new Set(value.sheets.map((sheet) => sheet.id)).size !== value.sheets.length) {
      throw new RewriteHistoryError("invalid", this.indexPath, "Duplicate history identity");
    }
    return value;
  }
  async saveIndex(index: RewriteIndex): Promise<void> { await this.writeJson(this.indexPath, index); }
  eventPaths(): string[] {
    const path = `${this.path}/events`;
    const folder = this.app.vault.getAbstractFileByPath(path);
    if (!folder) return [];
    if (!(folder instanceof TFolder)) throw new RewriteHistoryError("invalid", path, "Invalid history events folder");
    return folder.children.filter((file): file is TFile => file instanceof TFile && file.extension === "json").map((file) => file.path);
  }
  async loadEntry(path: string): Promise<RewriteEntry> {
    const value = await this.readJson(path);
    if (value === undefined) throw new RewriteHistoryError("missing", path, "History entry missing");
    if (!validEntry(value) || path !== this.eventPath(value.id) || (value.status === "complete" && !value.after)) {
      throw new RewriteHistoryError("invalid", path, "Invalid history entry");
    }
    return value;
  }
  async saveEntry(entry: RewriteEntry): Promise<void> {
    if (!validEntry(entry)) throw new RewriteHistoryError("invalid", this.path, "Invalid history entry");
    await this.writeJson(this.eventPath(entry.id), entry);
  }
  private statePath(hash: string, extension: "json" | "md" = "json"): string {
    if (!hashPattern.test(hash)) throw new RewriteHistoryError("invalid", `${this.path}/states`, "Invalid history state reference");
    return `${this.path}/states/${hash}.${extension}`;
  }
  private async verifiedState(hash: string, file: TFile, json: boolean): Promise<RewriteState> {
    let bytes: ArrayBuffer;
    try { bytes = await this.app.vault.readBinary(file); }
    catch (error) { throw new RewriteHistoryError("io", file.path, "History file could not be read", hash, undefined, error); }
    let text: string;
    try { text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); }
    catch { throw new RewriteHistoryError("invalid", file.path, "Invalid UTF-8 history state", hash); }
    if (json) {
      const value = this.parse(text, file.path, hash);
      if (!record(value) || typeof value.text !== "string") {
        throw new RewriteHistoryError("invalid", file.path, "Invalid history state envelope", hash);
      }
      text = value.text;
    }
    const actual = (await hashReviewText(text)).slice(7);
    if (actual !== hash) throw new RewriteHistoryError("integrity", file.path, "History state changed", hash, actual);
    return { path: file.path, text };
  }
  async state(hash: string): Promise<RewriteState> {
    const path = this.statePath(hash);
    const json = this.app.vault.getAbstractFileByPath(path);
    if (json instanceof TFile) return this.verifiedState(hash, json, true);
    if (json) throw new RewriteHistoryError("invalid", path, "History state path is not a file", hash);
    const legacyPath = this.statePath(hash, "md");
    const legacy = this.app.vault.getAbstractFileByPath(legacyPath);
    if (legacy instanceof TFile) return this.verifiedState(hash, legacy, false);
    if (legacy) throw new RewriteHistoryError("invalid", legacyPath, "History state path is not a file", hash);
    throw new RewriteHistoryError("missing", path, "History state missing (JSON and Markdown)", hash);
  }
  async retain(text: string): Promise<string> {
    const hash = (await hashReviewText(text)).slice(7);
    const path = this.statePath(hash);
    this.assertAnchor(path);
    try {
      if (!this.app.vault.getAbstractFileByPath(path)) {
        await ensureFolderPath(this.app, `${this.path}/states`);
        this.assertAnchor(path);
        if (!this.app.vault.getAbstractFileByPath(path)) {
          try { await this.app.vault.create(path, JSON.stringify({ text })); }
          catch (error) {
            // A concurrent creator can win, but its state still needs verification.
            if (!this.app.vault.getAbstractFileByPath(path)) throw error;
          }
        }
      }
      const file = this.app.vault.getAbstractFileByPath(path);
      if (!(file instanceof TFile)) throw new RewriteHistoryError("conflict", path, "History state path was replaced", hash);
      const state = await this.verifiedState(hash, file, true);
      if (state.text !== text) throw new RewriteHistoryError("conflict", path, "History state conflicts with captured text", hash, hash);
    } catch (error) {
      if (error instanceof RewriteHistoryError) throw error;
      throw new RewriteHistoryError("io", path, "History state could not be written", hash, undefined, error);
    }
    return hash;
  }
}
