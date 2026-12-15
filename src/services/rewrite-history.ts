import { TFile, type TFolder } from "obsidian";
import { stripFrontmatter } from "./frontmatter.js";
import { countWords } from "../utils/core.js";
import { RewriteHistoryError, RewriteHistoryStore, type RewriteEntry, type RewriteIndex, type RewriteOrigin, type RewriteSheet, type RewriteState } from "./rewrite-history-store.js";

interface Intervention {
  entry: RewriteEntry;
  beforeText: string;
  afterText: string;
  revision: number;
  scheduled: number;
}
interface HistoryJob {
  key: string;
  run: (job: HistoryJob) => Promise<void>;
  checkpoint?: boolean;
  role?: "before" | "after";
  entry?: RewriteEntry;
}
interface FailedWork {
  path: string;
  signature: string;
  attempts: number;
  next: number;
}
export interface RewriteHistoryDiagnostic {
  projectPath: string;
  projectId?: string;
  eventId?: string;
  sheetPath?: string;
  role?: "before" | "after";
  path: string;
  kind: string;
  message: string;
  expectedHash?: string;
  actualHash?: string;
  ioCode?: string;
}
export interface RewriteHistoryOptions {
  now?: () => number;
  inactivityMs: () => number;
  onError: (diagnostic: RewriteHistoryDiagnostic) => void;
  onChange?: () => void;
}

const RETRY_DELAYS = [15000, 30000, 60000];
const INDEX_JOB = "index";
function containsPath(parent: string, child: string): boolean {
  return child === parent || child.startsWith(`${parent}/`);
}

/** Observations are synchronous. History I/O runs independently of manuscript saves. */
export class RewriteHistory {
  private index?: RewriteIndex;
  private loaded = false;
  private readonly active = new Map<string, Intervention>();
  private readonly entries = new Map<string, RewriteEntry>();
  private readonly identities = new WeakMap<TFile, string>();
  private readonly jobs: HistoryJob[] = [];
  private draining?: Promise<void>;
  private running?: HistoryJob;
  private readonly failures = new Map<string, FailedWork>();
  private readonly now: () => number;
  constructor(readonly store: RewriteHistoryStore, private readonly options: RewriteHistoryOptions) { this.now = options.now ?? Date.now; }
  get root(): TFolder { return this.store.root; }
  get hasError(): boolean { return this.failures.size > 0; }

  private report(key: string, error: unknown, entry?: RewriteEntry, role?: "before" | "after"): void {
    const issue = error instanceof RewriteHistoryError ? error : undefined;
    const eventId = entry?.id ?? (key.startsWith("event:") ? key.slice(6) : undefined);
    const path = issue?.path ?? (eventId ? this.store.eventPath(eventId) : this.store.indexPath);
    const underlying = issue?.underlying;
    const code = underlying && typeof underlying === "object" && "code" in underlying ? underlying.code : undefined;
    const diagnostic: RewriteHistoryDiagnostic = {
      projectPath: this.root.path, projectId: this.index?.projectId ?? entry?.projectId,
      eventId, sheetPath: entry?.path, role, path, kind: issue?.kind ?? "io",
      message: error instanceof Error ? error.message : String(error),
      expectedHash: issue?.expectedHash, actualHash: issue?.actualHash,
      ioCode: typeof code === "string" ? code : undefined,
    };
    const signature = JSON.stringify(diagnostic);
    const previous = this.failures.get(key);
    const attempts = previous?.signature === signature ? previous.attempts + 1 : 0;
    const delay = issue && !issue.retryable ? undefined : RETRY_DELAYS[attempts];
    this.failures.set(key, { path, signature, attempts, next: delay === undefined ? Infinity : this.now() + delay });
    if (previous?.signature !== signature) this.options.onError(diagnostic);
  }

  private ready(key: string): boolean {
    const failure = this.failures.get(key);
    return !failure || failure.next <= this.now();
  }

  /** Recheck a failed operation when Obsidian reports a change to its input. */
  retryPath(path: string): void {
    let retry = false;
    for (const [key, failed] of this.failures) {
      const otherFormat = failed.path.replace(/\.(json|md)$/, (_, ext) => ext === "json" ? ".md" : ".json");
      const eventPath = this.store.eventPath(key.split(":")[1] ?? key);
      if (!containsPath(path, failed.path) && path !== otherFormat && path !== eventPath) continue;
      if (key.startsWith("compare:")) {
        this.failures.delete(key);
        this.options.onChange?.();
      } else {
        failed.next = this.now();
        retry = true;
      }
    }
    if (retry) void this.drain();
  }

  async retry(): Promise<void> {
    let comparisonsChanged = false;
    for (const [key, failed] of this.failures) {
      if (key.startsWith("compare:")) {
        this.failures.delete(key);
        comparisonsChanged = true;
      } else {
        failed.attempts = -1;
        failed.next = this.now();
      }
    }
    await this.drain();
    if (comparisonsChanged) this.options.onChange?.();
  }

  comparisonUnavailable(entry: RewriteEntry, current = false): boolean {
    return this.failures.has(`compare:${entry.id}:after`) || (!current && this.failures.has(`compare:${entry.id}:before`));
  }

  async readState(entry: RewriteEntry, role: "before" | "after"): Promise<RewriteState> {
    const key = `compare:${entry.id}:${role}`;
    try {
      const hash = entry[role];
      if (!hash) throw new RewriteHistoryError("invalid", this.store.eventPath(entry.id), "History state reference missing");
      const state = await this.store.state(hash);
      if (this.failures.delete(key)) this.options.onChange?.();
      return state;
    } catch (error) {
      const newFailure = !this.failures.has(key);
      this.report(key, error, entry, role);
      if (newFailure) this.options.onChange?.();
      throw error;
    }
  }

  private async initialize(): Promise<void> {
    if (this.loaded) return;
    const index = await this.store.loadIndex();
    const recoveryJobs = this.store.eventPaths().map((path): HistoryJob => {
      const id = path.slice(path.lastIndexOf("/") + 1, -5);
      return { key: `event:${id}`, run: (job) => this.loadEvent(id, job) };
    });
    this.index = index;
    this.jobs.unshift(...recoveryJobs);
    this.loaded = true;
  }
  private async loadEvent(id: string, job: HistoryJob): Promise<void> {
    job.role = undefined;
    job.entry = undefined;
    const path = this.store.eventPath(id);
    const entry = await this.store.loadEntry(path);
    job.entry = entry;
    if (entry.projectId !== this.index?.projectId || !this.index.sheets.some((sheet) => sheet.id === entry.sheetId)) {
      throw new RewriteHistoryError("invalid", path, "History identity mismatch");
    }
    if (entry.status !== "pending") {
      this.entries.set(entry.id, entry);
      return;
    }
    if (entry.checkpoint === undefined) throw new RewriteHistoryError("invalid", path, "History checkpoint missing");
    job.role = "before";
    const { text } = await this.store.state(entry.before);
    job.role = undefined;
    const unchanged = stripFrontmatter(text) === stripFrontmatter(entry.checkpoint);
    if (!unchanged) job.role = "after";
    const after = unchanged ? undefined : await this.store.retain(entry.checkpoint);
    job.role = undefined;
    const recovered: RewriteEntry = { ...entry, status: unchanged ? "unchanged" : "complete", recovered: true, after };
    delete recovered.checkpoint;
    await this.store.saveEntry(recovered);
    this.entries.set(entry.id, recovered);
  }

  private enqueue(job: HistoryJob): void {
    if (job.checkpoint) {
      const previous = this.jobs.findIndex((queued) => queued.key === job.key && queued.checkpoint && queued !== this.running);
      if (previous !== -1) this.jobs.splice(previous, 1, job);
      else this.jobs.push(job);
    } else this.jobs.push(job);
    void this.drain();
  }
  async drain(): Promise<void> {
    if (this.draining) return this.draining;
    this.draining = this.runJobs();
    try { await this.draining; } finally { this.draining = undefined; }
  }
  private async runJobs(): Promise<void> {
    if (!this.ready(INDEX_JOB)) return;
    let changed = false;
    try {
      await this.initialize();
      changed = this.failures.delete(INDEX_JOB);
    } catch (error) {
      changed = !this.failures.has(INDEX_JOB);
      this.report(INDEX_JOB, error);
      if (changed) this.options.onChange?.();
      return;
    }
    const blocked = new Set<string>();
    for (let i = 0; i < this.jobs.length;) {
      const job = this.jobs[i];
      if (blocked.has(job.key) || !this.ready(job.key)) { i++; continue; }
      this.running = job;
      try {
        await job.run(job);
        this.jobs.splice(i, 1);
        this.failures.delete(job.key);
        changed = true;
      } catch (error) {
        changed = !this.failures.has(job.key) || changed;
        this.report(job.key, error, job.entry, job.role);
        blocked.add(job.key);
        i++;
      } finally { this.running = undefined; }
    }
    if (changed) this.options.onChange?.();
  }
  private async sheet(file: TFile, path: string, ctime: number): Promise<RewriteSheet> {
    const index = this.index;
    if (!index) throw new Error("History not initialized");
    const id = this.identities.get(file);
    let sheet = index.sheets.find((candidate) => !candidate.deleted && (candidate.id === id || (candidate.path === path && candidate.ctime === ctime)));
    if (!sheet) {
      sheet = { id: crypto.randomUUID(), path, ctime, deleted: false };
      const sheets = index.sheets.map((candidate) => candidate.path === path && !candidate.deleted ? { ...candidate, deleted: true } : candidate);
      const updated = { ...index, sheets: [...sheets, sheet] };
      await this.store.saveIndex(updated);
      this.index = updated;
    }
    this.identities.set(file, sheet.id);
    return sheet;
  }
  observe(file: TFile, before: string, after: string, origin: RewriteOrigin): void {
    if (stripFrontmatter(before) === stripFrontmatter(after)) return;
    const at = this.now();
    const path = file.path;
    const ctime = file.stat.ctime ?? 0;
    let intervention = this.active.get(path);
    if (intervention && stripFrontmatter(intervention.afterText) === stripFrontmatter(after)) return;
    // A discontinuous baseline means two writers diverged. Preserve both
    // chains independently rather than inventing a shared initial state.
    if (intervention && (at - intervention.entry.endedAt >= this.options.inactivityMs()
      || stripFrontmatter(intervention.afterText) !== stripFrontmatter(before))) {
      this.active.delete(path);
      this.persist(intervention, true);
      intervention = undefined;
    }
    if (!intervention) {
      intervention = {
        entry: { version: 1, id: crypto.randomUUID(), sheetId: "pending", projectId: "pending", path,
          startedAt: at, endedAt: at, initialWords: countWords(stripFrontmatter(before)),
          finalWords: countWords(stripFrontmatter(after)), delta: 0, before: "", origins: [origin], status: "pending" },
        beforeText: before, afterText: after, revision: 1, scheduled: 0,
      };
      this.active.set(path, intervention);
      const captured = intervention;
      this.enqueue({ key: `event:${captured.entry.id}`, entry: captured.entry, run: async (job) => {
        job.role = undefined;
        const sheet = await this.sheet(file, path, ctime);
        captured.entry.sheetId = sheet.id;
        captured.entry.projectId = this.index?.projectId ?? "pending";
        job.role = "before";
        captured.entry.before = await this.store.retain(captured.beforeText);
      } });
      this.persist(intervention, false);
    } else {
      intervention.afterText = after;
      intervention.entry.endedAt = at;
      if (!intervention.entry.origins.includes(origin)) intervention.entry.origins.push(origin);
      intervention.revision++;
    }
  }
  private persist(intervention: Intervention, close: boolean): void {
    // Capture now, not when the queue executes: a resumed intervention must
    // never rewrite the end of the preceding one.
    const revision = intervention.revision;
    const text = intervention.afterText;
    const metadata = { ...intervention.entry, finalWords: countWords(stripFrontmatter(text)), origins: [...intervention.entry.origins] };
    intervention.scheduled = revision;
    this.enqueue({ key: `event:${metadata.id}`, entry: intervention.entry, checkpoint: !close, run: async (job) => {
      const unchanged = stripFrontmatter(intervention.beforeText) === stripFrontmatter(text);
      const entry: RewriteEntry = { ...metadata, sheetId: intervention.entry.sheetId, projectId: intervention.entry.projectId,
        before: intervention.entry.before, delta: metadata.finalWords - metadata.initialWords,
        status: close ? (unchanged ? "unchanged" : "complete") : "pending" };
      if (close && !unchanged) {
        job.role = "after";
        entry.after = await this.store.retain(text);
      }
      job.role = undefined;
      if (!close) entry.checkpoint = text;
      await this.store.saveEntry(entry);
      this.entries.set(entry.id, entry);
    } });
  }

  /** Called by a coarse timer: checkpoint at most once per tick, independent
   * of typing frequency. Inactivity is measured from the last real edit. */
  async tick(): Promise<void> {
    for (const [path, intervention] of this.active) {
      if (this.now() - intervention.entry.endedAt >= this.options.inactivityMs()) {
        this.active.delete(path); this.persist(intervention, true);
      } else if (intervention.scheduled !== intervention.revision) this.persist(intervention, false);
    }
    await this.drain();
  }
  async close(path?: string): Promise<void> {
    for (const [key, intervention] of this.active) {
      if (path !== undefined && key !== path) continue;
      this.active.delete(key); this.persist(intervention, true);
    }
    await this.drain();
  }
  async list(file?: TFile): Promise<RewriteEntry[]> {
    await this.drain();
    const known = file ? this.index?.sheets.find((sheet) => !sheet.deleted && sheet.path === file.path && sheet.ctime === (file.stat.ctime ?? 0)) : undefined;
    if (file && !known) return [];
    return [...this.entries.values()].filter((entry) => entry.status === "complete" && (!known || entry.sheetId === known.id))
      .sort((a, b) => b.startedAt - a.startedAt || b.id.localeCompare(a.id));
  }
  currentPath(entry: RewriteEntry): string | null {
    const sheet = this.index?.sheets.find((candidate) => candidate.id === entry.sheetId);
    return sheet && !sheet.deleted ? sheet.path : null;
  }
  rename(oldPath: string, newPath: string): void {
    this.store.remapKnownPaths(oldPath, newPath);
    for (const failed of this.failures.values()) {
      if (containsPath(oldPath, failed.path)) failed.path = newPath + failed.path.slice(oldPath.length);
    }
    for (const [path, intervention] of [...this.active]) {
      if (path !== oldPath && !path.startsWith(`${oldPath}/`)) continue;
      const next = newPath + path.slice(oldPath.length);
      this.active.delete(path); this.active.set(next, intervention);
    }
    this.updateSheets((sheet) => containsPath(oldPath, sheet.path) ? { ...sheet, path: newPath + sheet.path.slice(oldPath.length) } : sheet);
  }

  remove(path: string): void {
    for (const key of [...this.active.keys()]) if (containsPath(path, key)) void this.close(key);
    this.updateSheets((sheet) => containsPath(path, sheet.path) ? { ...sheet, deleted: true } : sheet);
  }

  private updateSheets(update: (sheet: RewriteSheet) => RewriteSheet): void {
    this.enqueue({ key: "identities", run: async () => {
      const index = this.index;
      if (!index) return;
      const sheets = index.sheets.map((sheet) => sheet.deleted ? sheet : update(sheet));
      if (sheets.every((sheet, i) => sheet === index.sheets[i])) return;
      const updated = { ...index, sheets };
      await this.store.saveIndex(updated);
      this.index = updated;
    } });
  }
}
