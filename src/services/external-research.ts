export type ExternalReference = {
  rootId: string;
  rootName: string;
  parts: string[];
  kind: "file" | "directory";
};

export type ExternalSelection = FileSystemHandle & {
  queryPermission(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission(options: { mode: "read" }): Promise<PermissionState>;
};
type Directory = FileSystemDirectoryHandle & ExternalSelection & {
  values(): AsyncIterableIterator<FileSystemHandle>;
};
export type ExternalRoot = { id: string; path: string; handle: ExternalSelection; normalized?: true };
export type ExternalState = "ready" | "permission" | "denied" | "unavailable";
export type ExternalRead = { state: ExternalState; entries?: ExternalReference[] };
export type ExternalFileHandleResult =
  | { state: "ready"; handle: FileSystemFileHandle }
  | { state: Exclude<ExternalState, "ready"> };

type PickerOptions = { mode: "read"; startIn?: FileSystemHandle };
export type ExternalWindow = Window & {
  showDirectoryPicker?: (options: PickerOptions) => Promise<ExternalSelection>;
  showOpenFilePicker?: (options: { multiple: false; startIn?: FileSystemHandle }) => Promise<ExternalSelection[]>;
};

const readOnly = { mode: "read" } as const;
const IGNORED_SYSTEM_FILES = new Set([".ds_store", "thumbs.db", "desktop.ini"]);

/** Hide OS metadata files (.DS_Store, Thumbs.db, desktop.ini, AppleDouble ._*) from external listings without touching disk. */
export function isHiddenExternalSystemFile(name: string): boolean {
  const lower = name.toLowerCase();
  return IGNORED_SYSTEM_FILES.has(lower) || lower.startsWith("._");
}

export function isExternalPdfName(name: string): boolean {
  return /\.pdf$/i.test(name);
}

/** Validate a positive integer PDF page index (>= 1). */
export function validExternalPdfPage(value: unknown): number | null {
  if (typeof value === "number") return Number.isSafeInteger(value) && value >= 1 ? value : null;
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!/^[1-9]\d*$/.test(text)) return null;
  const page = Number(text);
  return Number.isSafeInteger(page) ? page : null;
}

/** Obtain a temporary Blob URL for a PDF exclusively on explicit user action (no copy, no base64). */
export async function createExternalPdfBlobUrl(
  handle: Pick<FileSystemFileHandle, "getFile">,
): Promise<{ url: string; size: number }> {
  const file = await handle.getFile();
  if (!file.size) throw new Error("EMPTY_PDF");
  const blob = file.type === "application/pdf" ? file : file.slice(0, file.size, "application/pdf");
  return { url: URL.createObjectURL(blob), size: file.size };
}

function validPart(part: string): boolean {
  return !!part && part !== "." && part !== ".." && !part.includes("/") && !part.split("\\").some((piece) => piece === "." || piece === "..")
    && !Array.from(part).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

function absoluteParts(path: string): { prefix: string; parts: string[] } | null {
  const drive = /^([a-z]):[\\/]/i.exec(path);
  const local = drive ? path.slice(3).replace(/\\/g, "/") : path.slice(1);
  if (!drive && !path.startsWith("/")) return null;
  const parts = local.replace(/\/$/, "").split("/");
  if (!parts.every(validPart)) return null;
  return { prefix: drive ? `${drive[1].toUpperCase()}:/` : "", parts };
}

/** Parse an absolute local path, a Finder shell-escaped path, or a file URI. */
export function normalizeExternalPath(value: string, selectedName?: string): string | null {
  if (value.startsWith("file:///")) return pathFromExternalUrl(value) ?? null;
  let path = value;
  if (path.startsWith("/")) {
    const name = path.replace(/\/$/, "").split("/").pop();
    // A selected literal basename takes precedence over interpreting shell escapes in that name.
    const escaped = path.replace(/\\([ \t~'"\\#$&();![\]{}*?<>|%])/g, "$1");
    const literalName = name?.includes("\\") && name.normalize() === selectedName?.normalize();
    if (!literalName) path = escaped;
  }
  const parsed = absoluteParts(path);
  return parsed ? `${parsed.prefix || "/"}${parsed.parts.join("/")}` : null;
}

function encodePart(part: string): string {
  return encodeURIComponent(part).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
}

export function externalFileUrl(path: string, parts: readonly string[] = [], literal = false): string | null {
  const normalized = literal ? path : normalizeExternalPath(path);
  const absolute = normalized && absoluteParts(normalized);
  if (!absolute || !parts.every(validPart) || (absolute.prefix && parts.some((part) => part.includes("\\")))) return null;
  try {
    return `file:///${absolute.prefix}${[...absolute.parts, ...parts].map(encodePart).join("/")}`;
  } catch {
    return null;
  }
}

/** Accept only local, unambiguous file URLs. Rebuild the URL from decoded segments. */
export function canonicalExternalUrl(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("file:///") || /[#?\\\s]/.test(value)) return null;
  const raw = value.slice(8).split("/");
  const drive = /^[a-z]:$/i.test(raw[0]) ? raw.shift()?.toUpperCase() : undefined;
  try {
    const parts = raw.map(decodeURIComponent);
    if (!parts.every(validPart) || (drive && parts.some((part) => part.includes("\\")))) return null;
    return externalFileUrl(`${drive ?? ""}/${parts.join("/")}`, [], true);
  } catch {
    return null;
  }
}

export function pathFromExternalUrl(value: string): string | undefined {
  const url = canonicalExternalUrl(value.endsWith("/") ? value.slice(0, -1) : value);
  if (!url) return undefined;
  const path = url.slice(7);
  return decodeURIComponent(/^\/[A-Z]:\//.test(path) ? path.slice(1) : path);
}

/** Parse a local path or file URI from a drag-and-drop payload. Accepts localhost file URIs only. */
export function parseDropPathCandidate(value: string, selectedName?: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /[\r\n]/.test(trimmed)) return null;
  const candidate = /^file:\/\/localhost\//i.test(trimmed) ? `file:///${trimmed.slice("file://localhost/".length)}` : trimmed;
  return normalizeExternalPath(candidate, selectedName);
}

/** Resolve a normalized local path against already-memorized roots (exact match or deepest directory ancestor). */
export function resolvePathAgainstRoots(
  roots: readonly ExternalRoot[],
  path: string,
  kind: ExternalReference["kind"],
): ExternalReference | null {
  const normalized = normalizeExternalPath(path);
  const target = normalized ? absoluteParts(normalized) : null;
  if (!target) return null;
  let descendant: { reference: ExternalReference; depth: number } | null = null;
  for (const root of roots) {
    const base = absoluteParts(root.path);
    if (!base || base.prefix !== target.prefix) continue;
    if (base.parts.length === target.parts.length && root.handle.kind === kind
      && base.parts.every((part, index) => part.normalize() === target.parts[index].normalize())) {
      return referenceForRoot(root);
    }
    if (root.handle.kind !== "directory" || target.parts.length <= base.parts.length) continue;
    if (!base.parts.every((part, index) => part.normalize() === target.parts[index].normalize())) continue;
    const relative = target.parts.slice(base.parts.length);
    if (relative.every(validPart) && (!descendant || base.parts.length > descendant.depth)) {
      descendant = {
        reference: { ...referenceForRoot(root), parts: relative, kind },
        depth: base.parts.length,
      };
    }
  }
  return descendant?.reference ?? null;
}

export function externalPathMatches(path: string, name: string): boolean {
  const normalized = normalizeExternalPath(path, name);
  const parts = normalized ? absoluteParts(normalized)?.parts : undefined;
  return !!normalized && !!externalFileUrl(normalized, [], true) && parts?.[parts.length - 1]?.normalize() === name.normalize();
}

export function externalName(reference: ExternalReference): string {
  return reference.parts[reference.parts.length - 1] ?? reference.rootName;
}

export function externalReferenceKey(reference: ExternalReference): string {
  return JSON.stringify([reference.rootId, reference.parts, reference.kind]);
}

export function externalContextPaths(project: string, target: string): string[] {
  if (target === project) return [project];
  if (!target.startsWith(`${project}/`)) return [];
  const paths = [target];
  let path = target;
  while (path !== project) {
    path = path.slice(0, path.lastIndexOf("/"));
    paths.push(path);
  }
  return paths;
}

export function externalAssociations(meta: ProjectMeta | undefined, project: string, target: string, extraOwners: readonly string[] = [], deduplicate = true): {
  reference: ExternalReference;
  owner: string;
}[] {
  const seen = new Set<string>();
  return [...new Set([...externalContextPaths(project, target), ...extraOwners])].flatMap((owner) =>
    (meta?.externalResearch && Object.prototype.hasOwnProperty.call(meta.externalResearch, owner)
      ? meta.externalResearch[owner] : []).flatMap((reference) => {
      const key = externalReferenceKey(reference);
      if (deduplicate && seen.has(key)) return [];
      seen.add(key);
      return [{ reference, owner }];
    }));
}

export function associateExternal(meta: ProjectMeta, owner: string, reference: ExternalReference): boolean {
  const associations = meta.externalResearch ??= {};
  if (!Object.prototype.hasOwnProperty.call(associations, owner)) {
    Object.defineProperty(associations, owner, { value: [], writable: true, enumerable: true, configurable: true });
  }
  const references = associations[owner];
  const key = externalReferenceKey(reference);
  if (references.some((item) => externalReferenceKey(item) === key)) return false;
  references.push(reference);
  return true;
}

export function detachExternal(meta: ProjectMeta, owner: string, reference: ExternalReference): void {
  const associations = meta.externalResearch;
  if (!associations || !Object.prototype.hasOwnProperty.call(associations, owner)) return;
  const key = externalReferenceKey(reference);
  const remaining = associations[owner].filter((item) => externalReferenceKey(item) !== key);
  if (remaining.length) associations[owner] = remaining;
  else delete associations[owner];
}

export type ExternalRootAssociation = {
  projectPath: string;
  owner: string;
  reference: ExternalReference;
};

export function listExternalRootAssociations(
  settings: FeuilletsSettings,
  rootId: string,
): ExternalRootAssociation[] {
  const matches: ExternalRootAssociation[] = [];
  for (const [projectPath, meta] of Object.entries(settings.projectMeta ?? {})) {
    const associations = meta.externalResearch;
    if (!associations) continue;
    for (const [owner, references] of Object.entries(associations)) {
      for (const reference of references) {
        if (reference.rootId === rootId) matches.push({ projectPath, owner, reference });
      }
    }
  }
  return matches;
}

export function removeExternalRootAssociations(settings: FeuilletsSettings, rootId: string): number {
  let removed = 0;
  for (const meta of Object.values(settings.projectMeta ?? {})) {
    const associations = meta.externalResearch;
    if (!associations) continue;
    for (const owner of Object.keys(associations)) {
      const before = associations[owner].length;
      const remaining = associations[owner].filter((item) => item.rootId !== rootId);
      const delta = before - remaining.length;
      if (delta > 0) {
        removed += delta;
        if (remaining.length) associations[owner] = remaining;
        else delete associations[owner];
      }
    }
    if (!Object.keys(associations).length) delete meta.externalResearch;
  }
  return removed;
}

export function removeExternalOwners(settings: FeuilletsSettings, deleted: string): boolean {
  let changed = false;
  for (const meta of Object.values(settings.projectMeta ?? {})) {
    const associations = meta.externalResearch;
    if (!associations) continue;
    for (const owner of Object.keys(associations)) {
      if (owner !== deleted && !owner.startsWith(`${deleted}/`)) continue;
      delete associations[owner];
      changed = true;
    }
  }
  return changed;
}

export function externalMarkdownLink(name: string, url: string): string {
  return `[${name.replace(/[\\[\]<>`*_&]/g, (char) => `\\${char}`)}](${url})`;
}

export function referenceForRoot(root: ExternalRoot): ExternalReference {
  return { rootId: root.id, rootName: root.handle.name, kind: root.handle.kind, parts: [] };
}

async function permission(handle: ExternalSelection, request = false): Promise<ExternalState> {
  const result = await (request ? handle.requestPermission(readOnly) : handle.queryPermission(readOnly));
  return result === "granted" ? "ready" : result === "denied" ? "denied" : "permission";
}

function isExternalRoot(value: unknown): value is ExternalRoot {
  if (!value || typeof value !== "object") return false;
  const root = value as Partial<ExternalRoot>;
  return typeof root.id === "string" && typeof root.path === "string"
    && typeof root.handle?.queryPermission === "function";
}

export class ExternalResearch {
  private database?: Promise<IDBDatabase>;
  private roots?: Promise<Map<string, ExternalRoot>>;
  private cache = new Map<string, { rootId: string; result: Promise<ExternalRead> }>();
  private disposed = false;

  constructor(private readonly storage: IDBFactory, private readonly scope: string) {}

  private open(): Promise<IDBDatabase> {
    return this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const request = this.storage.open("feuillets-external-research", 2);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames?.contains("roots")) db.createObjectStore("roots");
        if (!db.objectStoreNames?.contains("readingPositions")) db.createObjectStore("readingPositions");
      };
      request.onsuccess = () => {
        const db = request.result;
        if (this.disposed) {
          db.close();
          reject(new Error("External research disposed"));
          return;
        }
        db.onversionchange = () => { db.close(); this.database = undefined; this.roots = undefined; };
        resolve(db);
      };
      request.onerror = () => reject(request.error ?? new Error("Could not open external research storage"));
    }).catch((error: unknown) => {
      this.database = undefined;
      throw error;
    });
  }

  private async store<T>(
    mode: IDBTransactionMode,
    operation: (store: IDBObjectStore) => IDBRequest<T>,
    storeName: "roots" | "readingPositions" = "roots",
  ): Promise<T> {
    const db = await this.open();
    if (this.disposed) throw new Error("External research disposed");
    return new Promise<T>((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const request = operation(tx.objectStore(storeName));
      tx.oncomplete = () => resolve(request.result);
      tx.onabort = () => reject(tx.error ?? new Error("External research storage transaction aborted"));
    });
  }

  private loadRoots(): Promise<Map<string, ExternalRoot>> {
    return this.roots ??= this.store<unknown[]>("readonly", (store) =>
      store.getAll(IDBKeyRange.bound([this.scope], [this.scope, []])))
      .then(async (roots) => {
        const entries = new Map<string, ExternalRoot>();
        for (const root of roots.filter(isExternalRoot)) {
          const path = root.normalized ? root.path : normalizeExternalPath(root.path, root.handle.name);
          if (!path || !externalPathMatches(externalFileUrl(path, [], true) ?? "", root.handle.name)) continue;
          const normalized: ExternalRoot = { ...root, path, normalized: true };
          if (path !== root.path) {
            // Keep the original key and the same handle, including already granted permissions.
            await this.store("readwrite", (store) => store.put(normalized, [this.scope, root.id])).catch(() => undefined);
          }
          entries.set(root.id, normalized);
        }
        return entries;
      })
      .catch((error: unknown) => {
        this.roots = undefined;
        throw error;
      });
  }

  async listRoots(): Promise<ExternalRoot[]> {
    return [...(await this.loadRoots()).values()];
  }

  async getRoot(id: string): Promise<ExternalRoot | undefined> {
    return (await this.loadRoots()).get(id);
  }

  async match(handle: ExternalSelection): Promise<ExternalReference | null> {
    let match: ExternalReference | null = null;
    for (const root of await this.listRoots()) {
      const same = await root.handle.isSameEntry(handle).catch(() => false);
      if (same) return referenceForRoot(root);
      if (root.handle.kind !== "directory") continue;
      const parts = await (root.handle as Directory).resolve(handle).catch(() => null);
      if (parts?.length && parts.every(validPart) && (!match || parts.length < match.parts.length)) {
        match = { ...referenceForRoot(root), parts, kind: handle.kind };
      }
    }
    return match;
  }

  async matchPath(suggestedPath: string, kind: ExternalReference["kind"]): Promise<ExternalReference | null> {
    return resolvePathAgainstRoots(await this.listRoots(), suggestedPath, kind);
  }

  /** If a dropped directory is an ancestor of a memorized root, deduce its exact path via native handle resolution. */
  async resolveAncestorPath(handle: ExternalSelection): Promise<string | null> {
    if (handle.kind !== "directory") return null;
    const directory = handle as Directory;
    for (const root of await this.listRoots()) {
      const parts = await directory.resolve(root.handle).catch(() => null);
      if (!parts?.length || !parts.every(validPart)) continue;
      const base = absoluteParts(root.path);
      if (!base || base.parts.length <= parts.length) continue;
      const suffix = base.parts.slice(base.parts.length - parts.length);
      if (!suffix.every((part, index) => part.normalize() === parts[index].normalize())) continue;
      const ancestorParts = base.parts.slice(0, base.parts.length - parts.length);
      if (!ancestorParts.length || ancestorParts[ancestorParts.length - 1].normalize() !== handle.name.normalize()) continue;
      const candidate = `${base.prefix || "/"}${ancestorParts.join("/")}`;
      if (externalPathMatches(candidate, handle.name)) return candidate;
    }
    return null;
  }

  async getReadingPage(documentKey: string): Promise<number | null> {
    if (!documentKey || this.disposed) return null;
    try {
      const record = await this.store<unknown>(
        "readonly",
        (store) => store.get([this.scope, documentKey]),
        "readingPositions",
      );
      if (record && typeof record === "object" && "page" in record) {
        return validExternalPdfPage((record as { page?: unknown }).page);
      }
      return validExternalPdfPage(record);
    } catch {
      return null;
    }
  }

  async saveReadingPage(documentKey: string, page: number, rootId?: string): Promise<number> {
    const valid = validExternalPdfPage(page);
    if (!documentKey || valid === null) throw new Error("Invalid PDF page");
    await this.store(
      "readwrite",
      (store) => store.put({ page: valid, rootId }, [this.scope, documentKey]),
      "readingPositions",
    );
    return valid;
  }

  async deleteRoot(id: string): Promise<void> {
    await this.store("readwrite", (store) => store.delete([this.scope, id]));
    if (this.disposed) return;
    (await this.loadRoots()).delete(id);
    this.invalidate(id);
    try {
      const db = await this.open();
      if (this.disposed || !db.objectStoreNames?.contains("readingPositions")) return;
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction("readingPositions", "readwrite");
        const request = tx.objectStore("readingPositions").openCursor(
          IDBKeyRange.bound([this.scope], [this.scope, []]),
        );
        request.onsuccess = () => {
          const cursor = request.result;
          if (!cursor) return;
          const value = cursor.value as { rootId?: unknown } | null;
          if (value && value.rootId === id) cursor.delete();
          cursor.continue();
        };
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(tx.error ?? new Error("Reading position cleanup aborted"));
      });
    } catch {
      // Ignore cleanup failure when storage does not expose cursors or readingPositions yet.
    }
  }

  async saveRoot(root: ExternalRoot, expectedKind = root.handle.kind): Promise<ExternalReference> {
    if (root.handle.kind !== expectedKind || !externalPathMatches(root.path, root.handle.name)) {
      throw new Error("Invalid external path");
    }
    const path = normalizeExternalPath(root.path, root.handle.name);
    if (!path) throw new Error("Invalid external path");
    root = { ...root, path, normalized: true };
    await this.store("readwrite", (store) => store.put(root, [this.scope, root.id]));
    if (this.disposed) throw new Error("External research disposed");
    (await this.loadRoots()).set(root.id, root);
    this.invalidate(root.id);
    return referenceForRoot(root);
  }

  async state(root: ExternalRoot | undefined): Promise<ExternalState> {
    if (!root || this.disposed) return "unavailable";
    try {
      return await permission(root.handle);
    } catch {
      return "unavailable";
    }
  }

  async authorize(root: ExternalRoot): Promise<ExternalState> {
    this.invalidate(root.id);
    try {
      return this.disposed ? "unavailable" : await permission(root.handle, true);
    } catch {
      return "unavailable";
    }
  }

  async read(root: ExternalRoot | undefined, reference: ExternalReference): Promise<ExternalRead> {
    const state = await this.state(root);
    if (!root || state !== "ready") {
      if (root) this.invalidate(root.id);
      return { state };
    }
    const key = externalReferenceKey(reference);
    const cached = this.cache.get(key);
    if (cached) return cached.result;
    if (this.cache.size >= 64) {
      for (const oldest of this.cache.keys()) {
        this.cache.delete(oldest);
        break;
      }
    }
    const result = this.enumerate(root, reference);
    this.cache.set(key, { rootId: root.id, result });
    return result;
  }

  private async enumerate(root: ExternalRoot, reference: ExternalReference): Promise<ExternalRead> {
    try {
      if (root.handle.kind !== "directory" || !reference.parts.every(validPart)) return { state: "unavailable" };
      let directory = root.handle as Directory;
      for (const part of reference.parts) directory = await directory.getDirectoryHandle(part) as Directory;
      const entries: ExternalReference[] = [];
      for await (const entry of directory.values() as AsyncIterable<FileSystemHandle>) {
        if (this.disposed) return { state: "unavailable" };
        if (validPart(entry.name) && !(entry.kind === "file" && isHiddenExternalSystemFile(entry.name))) {
          entries.push({ ...reference, parts: [...reference.parts, entry.name], kind: entry.kind });
        }
      }
      const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
      entries.sort((a, b) => a.kind.localeCompare(b.kind) || collator.compare(externalName(a), externalName(b)));
      return { state: "ready", entries };
    } catch (error) {
      return { state: error instanceof DOMException && error.name === "NotAllowedError" ? "permission" : "unavailable" };
    }
  }

  async resolveFileHandle(
    root: ExternalRoot | undefined,
    reference: ExternalReference,
    requestAccess = false,
  ): Promise<ExternalFileHandleResult> {
    if (!root || this.disposed || reference.kind !== "file") return { state: "unavailable" };
    let state = await this.state(root);
    if (state === "permission" && requestAccess) state = await this.authorize(root);
    if (state !== "ready") return { state };
    if (!reference.parts.length) {
      if (root.handle.kind !== "file") return { state: "unavailable" };
      return { state: "ready", handle: root.handle as unknown as FileSystemFileHandle };
    }
    if (root.handle.kind !== "directory" || !reference.parts.every(validPart)) return { state: "unavailable" };
    try {
      let directory = root.handle as Directory;
      for (const part of reference.parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part) as Directory;
      const name = reference.parts[reference.parts.length - 1];
      if (!name) return { state: "unavailable" };
      const handle = await directory.getFileHandle(name);
      return { state: "ready", handle };
    } catch (error) {
      return { state: error instanceof DOMException && error.name === "NotAllowedError" ? "permission" : "unavailable" };
    }
  }

  async documentState(root: ExternalRoot | undefined, reference: ExternalReference): Promise<ExternalState> {
    const state = await this.state(root);
    if (!root || state !== "ready" || !reference.parts.length) return state;
    if (root.handle.kind !== "directory" || !reference.parts.every(validPart)) return "unavailable";
    try {
      let directory = root.handle as Directory;
      for (const part of reference.parts.slice(0, -1)) directory = await directory.getDirectoryHandle(part) as Directory;
      const name = reference.parts[reference.parts.length - 1];
      if (!name) return "unavailable";
      await directory.getFileHandle(name);
      return "ready";
    } catch (error) {
      return error instanceof DOMException && error.name === "NotAllowedError" ? "permission" : "unavailable";
    }
  }

  invalidate(rootId: string): void {
    for (const [key, value] of this.cache) if (value.rootId === rootId) this.cache.delete(key);
  }

  dispose(): void {
    this.disposed = true;
    this.cache.clear();
    const db = this.database;
    this.database = undefined;
    this.roots = undefined;
    void db?.then((connection) => connection.close(), () => undefined);
  }
}
