import { FuzzySuggestModal, Menu, Notice, TFile, TFolder, setIcon, setTooltip, type App, type Editor } from "obsidian";
import { t } from "../i18n/index.js";
import {
  associateExternal, canonicalExternalUrl, createExternalPdfBlobUrl, detachExternal, externalAssociations, externalFileUrl,
  externalMarkdownLink, externalName, externalPathMatches, externalReferenceKey, isExternalPdfName, listExternalRootAssociations,
  parseDropPathCandidate, referenceForRoot, removeExternalRootAssociations,
  type ExternalResearch, type ExternalReference, type ExternalRoot, type ExternalSelection,
  type ExternalState, type ExternalWindow,
} from "../services/external-research.js";
import {
  openExternalPdfActiveReading, openExternalPdfSideBySide, toggleExternalPdfPreview,
  type ExternalPdfLoadResult, type ExternalPdfLoader, type ExternalPdfReadingMemory,
} from "./external-pdf-viewer.js";
import {
  createExternalSourceSheet, externalSheetContent, externalSourceFolders, externalSourcesDestination, findExternalSourceSheets, isExternalSourceSheet,
} from "../services/external-research-sheets.js";
import { researchExtensionLabel, researchFileExtensionIcon } from "../services/research.js";
import { ConfirmModal, promptText } from "../ui/basic-modals.js";
import { foldAccents } from "../utils/core.js";
import { openFileActivating, renderCollapsibleHead } from "../utils/dom.js";
import type { CitationInsertionEditor } from "../services/citation-insertion.js";
import type FeuilletsPlugin from "../main.js";

type Owner = TFolder | TFile;
type Context = { project: TFolder; target: Owner; owners?: readonly string[]; sourceTarget?: string };
type BrowseContext = Context & { refresh: () => void; associationsChanged?: () => void; reveal?: (file: TFile) => Promise<void> };
type Entry = { reference: ExternalReference; root?: ExternalRoot; owner?: string; associations?: { owner: string; reference: ExternalReference }[] };

const keys = {
  actions: "shared.research.folderActions",
  permission: "externalResearch.permission",
  denied: "externalResearch.denied",
  unavailable: "externalResearch.unavailable",
} as const;

function canInsertLink(editor: CitationInsertionEditor): editor is CitationInsertionEditor & Pick<Editor, "replaceSelection"> {
  return "replaceSelection" in editor && typeof editor.replaceSelection === "function";
}

class ExternalReadingSheetPickerModal extends FuzzySuggestModal<TFile> {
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

export class ExternalResearchPanel {
  private roots: ExternalRoot[] = [];
  private preview?: { context: Context; reference: ExternalReference };
  private recentSheet?: { project: TFolder; file: TFile };
  private redraw?: () => void;
  private drawGeneration = 0;
  private readonly app: App;

  constructor(private readonly plugin: FeuilletsPlugin, private readonly service: ExternalResearch) {
    this.app = plugin.app;
  }

  private notifyFailure(error: unknown): void {
    if (!(error instanceof DOMException && error.name === "AbortError")) new Notice(t("externalResearch.failed"));
  }

  private action(menu: Menu, title: string, icon: string, run: () => void | Promise<void>): void {
    menu.addItem((item) => item.setTitle(title).setIcon(icon).onClick(() => {
      void (async () => { await run(); })().catch((error: unknown) => this.notifyFailure(error));
    }));
  }

  private canAssociate(context: Context): boolean {
    const { project, target } = context;
    return (target.path === project.path || target.path.startsWith(`${project.path}/`))
      && this.app.vault.getAbstractFileByPath(project.path) === project
      && this.app.vault.getAbstractFileByPath(target.path) === target;
  }

  private async associate(context: Context, reference: ExternalReference): Promise<void> {
    if (!this.canAssociate(context)) return;
    if (associateExternal(this.plugin.projectMetaFor(context.project), context.target.path, reference)) {
      await this.plugin.saveSettings();
    }
  }

  private async remember(
    handle: ExternalSelection, relocation?: { reference: ExternalReference; root?: ExternalRoot }, suggestedPath?: string,
  ): Promise<ExternalReference | null> {
    if (!relocation) {
      const match = await this.service.match(handle);
      if (match) return match;
      const resolvedSuggested = suggestedPath ? parseDropPathCandidate(suggestedPath, handle.name) : null;
      if (resolvedSuggested && externalPathMatches(resolvedSuggested, handle.name)) {
        const byPath = await this.service.matchPath(resolvedSuggested, handle.kind);
        if (byPath) return byPath;
        const saved = await this.service.saveRoot({ id: crypto.randomUUID(), path: resolvedSuggested, handle });
        this.roots = await this.service.listRoots();
        return saved;
      }
      const ancestorPath = await this.service.resolveAncestorPath(handle);
      if (ancestorPath && externalPathMatches(ancestorPath, handle.name)) {
        const saved = await this.service.saveRoot({ id: crypto.randomUUID(), path: ancestorPath, handle });
        this.roots = await this.service.listRoots();
        return saved;
      }
    }
    const original = relocation?.root;
    const resolvedInitial = suggestedPath ? parseDropPathCandidate(suggestedPath, handle.name) : null;
    const initial = resolvedInitial && externalPathMatches(resolvedInitial, handle.name)
      ? resolvedInitial
      : original && original.path.includes("\\") ? externalFileUrl(original.path, [], true) ?? "" : original?.path ?? "";
    let path = await promptText(this.app, t("externalResearch.path", { name: handle.name }), initial);
    while (path !== null && !externalPathMatches(path, handle.name)) {
      new Notice(t("externalResearch.invalidPath", { name: handle.name }));
      path = await promptText(this.app, t("externalResearch.path", { name: handle.name }), path);
    }
    if (path === null) return null;
    const saved = await this.service.saveRoot({ id: relocation?.reference.rootId ?? crypto.randomUUID(), path, handle });
    this.roots = await this.service.listRoots();
    return saved;
  }

  async refreshRoots(): Promise<ExternalRoot[]> {
    try {
      this.roots = await this.service.listRoots();
    } catch {
      // Preserve last known roots when storage is temporarily unavailable.
    }
    return this.roots;
  }

  getRoots(): readonly ExternalRoot[] {
    return this.roots;
  }

  private rootLabel(root: ExternalRoot): string {
    return this.roots.some((other) => other.id !== root.id && other.handle.name === root.handle.name)
      ? root.path : root.handle.name;
  }

  addForgetRootActions(menu: Menu, refresh: () => void): void {
    for (const root of this.roots) {
      const icon = root.handle.kind === "directory" ? "folder-x" : "file-x";
      this.action(menu, this.rootLabel(root), icon, () => this.forgetRoot(root, refresh));
    }
  }

  async forgetRoot(root: ExternalRoot, refresh: () => void): Promise<void> {
    const associations = listExternalRootAssociations(this.plugin.settings, root.id);
    const performForget = async () => {
      const removed = removeExternalRootAssociations(this.plugin.settings, root.id);
      const collapsedPrefix = `external-research:[${JSON.stringify(root.id)},`;
      let collapsedChanged = false;
      for (const key of Object.keys(this.plugin.settings.collapsed ?? {})) {
        if (!key.startsWith(collapsedPrefix)) continue;
        delete this.plugin.settings.collapsed[key];
        collapsedChanged = true;
      }
      await this.service.deleteRoot(root.id);
      this.roots = await this.service.listRoots();
      if (this.preview?.reference.rootId === root.id) this.preview = undefined;
      if (removed > 0 || collapsedChanged) await this.plugin.saveSettings();
      refresh();
      new Notice(t("externalResearch.forgottenNotice", { name: root.handle.name }));
    };
    if (associations.length > 0) {
      const uniqueOwners = [...new Set(associations.map(({ owner }) => owner.slice(owner.lastIndexOf("/") + 1) || owner))];
      const ownersLabel = uniqueOwners.length > 5
        ? `${uniqueOwners.slice(0, 5).join(", ")}…`
        : uniqueOwners.join(", ");
      new ConfirmModal(
        this.app,
        t("externalResearch.forgetConfirmTitle", { name: root.handle.name }),
        t("externalResearch.forgetConfirmMessage", { count: String(associations.length), owners: ownersLabel }),
        t("externalResearch.forgetConfirmAction"),
        performForget,
      ).open();
      return;
    }
    await performForget();
  }

  private pick(kind: ExternalReference["kind"], startIn?: FileSystemHandle): Promise<ExternalSelection | undefined> {
    const host = window as ExternalWindow;
    return kind === "directory"
      ? host.showDirectoryPicker?.({ mode: "read", startIn }) ?? Promise.resolve(undefined)
      : host.showOpenFilePicker?.({ multiple: false, startIn }).then(([file]) => file) ?? Promise.resolve(undefined);
  }

  private async pickAssociation(context: Context, kind: ExternalReference["kind"], refresh: () => void): Promise<void> {
    const handle = await this.pick(kind);
    if (!handle || !this.canAssociate(context)) return;
    const reference = await this.remember(handle);
    if (!reference) return;
    await this.associate(context, reference);
    refresh();
  }

  addAssociationActions(menu: Menu, context: Context, refresh: () => void, browse?: (root: ExternalRoot) => void): void {
    if (!this.canAssociate(context)) return;
    this.action(menu, t("externalResearch.addFolder"), "folder-plus", () => this.pickAssociation(context, "directory", refresh));
    if ((window as ExternalWindow).showOpenFilePicker) {
      this.action(menu, t("externalResearch.addFile"), "file-plus", () => this.pickAssociation(context, "file", refresh));
    }
    for (const root of this.roots) {
      if (!browse || root.handle.kind !== "directory") continue;
      this.action(menu, t("externalResearch.browse", { name: this.rootLabel(root) }), "folder-open", () => browse(root));
    }
  }

  bindDrop(body: HTMLElement, context: BrowseContext): void {
    const accepts = (event: DragEvent) => Array.from(event.dataTransfer?.items ?? []).some((item) =>
      item.kind === "file" && "getAsFileSystemHandle" in item);
    body.addEventListener("dragover", (event) => {
      if (!accepts(event)) return;
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true });
    body.addEventListener("drop", (event) => {
      if (!accepts(event)) return;
      event.preventDefault();
      event.stopPropagation();
      // The drop data store is readable only during this handler.
      const handles = Array.from(event.dataTransfer?.items ?? [])
        .filter((item) => item.kind === "file")
        .map((item) => (item as DataTransferItem & {
          getAsFileSystemHandle(): Promise<ExternalSelection | null>;
        }).getAsFileSystemHandle());
      const uris = (event.dataTransfer?.getData("text/uri-list") ?? "")
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("#"))
        .map((line) => parseDropPathCandidate(line))
        .filter((line): line is string => !!line);
      const text = (event.dataTransfer?.getData("text/plain") ?? "").trim();
      // A URI list can also describe a dropped web link. Require genuine file items and
      // unambiguous path candidates matching the dropped handle count.
      const suggestedFor = (index: number): string | undefined => {
        if (!event.isTrusted) return undefined;
        if (uris.length === handles.length && uris[index]) return uris[index];
        if (handles.length === 1 && text && !/[\r\n]/.test(text)) return text;
        return undefined;
      };
      void (async () => {
        const resolvedHandles = await Promise.all(handles);
        for (const [index, handle] of resolvedHandles.entries()) {
          if (!handle || !this.canAssociate(context)) continue;
          const reference = await this.remember(handle, undefined, suggestedFor(index));
          if (reference) await this.associate(context, reference);
        }
        (context.associationsChanged ?? context.refresh)();
      })().catch((error: unknown) => this.notifyFailure(error));
    }, { capture: true });
  }

  mount(body: HTMLElement, context: Context, isCurrent: () => boolean, onReady?: () => void, reveal?: (file: TFile) => Promise<void>, dropTarget: HTMLElement | null = body, associationsChanged?: () => void): () => void {
    const refresh = () => {
      if (isCurrent()) this.redraw?.();
      else this.plugin.renderAllViews(true);
    };
    if (dropTarget) this.bindDrop(dropTarget, { ...context, refresh, associationsChanged });
    if (this.preview && (this.preview.context.project !== context.project || this.preview.context.target !== context.target)) {
      this.preview = undefined;
    }
    const mount = body.createDiv({ cls: "feuillets-external-resources" });
    let firstDraw = true;
    this.redraw = () => {
      const initial = firstDraw;
      firstDraw = false;
      const generation = ++this.drawGeneration;
      const current = () => isCurrent() && generation === this.drawGeneration;
      const focus = mount.contains(mount.ownerDocument.activeElement)
        ? (mount.ownerDocument.activeElement as HTMLElement).dataset.externalFocus : undefined;
      const scroll = body.scrollTop;
      void this.render(mount, { ...context, refresh, associationsChanged, reveal: reveal && (async (file) => { if (isCurrent()) await reveal(file); }) }, current).then(() => {
        if (!current()) return;
        if (focus) Array.from(mount.querySelectorAll<HTMLElement>("[data-external-focus]"))
          .find((el) => el.dataset.externalFocus === focus)?.focus({ preventScroll: true });
        body.scrollTop = scroll;
        if (initial) onReady?.();
      }).catch((error: unknown) => this.notifyFailure(error));
    };
    this.redraw();
    return refresh;
  }

  browse(context: Context, root: ExternalRoot, collapseKey?: string): void {
    this.preview = { context, reference: referenceForRoot(root) };
    if (collapseKey) delete this.plugin.settings.collapsed[collapseKey];
    delete this.plugin.settings.collapsed["research:spaces"];
  }

  hasContent(context: Context): boolean {
    const meta = this.plugin.settings.projectMeta[context.project.path];
    return !!externalAssociations(meta, context.project.path, context.target.path, context.owners).length
      || (this.preview?.context.project === context.project && this.preview.context.target === context.target);
  }

  private async render(mount: HTMLElement, context: BrowseContext, current: () => boolean): Promise<void> {
    let roots: ExternalRoot[] = [];
    try {
      roots = await this.service.listRoots();
      this.roots = roots;
    } catch {
      // Keep references visible if local storage is unavailable.
    }
    if (!current()) return;
    mount.empty();
    const meta = this.plugin.settings.projectMeta[context.project.path];
    const references = externalAssociations(meta, context.project.path, context.target.path, context.owners, false);
    if (this.preview) references.push({ reference: this.preview.reference, owner: "" });
    const byId = new Map(roots.map((root) => [root.id, root]));
    const byResource = new Map<string, Entry>();
    for (const { reference, owner } of references) {
      const root = byId.get(reference.rootId);
      const key = this.url(root, reference) ?? externalReferenceKey(reference);
      let entry = byResource.get(key);
      if (!entry) {
        entry = { reference, owner, root, associations: [] };
        byResource.set(key, entry);
      }
      if (owner) entry.associations?.push({ owner, reference });
    }
    const entries = [...byResource.values()];
    const documents = entries.filter(({ reference }) => reference.kind === "file");
    const folders = entries.filter(({ reference }) => reference.kind === "directory");
    if (documents.length) {
      const section = mount.createDiv({ cls: "feuillets-research-section" });
      documents.forEach((entry) => this.fileRow(section, context, entry, current));
    }
    await Promise.all(folders.map((entry) => this.folderRow(mount, context, entry, current, true)));
  }

  filterNames(container: HTMLElement): void {
    const term = foldAccents((this.plugin.settings.researchSearch || "").trim());
    for (const row of Array.from(container.querySelectorAll<HTMLElement>(".feuillets-external-document"))) {
      this.filterDocument(row, term);
    }
  }

  private filterDocument(row: HTMLElement, term = foldAccents((this.plugin.settings.researchSearch || "").trim())): void {
    row.toggleClass("feuillets-external-filtered", !!term && !(row.dataset.search ?? "").includes(term));
  }

  private name(entry: Entry): string {
    return entry.reference.parts.length ? externalName(entry.reference) : entry.root?.handle.name ?? externalName(entry.reference);
  }

  private url(root: ExternalRoot | undefined, reference: ExternalReference): string | null {
    return root ? externalFileUrl(root.path, reference.parts, true) : null;
  }

  private menuButton(
    header: HTMLElement, focusKey: string, fill: (menu: Menu) => void, row: HTMLElement = header,
  ): void {
    const btn = header.createEl("button", {
      cls: "clickable-icon feuillets-research-item-menu-btn",
      attr: { "aria-label": t(keys.actions), title: t(keys.actions), "data-external-focus": focusKey },
    });
    setIcon(btn, "more-horizontal");
    const show = (event: MouseEvent) => {
      event.stopPropagation();
      const menu = new Menu().setUseNativeMenu(false);
      fill(menu);
      menu.onHide(() => {
        if (btn.isConnected && btn.ownerDocument.activeElement === btn.ownerDocument.body) btn.focus({ preventScroll: true });
      });
      if (event.type === "contextmenu") {
        event.preventDefault();
        menu.showAtMouseEvent(event);
      } else {
        const rect = btn.getBoundingClientRect();
        menu.showAtPosition({ x: rect.left, y: rect.bottom }, btn.ownerDocument);
      }
    };
    btn.addEventListener("click", show);
    row.addEventListener("contextmenu", show);
  }

  private addContextActions(menu: Menu, context: BrowseContext, entry: Entry): void {
    const { reference, root, owner } = entry;
    if (owner !== context.target.path && !entry.associations?.some((item) => item.owner === context.target.path) && root) {
      this.action(menu, t("externalResearch.associate", { name: context.target.name }), "link", async () => {
        await this.associate(context, reference);
        if (!owner && this.preview && externalReferenceKey(this.preview.reference) === externalReferenceKey(reference)) this.preview = undefined;
        (context.associationsChanged ?? context.refresh)();
      });
    }
    for (const association of entry.associations ?? (owner ? [{ owner, reference }] : [])) {
      const ownerName = association.owner.slice(association.owner.lastIndexOf("/") + 1);
      const homonym = entry.associations?.some((item) =>
        item.owner !== association.owner && item.owner.endsWith(`/${ownerName}`));
      const parent = association.owner.split("/").slice(-2, -1)[0];
      this.action(menu, t("externalResearch.detach", { name: homonym && parent ? `${ownerName} · ${parent}` : ownerName }), "unlink", async () => {
        const meta = this.plugin.settings.projectMeta[context.project.path];
        if (!meta) return;
        detachExternal(meta, association.owner, association.reference);
        (context.associationsChanged ?? context.refresh)();
        await this.plugin.saveSettings();
      });
    }
    if (owner === "") {
      this.action(menu, t("externalResearch.closeBrowse"), "x", () => {
        this.preview = undefined;
        (context.associationsChanged ?? context.refresh)();
      });
    }
    if (root && owner !== undefined) {
      this.action(menu, t("externalResearch.forget", { name: root.handle.name }), "trash-2", () =>
        this.forgetRoot(root, context.associationsChanged ?? context.refresh));
    }
  }

  private async relocate(entry: Entry, reselect: boolean, update: () => void): Promise<void> {
    const { reference, root } = entry;
    const kind = reference.parts.length ? "directory" : reference.kind;
    const handle = reselect ? await this.pick(kind) : root?.handle;
    if (handle && await this.remember(handle, { reference, root })) update();
  }

  private recoveryActions(menu: Menu, entry: Entry, state: ExternalState, update: () => void): void {
    if (entry.root && (state === "permission" || state === "denied")) {
      const root = entry.root;
      this.action(menu, t("externalResearch.authorize"), "key-round", async () => {
        const next = await this.service.authorize(root);
        update();
        if (next === "unavailable") new Notice(t(keys.unavailable));
      });
    }
    if (entry.root) this.action(menu, t("externalResearch.correct"), "pencil", () => this.relocate(entry, false, update));
    const kind = entry.reference.parts.length ? "directory" : entry.reference.kind;
    if (kind === "directory" || (window as ExternalWindow).showOpenFilePicker) {
      const name = entry.root?.handle.name ?? entry.reference.rootName;
      this.action(menu, t("externalResearch.relocate", { name }), "folder-input", () => this.relocate(entry, true, update));
    }
  }

  private fileRow(parent: HTMLElement, context: BrowseContext, entry: Entry, current: () => boolean): void {
    const { root, reference } = entry;
    const name = this.name(entry);
    const url = canonicalExternalUrl(this.url(root, reference));
    const focusKey = externalReferenceKey(reference);
    const row = parent.createDiv({ cls: "feuillets-research-item feuillets-external-document" });
    row.setAttr("data-search", foldAccents(name));
    this.filterDocument(row);
    const header = row.createDiv({ cls: "feuillets-research-item-header" });
    const extension = name.includes(".") ? name.slice(name.lastIndexOf(".") + 1) : "";
    const format = researchExtensionLabel(extension);
    const icon = header.createSpan({ cls: "feuillets-research-item-icon" });
    const setFormat = (state: ExternalState) => {
      icon.toggleClass("feuillets-research-item-type-badge", !!format && state === "ready");
      if (state !== "ready") setIcon(icon, state === "unavailable" ? "file-question" : "lock");
      else if (format) icon.setText(format);
      else setIcon(icon, researchFileExtensionIcon(extension));
    };
    setFormat(root ? "ready" : "unavailable");

    const label = header.createDiv({ cls: "feuillets-research-item-name", text: name });
    label.setAttrs({ role: "button", tabindex: "0", title: name, "data-external-focus": focusKey });
    let state: ExternalState = root && !entry.owner ? "ready" : "unavailable";
    const setState = (next: ExternalState) => {
      if (!current()) return;
      state = next;
      row.toggleClass("feuillets-external-unavailable", next !== "ready");
      const title = next === "ready" ? name : `${name} · ${t(keys[next])}`;
      label.setAttrs({ title, "aria-label": title });
      setFormat(next);
    };
    const open = () => {
      if (!url || !current()) return;
      if (state === "ready") window.open(url, "_blank");
      void this.service.documentState(root, reference).then(setState);
    };
    if (entry.owner) void this.service.documentState(root, reference).then(setState);
    label.addEventListener("click", open);
    this.keyboardActivate(label, open);

    const isPdf = isExternalPdfName(name);
    const documentKey = url ?? focusKey;
    const readingMemory: ExternalPdfReadingMemory | undefined = isPdf && root ? {
      getPage: () => this.service.getReadingPage(documentKey),
      savePage: (page) => this.service.saveReadingPage(documentKey, page, root.id),
    } : undefined;
    const loadPdf = async (): Promise<ExternalPdfLoadResult> => {
      const resolved = await this.service.resolveFileHandle(root, reference, true);
      setState(resolved.state);
      if (resolved.state !== "ready") return { status: resolved.state };
      try {
        const { url: blobUrl, size } = await createExternalPdfBlobUrl(resolved.handle);
        return { status: "ready", url: blobUrl, size };
      } catch (error) {
        if (error instanceof Error && error.message === "EMPTY_PDF") return { status: "empty" };
        if (error instanceof DOMException && error.name === "NotAllowedError") {
          setState("permission");
          return { status: "permission" };
        }
        if (error instanceof DOMException && error.name === "NotFoundError") {
          setState("unavailable");
          return { status: "unavailable" };
        }
        return { status: "error" };
      }
    };
    if (isPdf && root) {
      const previewBtn = header.createEl("button", {
        cls: "clickable-icon feuillets-research-item-eye",
        attr: { type: "button", "data-external-focus": `${focusKey}:preview` },
      });
      setIcon(previewBtn, "eye");
      setTooltip(previewBtn, t("shared.previewTooltip"));
      previewBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        toggleExternalPdfPreview(previewBtn, focusKey, name, loadPdf, this.app, readingMemory);
      });
    }

    this.menuButton(header, `${focusKey}:menu`, (menu) => {
      if (url && state === "ready") this.action(menu, t("externalResearch.open"), "external-link", open);
      if (isPdf && root) {
        this.action(menu, t("externalResearch.openSplit"), "columns-2", () =>
          openExternalPdfSideBySide(this.app, name, loadPdf, { documentKey, readingMemory }).then(() => undefined));
        if (url) {
          this.action(menu, t("externalResearch.openActiveReading"), "book-open", () =>
            this.openActiveReading(context, name, url, documentKey, loadPdf, readingMemory));
        }
      }
      if (url) this.addDocumentActions(menu, context, name, url);
      this.addContextActions(menu, context, entry);
      if (entry.owner || state !== "ready") this.recoveryActions(menu, entry, state, context.refresh);
    });
  }

  private sheetLabels(sheets: readonly TFile[]): Map<TFile, string> {
    const titles = sheets.map((sheet) => this.plugin.titleFor(sheet));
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

  private async openActiveReading(
    context: BrowseContext,
    name: string,
    url: string,
    documentKey: string,
    loadPdf: ExternalPdfLoader,
    readingMemory?: ExternalPdfReadingMemory,
  ): Promise<void> {
    const folders = externalSourceFolders(this.app, this.plugin.settings);
    const sheets = findExternalSourceSheets(this.app, url, folders);
    const openWithSheet = async (sheet: TFile) => {
      this.recentSheet = { project: context.project, file: sheet };
      await openExternalPdfActiveReading(this.app, {
        name,
        documentKey,
        load: loadPdf,
        readingMemory,
        sheet,
      });
    };

    if (sheets.length === 1) {
      await openWithSheet(sheets[0]);
      return;
    }

    if (sheets.length > 1) {
      const labels = this.sheetLabels(sheets);
      new ExternalReadingSheetPickerModal(
        this.app,
        sheets,
        labels,
        t("externalResearch.chooseReadingSheet", { name }),
        (chosen) => {
          void openWithSheet(chosen).catch((error: unknown) => this.notifyFailure(error));
        },
      ).open();
      return;
    }

    if (!externalSourcesDestination(this.app, this.plugin.settings, context.project, context.target.path, context.sourceTarget)) {
      new Notice(t("externalResearch.unavailable"));
      return;
    }
    new ConfirmModal(
      this.app,
      t("externalResearch.createReadingSheetTitle"),
      t("externalResearch.createReadingSheetMessage", { name }),
      t("externalResearch.createSheet"),
      async () => {
        if (!this.canAssociate(context)) return;
        const sheet = await createExternalSourceSheet(
          this.app,
          this.plugin.settings,
          context.project,
          context.target.path,
          name,
          url,
          context.sourceTarget,
        );
        new Notice(t("modal.citation.sourceSheetCreatedNotice"));
        await openWithSheet(sheet);
      },
    ).open();
  }

  private addDocumentActions(menu: Menu, context: BrowseContext, name: string, url: string): void {
    const link = externalMarkdownLink(name, url);
    const target = this.plugin.getReferenceCitationTarget();
    if (target && target.file.path.startsWith(`${context.project.path}/`)
      && canInsertLink(target.editor)) {
      this.action(menu, t("externalResearch.insert"), "link", () => {
        const active = this.plugin.getReferenceCitationTarget();
        if (active?.file === target.file && active.editor === target.editor
          && canInsertLink(active.editor)) {
          active.editor.replaceSelection(link);
        }
      });
    }
    this.action(menu, t("externalResearch.copy"), "copy", () => navigator.clipboard.writeText(link));
    const folders = externalSourceFolders(this.app, this.plugin.settings);
    const sheets = findExternalSourceSheets(this.app, url, folders);
    const active = this.app.workspace.getActiveFile();
    const recent = this.recentSheet?.project === context.project ? this.recentSheet.file : null;
    const sheetToLink = active && isExternalSourceSheet(active, folders) ? active : recent;
    if (sheetToLink && isExternalSourceSheet(sheetToLink, folders) && !sheets.includes(sheetToLink)
      && this.app.vault.getAbstractFileByPath(sheetToLink.path) === sheetToLink) {
      this.action(menu, t("externalResearch.linkSheet", { name: this.plugin.titleFor(sheetToLink) }), "link", async () => {
        await this.app.vault.process(sheetToLink, (content) => externalSheetContent(content, name, url));
      });
    }
    const addSheets = (choices: Menu) => {
      const titles = sheets.map((sheet) => this.plugin.titleFor(sheet));
      for (const [index, sheet] of sheets.entries()) {
        const title = titles[index];
        const peers = sheets.filter((other, i) => other !== sheet && titles[i] === title);
        const ancestors = sheet.path.split("/").slice(0, -1).reverse();
        const distinction = ancestors.find((part, depth) =>
          peers.every((other) => other.path.split("/").slice(0, -1).reverse()[depth] !== part));
        const contextName = distinction ?? (peers.some((other) => other.basename === sheet.basename)
          ? String(index + 1) : sheet.basename);
        this.action(choices, peers.length && contextName !== title ? `${title} · ${contextName}` : title, "file-text", async () => {
          this.recentSheet = { project: context.project, file: sheet };
          await openFileActivating(this.app, this.app.workspace.getLeaf(false), sheet);
        });
      }
    };
    if (sheets.length) {
      menu.addSeparator();
      if (sheets.length > 1) menu.addItem((item) => item.setTitle(t("externalResearch.linkedSheets")).setIsLabel(true));
      addSheets(menu);
      menu.addSeparator();
    }
    if (externalSourcesDestination(this.app, this.plugin.settings, context.project, context.target.path, context.sourceTarget)) {
      this.action(menu, t(sheets.length ? "externalResearch.anotherSheet" : "externalResearch.createSheet"), "file-plus", async () => {
        if (!this.canAssociate(context)) return;
        const sheet = await createExternalSourceSheet(this.app, this.plugin.settings, context.project, context.target.path, name, url, context.sourceTarget);
        this.recentSheet = { project: context.project, file: sheet };
        new Notice(t("modal.citation.sourceSheetCreatedNotice"));
        await context.reveal?.(sheet);
      });
    }
  }

  private keyboardActivate(element: HTMLElement, activate: () => void): void {
    element.addEventListener("keydown", (event) => {
      if (event.target !== element || (event.key !== "Enter" && event.key !== " ")) return;
      event.preventDefault();
      activate();
    });
  }

  private folderRow(parent: HTMLElement, context: BrowseContext, entry: Entry, current: () => boolean, section: boolean): Promise<void> {
    const { root, reference } = entry;
    const name = this.name(entry);
    const key = externalReferenceKey(reference);
    const collapseKey = `external-research:${key}`;
    const settings = this.plugin.settings;
    let open = settings.collapsed[collapseKey] === false || (section && entry.owner === "");
    let state: ExternalState = root ? "ready" : "unavailable";
    let generation = 0;
    let row: HTMLElement;
    let head: HTMLElement;
    let label: HTMLElement;
    let chevron: HTMLElement | undefined;
    if (section) {
      const collapsible = renderCollapsibleHead(parent, {
        classes: {
          section: "feuillets-notes-section feuillets-research-section feuillets-external-section",
          head: "feuillets-notes-section-head",
          title: "feuillets-notes-section-title",
          icon: "feuillets-notes-section-icon",
        },
        title: name, icon: "folder-input", collapsed: !open, collapseKey,
        settings, onToggle: () => toggle(), manageCollapse: false,
      });
      row = collapsible.section;
      head = collapsible.head;
      label = collapsible.titleEl;
    } else {
      row = parent.createDiv({ cls: "feuillets-research-item feuillets-research-subfolder" });
      row.setAttr("data-search", foldAccents(name));
      head = row.createDiv({ cls: "feuillets-research-item-header" });
      chevron = head.createSpan({ cls: "feuillets-research-subfolder-chevron" });
      setIcon(head.createSpan({ cls: "feuillets-research-item-icon" }), "folder");
      label = head.createDiv({ cls: "feuillets-research-item-name", text: name });
      head.addEventListener("click", () => toggle());
    }
    label.setAttrs({ tabindex: "0", role: "button", "data-external-focus": key });
    this.keyboardActivate(label, () => toggle());
    const list = row.createDiv({ cls: section ? "feuillets-research-list" : "feuillets-research-nested" });
    const setState = (next: ExternalState) => {
      state = next;
      const title = next === "ready" ? name : `${name} · ${t(keys[next])}`;
      label.setAttr("title", title);
      label.setAttr("aria-label", title);
      row.toggleClass("feuillets-external-unavailable", next !== "ready");
    };
    const update = async () => {
      const token = ++generation;
      const live = () => current() && generation === token;
      const focus = list.contains(list.ownerDocument.activeElement)
        ? (list.ownerDocument.activeElement as HTMLElement).dataset.externalFocus : undefined;
      const scrollBody = row.closest<HTMLElement>(".feuillets-research-body");
      const scrollTop = scrollBody?.scrollTop ?? 0;
      label.setAttr("aria-expanded", String(open));
      if (chevron) setIcon(chevron, open ? "chevron-down" : "chevron-right");
      list.empty();
      if (!open) {
        const next = await this.service.state(root);
        if (!live()) return;
        setState(next);
        if (next !== "ready") showState(list, next);
        return;
      }
      const { state: next, entries } = await this.service.read(root, reference);
      if (!live()) return;
      setState(next);
      if (next !== "ready") showState(list, next);
      else if (!entries?.length) list.createDiv({ cls: "feuillets-research-empty", text: t("shared.research.empty") });
      else {
        let displayed = 0;
        const append = async () => {
          const batch = entries.slice(displayed, displayed + 250);
          const nested: Promise<void>[] = [];
          for (const child of batch) {
            const item = { reference: child, root };
            if (child.kind === "directory") nested.push(this.folderRow(list, context, item, live, false));
            else this.fileRow(list, context, item, live);
          }
          displayed += batch.length;
          if (displayed < entries.length) {
            const more = list.createEl("button", { text: t("externalResearch.more") });
            more.addEventListener("click", () => {
              const previous = more.previousElementSibling;
              more.remove();
              void append();
              const target = previous?.nextElementSibling?.querySelector<HTMLElement>("[data-external-focus]");
              target?.focus({ preventScroll: true });
            });
          }
          await Promise.all(nested);
        };
        await append();
      }
      if (!live()) return;
      if (focus) Array.from(list.querySelectorAll<HTMLElement>("[data-external-focus]"))
        .find((el) => el.dataset.externalFocus === focus)?.focus({ preventScroll: true });
      if (scrollBody && scrollTop) scrollBody.scrollTop = scrollTop;
    };
    const showState = (container: HTMLElement, next: Exclude<ExternalState, "ready">) => {
      container.createDiv({ cls: "feuillets-external-state feuillets-research-empty", text: t(keys[next]) });
    };
    const toggle = () => {
      open = !open;
      if (open) settings.collapsed[collapseKey] = false;
      else delete settings.collapsed[collapseKey];
      void update();
      void this.plugin.saveSettings().catch((error: unknown) => this.notifyFailure(error));
    };
    this.menuButton(head, `${key}:menu`, (menu) => {
      if (root) this.action(menu, t("externalResearch.refresh"), "refresh-cw", () => {
        this.service.invalidate(root.id);
        return update();
      });
      this.recoveryActions(menu, entry, state, context.refresh);
      this.addContextActions(menu, context, entry);
    });
    label.setAttr("title", name);
    return update();
  }
}
