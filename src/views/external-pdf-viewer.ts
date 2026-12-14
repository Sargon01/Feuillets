import {
  FuzzySuggestModal, ItemView, MarkdownView, Notice, TFile, setIcon, setTooltip,
  type App, type Menu, type ViewStateResult, type WorkspaceLeaf,
} from "obsidian";
import { VIEW_EXTERNAL_PDF } from "../constants.js";
import { t } from "../i18n/index.js";
import {
  canonicalExternalUrl, createExternalPdfBlobUrl, externalMarkdownLink, isExternalPdfName, pathFromExternalUrl,
  validExternalPdfPage, type ExternalResearch,
} from "../services/external-research.js";
import { promptText } from "../ui/basic-modals.js";

/** Disambiguate homonymous Source sheet titles using their nearest distinct ancestor folder. */
export function disambiguateSheetLabels(sheets: readonly TFile[], titleFor: (file: TFile) => string): Map<TFile, string> {
  const titles = sheets.map((sheet) => titleFor(sheet));
  const labels = new Map<TFile, string>();
  for (const [index, sheet] of sheets.entries()) {
    const title = titles[index];
    const peers = sheets.filter((other, i) => other !== sheet && titles[i] === title);
    const ancestors = sheet.path.split("/").slice(0, -1).reverse();
    const distinction = ancestors.find((part, depth) =>
      peers.every((other) => other.path.split("/").slice(0, -1).reverse()[depth] !== part));
    const contextName = distinction ?? (peers.some((other) => other.basename === sheet.basename)
      ? String(index + 1) : sheet.basename);
    labels.set(sheet, peers.length && contextName !== title ? `${title} · ${contextName}` : title);
  }
  return labels;
}

/** Shared FuzzySuggestModal picker for choosing among multiple Source sheets. */
export class ReadingSheetPickerModal extends FuzzySuggestModal<TFile> {
  constructor(
    app: App,
    private readonly sheets: readonly TFile[],
    private readonly labels: ReadonlyMap<TFile, string>,
    placeholder: string,
    private readonly onChoose: (sheet: TFile) => void,
  ) {
    super(app);
    this.setPlaceholder(placeholder);
  }

  getItems(): TFile[] {
    return [...this.sheets];
  }

  getItemText(file: TFile): string {
    return this.labels.get(file) ?? file.basename;
  }

  onChooseItem(file: TFile): void {
    this.onChoose(file);
  }
}

export type InternalPdfLinkMatch = {
  file: TFile;
  subpath: string;
};

/** Resolve a vault wikilink or Markdown link target to an internal TFile PDF (plus optional `#page=N` subpath). */
export function resolveInternalPdfLink(
  app: App,
  rawTarget: string,
  sourcePath: string,
): InternalPdfLinkMatch | null {
  const trimmed = rawTarget.trim();
  if (!trimmed || /^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return null;
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }
  const hashIndex = decoded.indexOf("#");
  const linkPath = (hashIndex >= 0 ? decoded.slice(0, hashIndex) : decoded).trim();
  const subpath = hashIndex >= 0 ? decoded.slice(hashIndex) : "";
  if (!linkPath) return null;
  const dest = app.metadataCache.getFirstLinkpathDest(linkPath, sourcePath);
  if (!(dest instanceof TFile) || dest.extension.toLowerCase() !== "pdf") return null;
  return { file: dest, subpath };
}

/**
 * Find an internal wikilink `[[...pdf]]` or Markdown link `[label](...pdf)` spanning `offset`
 * in a single Markdown line, and resolve it to a vault TFile PDF.
 */
export function extractInternalPdfLinkAtOffset(
  app: App,
  line: string,
  offset: number,
  sourcePath: string,
): InternalPdfLinkMatch | null {
  if (!line || offset < 0 || offset > line.length) return null;
  const wiki = /!?\[\[([^\]|]+)(?:\|[^\]]*)?\]\]/g;
  let match: RegExpExecArray | null;
  while ((match = wiki.exec(line)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      const resolved = resolveInternalPdfLink(app, match[1], sourcePath);
      if (resolved) return resolved;
    }
  }
  const mdLink = /!?\[(?:\\.|[^\]])*\]\((?:<([^>]+)>|([^)\s]+))\)/g;
  while ((match = mdLink.exec(line)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      const resolved = resolveInternalPdfLink(app, match[1] ?? match[2] ?? "", sourcePath);
      if (resolved) return resolved;
    }
  }
  return null;
}

export type ExternalPdfLinkMatch = {
  url: string;
  name: string;
  markdown: string;
};

const populatedLinkMenus = new WeakSet<Menu>();

/** Validate a raw URL string as a local external PDF link (`file:///...pdf`). */
export function extractExternalPdfLinkFromUrl(rawUrl: string): ExternalPdfLinkMatch | null {
  const url = canonicalExternalUrl(rawUrl.trim());
  if (!url) return null;
  const localPath = pathFromExternalUrl(url);
  if (!localPath) return null;
  const name = localPath.split("/").pop() ?? "";
  if (!name || !isExternalPdfName(name)) return null;
  return { url, name, markdown: externalMarkdownLink(name, url) };
}

/**
 * Find a Markdown link `[label](file:///...pdf)` or bare `file:///...pdf` URL
 * spanning `offset` in a single Markdown line, without mutating the document.
 */
export function extractExternalPdfLinkAtOffset(line: string, offset: number): ExternalPdfLinkMatch | null {
  if (!line || offset < 0 || offset > line.length) return null;
  const mdLink = /\[(?:\\.|[^\]])*\]\((?:<(file:\/\/\/[^>\s]+)>|(file:\/\/\/[^)\s]+))\)/g;
  let match: RegExpExecArray | null;
  while ((match = mdLink.exec(line)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      const parsed = extractExternalPdfLinkFromUrl(match[1] ?? match[2] ?? "");
      if (parsed) return parsed;
    }
  }
  const bareUrl = /file:\/\/\/[^\s<>)\]]+/g;
  while ((match = bareUrl.exec(line)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    if (offset >= start && offset <= end) {
      const parsed = extractExternalPdfLinkFromUrl(match[0]);
      if (parsed) return parsed;
    }
  }
  return null;
}

export type ExternalPdfLoadResult =
  | { status: "ready"; url: string; size: number }
  | { status: "empty" | "permission" | "denied" | "unavailable" | "error" };

export type ExternalPdfLoader = () => Promise<ExternalPdfLoadResult>;

export type ExternalPdfReadingMemory = {
  getPage: () => Promise<number | null>;
  savePage: (page: number) => Promise<number>;
};

export type ExternalPdfOpenOptions = {
  documentKey?: string;
  readingMemory?: ExternalPdfReadingMemory;
};

const activeSurfaces = new Set<ExternalPdfSurface>();
let activePreview: ExternalPdfPreviewPopover | null = null;

function statusMessage(status: Exclude<ExternalPdfLoadResult["status"], "ready">): string {
  switch (status) {
    case "permission": return t("externalResearch.permission");
    case "denied": return t("externalResearch.denied");
    case "unavailable": return t("externalResearch.unavailable");
    case "empty": return t("externalResearch.pdfEmpty");
    default: return t("externalResearch.failed");
  }
}

function bookmarkTooltip(savedPage: number | null): string {
  return savedPage
    ? t("externalResearch.rememberPageWithCurrent", { page: String(savedPage) })
    : t("externalResearch.rememberPage");
}

async function promptAndSaveReadingPage(
  app: App,
  name: string,
  currentSaved: number | null,
  memory: ExternalPdfReadingMemory,
): Promise<number | null> {
  let raw = await promptText(
    app,
    t("externalResearch.rememberPagePrompt", { name }),
    String(currentSaved ?? 1),
  );
  while (raw !== null && validExternalPdfPage(raw) === null) {
    new Notice(t("externalResearch.invalidPage"));
    raw = await promptText(app, t("externalResearch.rememberPagePrompt", { name }), raw);
  }
  if (raw === null) return null;
  const page = validExternalPdfPage(raw);
  if (page === null) return null;
  const saved = await memory.savePage(page);
  new Notice(t("externalResearch.pageSaved", { page: String(saved) }));
  return saved;
}

/**
 * Manages a single `<embed type="application/pdf">` backed by a temporary Blob URL.
 * Revokes the Blob URL whenever the surface is replaced, closed, or disposed,
 * including when an in-flight load finishes after disposal.
 */
export class ExternalPdfSurface {
  private url: string | null = null;
  private viewer: HTMLElement | null = null;
  private savedPage: number | null = null;
  private disposed = false;
  private generation = 0;

  constructor(private readonly container: HTMLElement) {
    activeSurfaces.add(this);
  }

  getSavedPage(): number | null {
    return this.savedPage;
  }

  hasViewer(): boolean {
    return !!this.viewer && !this.disposed;
  }

  setSavedPage(page: number | null): void {
    this.savedPage = page;
  }

  async mount(
    name: string,
    load: ExternalPdfLoader,
    readingMemory?: ExternalPdfReadingMemory,
    onSavedPage?: (page: number | null) => void,
  ): Promise<void> {
    if (this.disposed) return;
    const token = ++this.generation;
    this.releaseViewer();
    this.container.empty();
    this.container.addClass("feuillets-external-pdf-surface");
    const statusEl = this.container.createDiv({
      cls: "feuillets-external-pdf-status",
      text: t("externalResearch.pdfLoading"),
    });

    const [result, restoredPage] = await Promise.all([
      load().catch((): ExternalPdfLoadResult => ({ status: "error" })),
      readingMemory ? readingMemory.getPage().catch(() => null) : Promise.resolve(null),
    ]);

    if (this.disposed || token !== this.generation) {
      if (result.status === "ready") URL.revokeObjectURL(result.url);
      return;
    }

    this.savedPage = restoredPage;
    onSavedPage?.(restoredPage);

    if (result.status !== "ready") {
      statusEl.setText(statusMessage(result.status));
      return;
    }

    statusEl.remove();
    this.url = result.url;
    const src = restoredPage ? `${result.url}#page=${restoredPage}` : result.url;
    const embed = this.container.createEl("embed", {
      cls: "feuillets-external-pdf-embed",
      attr: { type: "application/pdf", title: name, src },
    });
    this.viewer = embed;
  }

  private releaseViewer(): void {
    if (this.viewer) {
      this.viewer.removeAttribute("src");
      this.viewer.remove();
      this.viewer = null;
    }
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.url = null;
    }
  }

  dispose(): void {
    this.disposed = true;
    this.generation++;
    this.releaseViewer();
    this.container.empty();
    activeSurfaces.delete(this);
  }
}

/**
 * Floating preview popover for external PDFs triggered from the Research eye button.
 * Mirrors Obsidian's native Page Preview geometry without faking a TFile or hijacking hover-link.
 */
export class ExternalPdfPreviewPopover {
  private readonly doc: Document;
  private readonly win: Window;
  private readonly rootEl: HTMLElement;
  private readonly surface: ExternalPdfSurface;
  private readonly onPointerDown: (event: MouseEvent) => void;
  private readonly onKeyDown: (event: KeyboardEvent) => void;
  private closed = false;

  constructor(
    readonly anchor: HTMLElement,
    readonly key: string,
    name: string,
    load: ExternalPdfLoader,
    app?: App,
    readingMemory?: ExternalPdfReadingMemory,
    private readonly anchorPoint?: { x: number; y: number } | null,
  ) {
    this.doc = anchor.ownerDocument;
    this.win = this.doc.defaultView ?? window;
    this.rootEl = this.doc.body.createDiv({
      cls: "feuillets-external-pdf-popover",
      attr: { role: "dialog", "aria-label": name },
    });

    const head = this.rootEl.createDiv({ cls: "feuillets-external-pdf-popover-head" });
    head.createSpan({ cls: "feuillets-external-pdf-popover-title", text: name, attr: { title: name } });
    let bookmarkBtn: HTMLElement | null = null;
    if (app && readingMemory) {
      bookmarkBtn = head.createEl("button", {
        cls: "clickable-icon feuillets-external-pdf-popover-bookmark",
        attr: { type: "button", "aria-label": bookmarkTooltip(null) },
      });
      setIcon(bookmarkBtn, "bookmark");
      setTooltip(bookmarkBtn, bookmarkTooltip(null));
      bookmarkBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        void promptAndSaveReadingPage(app, name, this.surface.getSavedPage(), readingMemory).then((saved) => {
          if (saved !== null && !this.closed) {
            this.surface.setSavedPage(saved);
            if (bookmarkBtn) {
              const tip = bookmarkTooltip(saved);
              bookmarkBtn.setAttr("aria-label", tip);
              setTooltip(bookmarkBtn, tip);
            }
          }
        }).catch(() => new Notice(t("externalResearch.failed")));
      });
    }
    const closeBtn = head.createEl("button", {
      cls: "clickable-icon feuillets-external-pdf-popover-close",
      attr: { type: "button", "aria-label": t("modal.close") },
    });
    setIcon(closeBtn, "x");
    setTooltip(closeBtn, t("modal.close"));
    closeBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      this.close();
    });

    const body = this.rootEl.createDiv({ cls: "feuillets-external-pdf-popover-body" });
    this.surface = new ExternalPdfSurface(body);
    this.position();

    this.onPointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (!target || this.rootEl.contains(target)) return;
      if (!this.anchorPoint && this.anchor.contains(target)) return;
      this.close();
    };
    this.onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") this.close();
    };
    this.doc.addEventListener("mousedown", this.onPointerDown, true);
    this.doc.addEventListener("keydown", this.onKeyDown, true);

    void this.surface.mount(name, load, readingMemory, (restored) => {
      if (bookmarkBtn && !this.closed) {
        const tip = bookmarkTooltip(restored);
        bookmarkBtn.setAttr("aria-label", tip);
        setTooltip(bookmarkBtn, tip);
      }
    });
  }

  private position(): void {
    const margin = 16;
    const gap = 10;
    const vw = this.win.innerWidth || 1200;
    const vh = this.win.innerHeight || 800;
    const width = Math.min(820, Math.max(320, vw - margin * 2));
    const height = Math.min(Math.round(vh * 0.8), 800, Math.max(260, vh - margin * 2));
    const rect = this.anchorPoint
      ? { left: this.anchorPoint.x, right: this.anchorPoint.x, top: this.anchorPoint.y, bottom: this.anchorPoint.y }
      : this.anchor.getBoundingClientRect();

    let left = rect.left - width - gap;
    if (left < margin) {
      const rightCandidate = rect.right + gap;
      left = rightCandidate + width <= vw - margin ? rightCandidate : Math.max(margin, vw - width - margin);
    }
    const top = Math.min(Math.max(margin, rect.top - 32), Math.max(margin, vh - height - margin));
    this.rootEl.setCssProps({
      left: `${Math.round(left)}px`,
      top: `${Math.round(top)}px`,
      width: `${Math.round(width)}px`,
      height: `${Math.round(height)}px`,
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.doc.removeEventListener("mousedown", this.onPointerDown, true);
    this.doc.removeEventListener("keydown", this.onKeyDown, true);
    this.surface.dispose();
    this.rootEl.remove();
    if (activePreview === this) activePreview = null;
  }
}

export function toggleExternalPdfPreview(
  anchor: HTMLElement,
  key: string,
  name: string,
  load: ExternalPdfLoader,
  app?: App,
  readingMemory?: ExternalPdfReadingMemory,
  anchorPoint?: { x: number; y: number } | null,
): ExternalPdfPreviewPopover | null {
  if (activePreview) {
    const same = !anchorPoint && activePreview.key === key && activePreview.anchor === anchor;
    activePreview.close();
    if (same) return null;
  }
  activePreview = new ExternalPdfPreviewPopover(anchor, key, name, load, app, readingMemory, anchorPoint);
  return activePreview;
}

export function closeExternalPdfPreview(): void {
  activePreview?.close();
}

/** True Obsidian ItemView displaying an external PDF side-by-side via Chromium's native PDF embed. */
export class ExternalPdfView extends ItemView {
  private documentName = "";
  private documentKey = "";
  private readingMemory: ExternalPdfReadingMemory | undefined;
  private surface: ExternalPdfSurface | null = null;
  private bookmarkActionEl: HTMLElement | null = null;

  constructor(leaf: WorkspaceLeaf) {
    super(leaf);
  }

  getViewType(): string {
    return VIEW_EXTERNAL_PDF;
  }

  getDisplayText(): string {
    return this.documentName || t("externalResearch.pdfViewTitle");
  }

  getIcon(): string {
    return "file-text";
  }

  getDocumentKey(): string {
    return this.documentKey;
  }

  hasLoadedDocument(): boolean {
    return !!this.surface?.hasViewer();
  }

  getState(): Record<string, unknown> {
    const state: Record<string, unknown> = {};
    if (this.documentName) state.name = this.documentName;
    if (this.documentKey) state.documentKey = this.documentKey;
    return state;
  }

  async setState(state: unknown, result: ViewStateResult): Promise<void> {
    if (state && typeof state === "object") {
      const record = state as { name?: unknown; documentKey?: unknown };
      if (typeof record.name === "string") this.documentName = record.name;
      if (typeof record.documentKey === "string") this.documentKey = record.documentKey;
    }
    await super.setState(state, result);
  }

  async onOpen(): Promise<void> {
    this.contentEl.empty();
    this.contentEl.addClass("feuillets-external-pdf-view");
    this.contentEl.createDiv({
      cls: "feuillets-external-pdf-status",
      text: t("externalResearch.pdfRestored"),
    });
  }

  private ensureBookmarkAction(): void {
    if (this.bookmarkActionEl || !this.readingMemory) return;
    if (typeof this.addAction !== "function") return;
    this.bookmarkActionEl = this.addAction("bookmark", bookmarkTooltip(null), () => {
      if (!this.readingMemory || !this.surface) return;
      void promptAndSaveReadingPage(this.app, this.documentName, this.surface.getSavedPage(), this.readingMemory)
        .then((saved) => {
          if (saved !== null && this.surface) {
            this.surface.setSavedPage(saved);
            this.updateBookmarkTooltip(saved);
          }
        })
        .catch(() => new Notice(t("externalResearch.failed")));
    });
  }

  private updateBookmarkTooltip(page: number | null): void {
    if (!this.bookmarkActionEl) return;
    const tip = bookmarkTooltip(page);
    this.bookmarkActionEl.setAttr("aria-label", tip);
    setTooltip(this.bookmarkActionEl, tip);
  }

  async setDocument(
    name: string,
    load: ExternalPdfLoader,
    options?: ExternalPdfOpenOptions,
  ): Promise<void> {
    this.documentName = name;
    this.documentKey = options?.documentKey ?? "";
    this.readingMemory = options?.readingMemory;
    this.ensureBookmarkAction();
    this.surface?.dispose();
    this.contentEl.empty();
    this.contentEl.addClass("feuillets-external-pdf-view");
    this.surface = new ExternalPdfSurface(this.contentEl);
    await this.surface.mount(name, load, this.readingMemory, (restored) => {
      this.updateBookmarkTooltip(restored);
    });
  }

  async onClose(): Promise<void> {
    this.surface?.dispose();
    this.surface = null;
    this.readingMemory = undefined;
    this.contentEl.empty();
  }
}

/** Open an external PDF in an adjacent vertical split pane while preserving the active sheet. */
export async function openExternalPdfSideBySide(
  app: App,
  name: string,
  load: ExternalPdfLoader,
  options?: ExternalPdfOpenOptions,
): Promise<ExternalPdfView | null> {
  const leaf = app.workspace.getLeaf("split", "vertical");
  try {
    await leaf.setViewState({
      type: VIEW_EXTERNAL_PDF,
      active: true,
      state: { name, documentKey: options?.documentKey ?? "" },
    });
    if (!(leaf.view instanceof ExternalPdfView)) {
      leaf.detach();
      return null;
    }
    await leaf.view.setDocument(name, load, options);
    return leaf.view;
  } catch (error) {
    leaf.detach();
    throw error;
  }
}

export type ExternalPdfActiveReadingOptions = {
  name: string;
  documentKey: string;
  load: ExternalPdfLoader;
  readingMemory?: ExternalPdfReadingMemory;
  sheet: TFile;
  sheetLeaf?: WorkspaceLeaf;
};

async function openPdfWithSourceSheetLayout(
  app: App,
  params: {
    existingPdfLeaf: WorkspaceLeaf | undefined;
    sheet: TFile;
    sheetLeaf?: WorkspaceLeaf;
    openPdfInLeaf: (pdfLeaf: WorkspaceLeaf, reused: boolean) => Promise<boolean>;
  },
): Promise<{ pdfLeaf: WorkspaceLeaf; sheetLeaf: WorkspaceLeaf } | null> {
  const { existingPdfLeaf, sheet, openPdfInLeaf } = params;
  const existingSheetLeaf = params.sheetLeaf ?? app.workspace.getLeavesOfType("markdown")
    .find((leaf) => (leaf.view as { file?: TFile | null })?.file?.path === sheet.path);

  let pdfLeaf: WorkspaceLeaf;
  let sheetLeaf: WorkspaceLeaf;
  let createdPdfLeaf = false;
  let createdSheetLeaf = false;

  if (existingPdfLeaf && existingSheetLeaf) {
    pdfLeaf = existingPdfLeaf;
    sheetLeaf = existingSheetLeaf;
  } else if (existingPdfLeaf) {
    pdfLeaf = existingPdfLeaf;
    sheetLeaf = app.workspace.createLeafBySplit(pdfLeaf, "vertical", false);
    createdSheetLeaf = true;
  } else if (existingSheetLeaf) {
    sheetLeaf = existingSheetLeaf;
    pdfLeaf = app.workspace.createLeafBySplit(sheetLeaf, "vertical", true);
    createdPdfLeaf = true;
  } else {
    const emptyLeaf = app.workspace.getLeavesOfType("empty")[0];
    pdfLeaf = emptyLeaf ?? app.workspace.getLeaf("tab");
    createdPdfLeaf = !emptyLeaf;
    sheetLeaf = app.workspace.createLeafBySplit(pdfLeaf, "vertical", false);
    createdSheetLeaf = true;
  }

  try {
    const pdfOk = await openPdfInLeaf(pdfLeaf, !!existingPdfLeaf);
    if (!pdfOk) {
      if (createdPdfLeaf) pdfLeaf.detach();
      if (createdSheetLeaf) sheetLeaf.detach();
      return null;
    }
    if (!existingSheetLeaf) {
      await sheetLeaf.openFile(sheet, { active: true, state: { mode: "source" } });
    }
    app.workspace.setActiveLeaf(sheetLeaf, { focus: true });
    if (sheetLeaf.view instanceof MarkdownView && sheetLeaf.view.editor) {
      sheetLeaf.view.editor.focus();
    }
    return { pdfLeaf, sheetLeaf };
  } catch (error) {
    if (createdPdfLeaf) pdfLeaf.detach();
    if (createdSheetLeaf) sheetLeaf.detach();
    throw error;
  }
}

/**
 * Active Reading (Umberto Eco method): opens the external PDF on the left
 * and its editable Source sheet on the right, reusing existing panes whenever
 * possible without overwriting an unrelated document currently being edited.
 * Focuses the editable Source sheet.
 */
export async function openExternalPdfActiveReading(
  app: App,
  options: ExternalPdfActiveReadingOptions,
): Promise<{ pdfLeaf: WorkspaceLeaf; sheetLeaf: WorkspaceLeaf } | null> {
  const { name, documentKey, load, readingMemory, sheet, sheetLeaf } = options;
  const existingPdfLeaf = app.workspace.getLeavesOfType(VIEW_EXTERNAL_PDF)
    .find((leaf) => leaf.view instanceof ExternalPdfView && leaf.view.getDocumentKey() === documentKey);
  return openPdfWithSourceSheetLayout(app, {
    existingPdfLeaf,
    sheet,
    sheetLeaf,
    openPdfInLeaf: async (pdfLeaf, reused) => {
      if (!reused) {
        await pdfLeaf.setViewState({
          type: VIEW_EXTERNAL_PDF,
          active: false,
          state: { name, documentKey },
        });
      }
      if (!(pdfLeaf.view instanceof ExternalPdfView)) return false;
      if (!reused || !pdfLeaf.view.hasLoadedDocument()) {
        await pdfLeaf.view.setDocument(name, load, { documentKey, readingMemory });
      }
      return true;
    },
  });
}

export type VaultPdfActiveReadingOptions = {
  pdfFile: TFile;
  sheet: TFile;
  sheetLeaf?: WorkspaceLeaf;
  subpath?: string;
};

/**
 * Active Reading for internal vault PDFs: uses exclusively Obsidian's native PDF viewer
 * (never ExternalPdfView or Blob URLs) on the left and the editable Source sheet on the right,
 * reusing existing panes without overwriting unrelated edited documents.
 */
export async function openVaultPdfActiveReading(
  app: App,
  options: VaultPdfActiveReadingOptions,
): Promise<{ pdfLeaf: WorkspaceLeaf; sheetLeaf: WorkspaceLeaf } | null> {
  const { pdfFile, sheet, sheetLeaf, subpath } = options;
  const existingPdfLeaf = app.workspace.getLeavesOfType("pdf")
    .find((leaf) => (leaf.view as { file?: TFile | null })?.file?.path === pdfFile.path);
  return openPdfWithSourceSheetLayout(app, {
    existingPdfLeaf,
    sheet,
    sheetLeaf,
    openPdfInLeaf: async (pdfLeaf, reused) => {
      if (!reused || subpath) {
        await pdfLeaf.openFile(pdfFile, {
          active: false,
          ...(subpath ? { eState: { subpath } } : {}),
        });
      }
      return true;
    },
  });
}

/**
 * Append a single non-redundant Active Reading action to a context menu for an internal PDF
 * link inside a Source sheet: opens the native PDF viewer on the left while keeping the
 * current Source sheet open and focused on the right.
 */
export function addInternalPdfLinkMenuItem(
  menu: Menu,
  app: App,
  match: InternalPdfLinkMatch,
  options: { sheet: TFile; sheetLeaf?: WorkspaceLeaf },
): boolean {
  if (populatedLinkMenus.has(menu)) return false;
  populatedLinkMenus.add(menu);
  menu.addSeparator();
  menu.addItem((item) => item
    .setTitle(t("externalResearch.openSplit"))
    .setIcon("columns-2")
    .onClick(() => {
      void openVaultPdfActiveReading(app, {
        pdfFile: match.file,
        sheet: options.sheet,
        sheetLeaf: options.sheetLeaf,
        subpath: match.subpath || undefined,
      }).catch(() => new Notice(t("externalResearch.failed")));
    }));
  return true;
}

/**
 * Append context menu items for an external PDF link found in a Source sheet,
 * preserving Obsidian's native menu and reusing ExternalResearch resolution,
 * permissions, ExternalPdfSurface, ExternalPdfView, and reading position memory.
 */
export function addExternalPdfLinkMenuItems(
  menu: Menu,
  app: App,
  service: ExternalResearch,
  link: ExternalPdfLinkMatch,
  options: {
    sheet: TFile;
    sheetLeaf?: WorkspaceLeaf;
    anchorEl?: HTMLElement | null;
    anchorPoint?: { x: number; y: number } | null;
  },
): boolean {
  if (populatedLinkMenus.has(menu)) return false;
  populatedLinkMenus.add(menu);

  const loadPdf: ExternalPdfLoader = async () => {
    const localPath = pathFromExternalUrl(link.url);
    if (!localPath) return { status: "unavailable" };
    const reference = await service.matchPath(localPath, "file");
    if (!reference) return { status: "unavailable" };
    const root = await service.getRoot(reference.rootId);
    const resolved = await service.resolveFileHandle(root, reference, true);
    if (resolved.state !== "ready") return { status: resolved.state };
    try {
      const { url: blobUrl, size } = await createExternalPdfBlobUrl(resolved.handle);
      return { status: "ready", url: blobUrl, size };
    } catch (error) {
      if (error instanceof Error && error.message === "EMPTY_PDF") return { status: "empty" };
      if (error instanceof DOMException && error.name === "NotAllowedError") return { status: "permission" };
      if (error instanceof DOMException && error.name === "NotFoundError") return { status: "unavailable" };
      return { status: "error" };
    }
  };

  const readingMemory: ExternalPdfReadingMemory = {
    getPage: () => service.getReadingPage(link.url),
    savePage: (page) => service.saveReadingPage(link.url, page),
  };

  const runAction = (fn: () => void | Promise<void>) => {
    void Promise.resolve().then(fn).catch((error: unknown) => {
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        new Notice(t("externalResearch.failed"));
      }
    });
  };

  menu.addSeparator();
  menu.addItem((item) => item
    .setTitle(t("externalResearch.open"))
    .setIcon("external-link")
    .onClick(() => runAction(() => { window.open(link.url, "_blank"); })));
  menu.addItem((item) => item
    .setTitle(t("externalResearch.preview"))
    .setIcon("eye")
    .onClick(() => runAction(() => {
      const anchor = options.anchorEl ?? document.body;
      toggleExternalPdfPreview(anchor, link.url, link.name, loadPdf, app, readingMemory, options.anchorPoint);
    })));
  menu.addItem((item) => item
    .setTitle(t("externalResearch.openSplit"))
    .setIcon("columns-2")
    .onClick(() => runAction(async () => {
      await openExternalPdfActiveReading(app, {
        name: link.name,
        documentKey: link.url,
        load: loadPdf,
        readingMemory,
        sheet: options.sheet,
        sheetLeaf: options.sheetLeaf,
      });
    })));
  menu.addItem((item) => item
    .setTitle(t("externalResearch.copy"))
    .setIcon("copy")
    .onClick(() => runAction(() => navigator.clipboard.writeText(link.markdown))));
  return true;
}

/** Revoke all active Blob URLs and close floating previews on plugin unload. */
export function disposeAllExternalPdfResources(): void {
  closeExternalPdfPreview();
  for (const surface of [...activeSurfaces]) surface.dispose();
}
