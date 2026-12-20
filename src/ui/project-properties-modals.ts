import { App, Modal, Notice, TFile, TFolder, setIcon } from "obsidian";
import { foldAccents } from "../utils/core.js";
import { openFileActivating } from "../utils/dom.js";
import { buildTagTree, collectFiles, sortTagNodes } from "../utils/tag-tree.js";
import { ConfirmModal } from "./basic-modals.js";
import { t, getLocale } from "../i18n/index.js";
import { editFrontmatter, frontmatterTags, rawFrontmatterOf } from "../services/frontmatter.js";

const STRUCTURAL_TAGS = new Set([
  "personnage", "lieu", "evenement", "codex", "source", "bibliographie", "glossaire",
]);

type ProjectPropertiesPlugin = {
  getProjectFolder(): TFolder | null;
  getResearchRoot(): TFolder | null;
  flattenFiles(folder: TFolder): TFile[];
  shortTitleFor(file: TFile): string;
  tagsOf(file: TFile): string[];
};

/* Fichiers du projet + du dossier Recherche — même périmètre que l'ancien
   onglet Propriétés (properties-view.js, dont cette logique est reprise). */
function projectFiles(app: App, plugin: ProjectPropertiesPlugin, root: TFolder): TFile[] {
  const files = [...plugin.flattenFiles(root)];
  const researchRoot = plugin.getResearchRoot();
  if (researchRoot instanceof TFolder) {
    const walk = (folder: TFolder) => {
      for (const child of folder.children) {
        if (child instanceof TFolder) walk(child);
        else if (child instanceof TFile && child.extension === "md") files.push(child);
      }
    };
    walk(researchRoot);
  }
  return files;
}

function activeProjectFile(app: App, root: TFolder): TFile | null {
  const file = app.workspace.getActiveFile();
  if (file instanceof TFile && file.extension === "md" && (file.path === root.path || file.path.startsWith(root.path + "/"))) {
    return file;
  }
  return null;
}

async function editProjectProperty(
  app: App, files: readonly TFile[], key: string, edit: (data: Record<string, unknown>) => void,
): Promise<number> {
  const failed: string[] = [];
  for (const file of files) {
    try {
      await editFrontmatter(app, file, edit);
    } catch (error) {
      failed.push(file.path);
      console.error(`Feuillets: ${file.path}`, error);
    }
  }
  if (failed.length) new Notice([t("notes.properties.saveFailed", { key }), ...failed].join("\n"));
  return files.length - failed.length;
}

/** Propriétés utilisées dans tout le projet (clé + valeurs distinctes,
 * navigables jusqu'aux fichiers) — ouverte depuis l'icône dédiée de la
 * section "Propriétés du fichier" du panneau Notes (auparavant un onglet à
 * part, "Propriétés" ; fusionnée pour éviter l'aller-retour permanent
 * entre les deux onglets). */
export class ProjectPropertiesModal extends Modal {
  plugin: ProjectPropertiesPlugin;
  expandedProps: Set<string>;

  constructor(app: App, plugin: ProjectPropertiesPlugin) {
    super(app);
    this.plugin = plugin;
    this.expandedProps = new Set();
  }

  onOpen(): void {
    this.contentEl.addClass("feuillets-project-modal");
    this.render();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: t("properties.project.title") });

    const root = this.plugin.getProjectFolder();
    if (!root) {
      contentEl.createDiv({ cls: "feuillets-empty" }).setText(t("analysis.dashboard.noActiveProject"));
      return;
    }
    const activeFile = activeProjectFile(this.app, root);
    const files = projectFiles(this.app, this.plugin, root);
    const fileIndex = new Map(files.map((f) => [f.path, f]));
    const propMap = new Map<string, Map<string, Set<string>>>();
    for (const f of files) {
      // §19 du chantier « mapping YAML » : cet inspecteur liste les
      // propriétés PHYSIQUES des fichiers — RAW, jamais fmOf() (qui
      // appliquerait alias/mapping et ferait apparaître une clé logique en
      // plus de la clé réelle, ex. « Synopsis » ET « synopsis »).
      const fm = rawFrontmatterOf(this.app, f);
      for (const [key, value] of Object.entries(fm)) {
        if (key === "tags") continue;
        if (!propMap.has(key)) propMap.set(key, new Map());
        const valMap = propMap.get(key)!;
        const values = Array.isArray(value) ? value : [value];
        for (const v of values) {
          const label = v === undefined || v === null || v === "" ? t("properties.project.emptyValue") : String(v);
          if (!valMap.has(label)) valMap.set(label, new Set());
          valMap.get(label)!.add(f.path);
        }
      }
    }

    const keys = [...propMap.keys()].sort((a, b) => a.localeCompare(b, getLocale()));
    if (keys.length === 0) {
      contentEl.createDiv({ cls: "feuillets-empty" }).setText(t("properties.project.empty"));
      return;
    }

    const list = contentEl.createDiv({ cls: "feuillets-tags-tree" });
    for (const key of keys) {
      const valMap = propMap.get(key)!;
      const totalFiles = new Set([...valMap.values()].flatMap((s) => [...s])).size;
      const isExpanded = this.expandedProps.has(key);
      const activeHasKey = activeFile ? key in rawFrontmatterOf(this.app, activeFile) : true;
      const canAdd = !!activeFile && !activeHasKey;

      const row = list.createDiv({ cls: "feuillets-tags-row" });
      row.createSpan({ cls: "feuillets-chevron" }).setText(isExpanded ? "▾" : "▸");
      row.createSpan({ cls: "feuillets-tags-name" }).setText(key);
      row.createSpan({ cls: "feuillets-tags-count" }).setText(String(totalFiles));
      const addBtn = row.createSpan({ cls: "feuillets-tags-add" + (canAdd ? "" : " is-disabled") });
      setIcon(addBtn, "plus");
      addBtn.setAttr("aria-label", canAdd ? t("properties.project.addToOpenFile", { key }) : t("properties.project.alreadyOnOpenFile"));
      if (canAdd) {
        addBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          void editProjectProperty(this.app, [activeFile], key, (data) => {
            if (!(key in data)) data[key] = "";
          });
        });
      }
      const delBtn = row.createSpan({ cls: "feuillets-tags-add" });
      setIcon(delBtn, "trash-2");
      delBtn.setAttr("aria-label", t("properties.project.deleteFromProjectAria", { key }));
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        new ConfirmModal(
          this.app,
          t("properties.project.deleteConfirmTitle", { key }),
          t("properties.project.deleteConfirmBody", { count: String(totalFiles), s: totalFiles > 1 ? "s" : "" }),
          t("properties.project.deleteConfirmBtn"),
          async () => {
            const paths = new Set([...valMap.values()].flatMap((s) => [...s]));
            const targets = [...paths].map((path) => fileIndex.get(path)).filter((file) => file !== undefined);
            const count = await editProjectProperty(this.app, targets, key, (data) => { delete data[key]; });
            if (count) new Notice(t("properties.project.deletedNotice", { key, count: String(count), s: count > 1 ? "s" : "" }));
            this.render();
          }
        ).open();
      });
      row.addEventListener("click", () => {
        if (this.expandedProps.has(key)) this.expandedProps.delete(key);
        else this.expandedProps.add(key);
        this.render();
      });
      if (!isExpanded) continue;

      const values = [...valMap.keys()].sort((a, b) => a.localeCompare(b, getLocale()));
      for (const val of values) {
        const valKey = `${key} ${val}`;
        const isValExpanded = this.expandedProps.has(valKey);
        const vrow = list.createDiv({ cls: "feuillets-tags-row" });
        vrow.addClass("feuillets-indent-1");
        vrow.createSpan({ cls: "feuillets-chevron" }).setText(isValExpanded ? "▾" : "▸");
        vrow.createSpan({ cls: "feuillets-tags-name" }).setText(val);
        vrow.createSpan({ cls: "feuillets-tags-count" }).setText(String(valMap.get(val)!.size));
        vrow.addEventListener("click", (e) => {
          e.stopPropagation();
          if (this.expandedProps.has(valKey)) this.expandedProps.delete(valKey);
          else this.expandedProps.add(valKey);
          this.render();
        });
        if (!isValExpanded) continue;

        const matching = [...valMap.get(val)!]
          .map((p) => fileIndex.get(p))
          .filter((f): f is TFile => !!f)
          .sort((a, b) => this.plugin.shortTitleFor(a).localeCompare(this.plugin.shortTitleFor(b), getLocale()));
        for (const f of matching) {
          const frow = list.createDiv({ cls: "feuillets-tags-file-row" });
          frow.addClass("feuillets-indent-2");
          frow.setText(this.plugin.shortTitleFor(f));
          frow.addEventListener("click", (e) => {
            e.stopPropagation();
            void openFileActivating(this.app, this.app.workspace.getLeaf(false), f);
            this.close();
          });
        }
      }
    }
  }
}

/** Tags utilisés dans tout le projet, en arbre navigable — même fusion que
 * ProjectPropertiesModal ci-dessus. */
export class ProjectTagsModal extends Modal {
  plugin: ProjectPropertiesPlugin;
  expandedTags: Set<string>;
  tagSearch: string;

  constructor(app: App, plugin: ProjectPropertiesPlugin) {
    super(app);
    this.plugin = plugin;
    this.expandedTags = new Set();
    this.tagSearch = "";
  }

  onOpen(): void {
    this.contentEl.addClass("feuillets-project-modal");
    this.render();
  }

  onClose(): void {
    this.contentEl.empty();
  }

  render(): void {
    const { contentEl } = this;
    contentEl.empty();
    contentEl.createEl("h3", { text: t("properties.tags.title") });

    const root = this.plugin.getProjectFolder();
    if (!root) {
      contentEl.createDiv({ cls: "feuillets-empty" }).setText(t("analysis.dashboard.noActiveProject"));
      return;
    }
    const activeFile = activeProjectFile(this.app, root);
    const files = projectFiles(this.app, this.plugin, root);
    const fileIndex = new Map(files.map((f) => [f.path, f]));
    const filesWithTags = files.map((f) => ({
      path: f.path,
      tags: this.plugin.tagsOf(f).filter((tg) => !STRUCTURAL_TAGS.has(foldAccents(tg))),
    }));
    const tree = buildTagTree(filesWithTags);
    const roots = sortTagNodes(tree);
    if (roots.length === 0) {
      contentEl.createDiv({ cls: "feuillets-empty" }).setText(t("properties.tags.empty"));
      return;
    }

    const searchWrap = contentEl.createDiv({ cls: "feuillets-tags-search-bar" });
    const searchInput = searchWrap.createEl("input", {
      type: "text",
      cls: "feuillets-tags-search",
      attr: { placeholder: t("properties.tags.filterPlaceholder") },
    });
    searchInput.value = this.tagSearch;

    const list = contentEl.createDiv({ cls: "feuillets-tags-tree" });

    const nodeMatchesSearch = (node: ReturnType<typeof sortTagNodes>[number], term: string): boolean => {
      if (!term) return true;
      if (foldAccents(node.fullPath).includes(term)) return true;
      for (const child of node.children.values()) {
        if (nodeMatchesSearch(child, term)) return true;
      }
      return false;
    };

    const renderTagNode = (node: ReturnType<typeof sortTagNodes>[number], depth: number, term: string) => {
      const key = node.fullPath;
      const isExpanded = !!term || this.expandedTags.has(key);
      const activeTags = activeFile ? this.plugin.tagsOf(activeFile) : [];
      const row = list.createDiv({ cls: "feuillets-tags-row" });
      row.style.paddingLeft = `${depth * 16}px`;
      row.createSpan({ cls: "feuillets-chevron" }).setText(isExpanded ? "▾" : "▸");
      row.createSpan({ cls: "feuillets-tags-name" }).setText(`#${node.fullPath}`);
      row.createSpan({ cls: "feuillets-tags-count" }).setText(String(collectFiles(node).size));
      const canAdd = !!activeFile && !activeTags.includes(node.fullPath);
      const addBtn = row.createSpan({ cls: "feuillets-tags-add" + (canAdd ? "" : " is-disabled") });
      setIcon(addBtn, "plus");
      addBtn.setAttr("aria-label", canAdd ? t("properties.tags.addToOpenFile", { tag: node.fullPath }) : t("properties.tags.alreadyOnOpenFile"));
      if (canAdd) {
        addBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          void editProjectProperty(this.app, [activeFile], "tags", (data) => {
            const current = frontmatterTags(data.tags);
            if (!current.includes(key)) data.tags = [...current, key];
          });
        });
      }
      const delBtn = row.createSpan({ cls: "feuillets-tags-add" });
      setIcon(delBtn, "trash-2");
      delBtn.setAttr("aria-label", t("properties.tags.deleteFromProjectAria", { tag: node.fullPath }));
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        const count = node.files.size;
        if (count === 0) return;
        new ConfirmModal(
          this.app,
          t("properties.tags.deleteConfirmTitle", { tag: node.fullPath }),
          t("properties.project.deleteConfirmBody", { count: String(count), s: count > 1 ? "s" : "" }),
          t("properties.project.deleteConfirmBtn"),
          async () => {
            const targets = [...node.files].map((path) => fileIndex.get(path)).filter((file) => file !== undefined);
            const updated = await editProjectProperty(this.app, targets, "tags", (data) => {
              const current = frontmatterTags(data.tags);
              const next = current.filter((tag) => tag !== key);
              if (next.length !== current.length) data.tags = next;
            });
            if (updated) new Notice(t("properties.tags.deletedNotice", { tag: key, count: String(updated), s: updated > 1 ? "s" : "" }));
            this.render();
          }
        ).open();
      });
      row.addEventListener("click", () => {
        if (this.expandedTags.has(key)) this.expandedTags.delete(key);
        else this.expandedTags.add(key);
        this.render();
      });
      if (!isExpanded) return;

      for (const child of sortTagNodes(node.children)) {
        if (nodeMatchesSearch(child, term)) renderTagNode(child, depth + 1, term);
      }

      const filesHere = [...node.files]
        .map((p) => fileIndex.get(p))
        .filter((f): f is TFile => !!f)
        .sort((a, b) => this.plugin.shortTitleFor(a).localeCompare(this.plugin.shortTitleFor(b), getLocale()));
      for (const f of filesHere) {
        const frow = list.createDiv({ cls: "feuillets-tags-file-row" });
        frow.style.paddingLeft = `${(depth + 1) * 16}px`;
        frow.setText(this.plugin.shortTitleFor(f));
        frow.addEventListener("click", (e) => {
          e.stopPropagation();
          void openFileActivating(this.app, this.app.workspace.getLeaf(false), f);
          this.close();
        });
      }
    };

    const renderList = () => {
      list.empty();
      const term = foldAccents(this.tagSearch.trim());
      for (const node of roots) {
        if (nodeMatchesSearch(node, term)) renderTagNode(node, 0, term);
      }
      if (term && list.childElementCount === 0) {
        list.createDiv({ cls: "feuillets-empty" }).setText(t("properties.tags.noMatch"));
      }
    };
    renderList();

    let searchTimer: number;
    searchInput.addEventListener("input", () => {
      window.clearTimeout(searchTimer);
      searchTimer = window.setTimeout(() => {
        this.tagSearch = searchInput.value;
        renderList();
      }, 120);
    });
  }
}
