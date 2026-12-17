import { resolveEditorialDocument } from "./editorial-document.js";
import { chooseExportDestination, exportFileName, type ExportDestinationPicker, type ExportSaveRequest } from "./export-destination.js";
import { presentExportResult } from "./export-result.js";
import { Notice, TFolder, normalizePath, type App } from "obsidian";
import { createProjectScope, type CompileScope } from "./compile-scope.js";
import { activePresetConfig, compile, exportWithScope, getOutputFolderPath, SUPPORTED_EXPORT_FORMATS, type ExportFormat } from "./compile-export.js";
import type { CslCitationHost } from "./csl-citation-host.js";
import { detectProjectStructureLocale } from "./folder-structure.js";
import { projectCreationNames } from "../i18n/project-creation.js";
import {
  ContentVariantsFileCorruptedError,
  selectedContentVariant,
  type ContentVariant,
} from "./content-variants.js";
import {
  ContentExtractionsFileCorruptedError,
  loadContentExtractions,
  type ContentExtraction,
} from "./content-extractions.js";
import {
  ContentCollectionsFileCorruptedError,
  loadContentCollections,
  type ContentCollection,
} from "./content-collections.js";
import { t, getLocale } from "../i18n/index.js";

export type ContentDerivationSelection =
  | { kind: "full" }
  | { kind: "extraction"; id: string }
  | { kind: "collection"; id: string };

type ActiveContentDerivation = { projectRoot: string; selection: ContentDerivationSelection };

/**
 * Service commun d'orchestration de l'export (Phase 1).
 *
 * Il ne contient AUCUN moteur d'export : il délègue exclusivement à
 * `exportWithScope()` (services/compile-export.ts), le point d'écriture
 * unique déjà utilisé par le Binder. Ce fichier existe pour que Binder,
 * Aperçu (PreviewView) et Édition (EditionExportView) partagent exactement
 * le même chemin — mémorisation de portée comprise — sans que l'un dépende
 * d'une instance des autres.
 */

/** Sous-ensemble structurel du plugin réellement utilisé ici. Volontairement
 * minimal : ni PreviewView ni ExportPanel n'ont besoin d'importer le type du
 * plugin principal pour utiliser ce service. */
export type ExportWorkflowPlugin = {
  settings: FeuilletsSettings;
  saveSettings?: () => Promise<void>;
  exportInteractions?: {
    chooseDestination?: ExportDestinationPicker;
    presentResult?: typeof presentExportResult;
  };
  getProjectFolder(): TFolder | null;
  getActiveEditorialScope?(): CompileScope | null;
  cslCitationHost?: CslCitationHost | null;
  /** Portée de session, volontairement non persistée (voir main.ts) :
   * perdue au redémarrage, ce qui est normal. */
  activeExportScope?: CompileScope | null;
  activeExportDerivation?: ActiveContentDerivation | null;
  /** Hook OPTIONNEL : vide les écritures Continu en attente du projet exporté
   * avant de lancer la compilation. Fourni par `FeuilletsPlugin`
   * (flushContinuWritesForProject) — un plugin qui ne l'expose pas (tests,
   * plugin tiers) conserve exactement le comportement actuel. Retourne
   * `false` si un fichier reste dirty : l'export doit alors être abandonné. */
  flushContinuWritesForProject?: (projectRoot: string) => Promise<boolean>;
};

export function rememberExportDerivation(
  plugin: ExportWorkflowPlugin,
  selection: ContentDerivationSelection,
  editorialRootPath?: string | null,
): void {
  const rootPath = editorialRootPath || plugin.getProjectFolder()?.path || null;
  plugin.activeExportDerivation = rootPath ? { projectRoot: rootPath, selection } : null;
}

export function currentExportDerivation(
  plugin: ExportWorkflowPlugin,
  editorialRootPath?: string | null,
): ContentDerivationSelection {
  const rootPath = editorialRootPath || plugin.getProjectFolder()?.path || null;
  const active = plugin.activeExportDerivation;
  if (!rootPath) return { kind: "full" };
  if (!active || active.projectRoot !== rootPath) {
    plugin.activeExportDerivation = { projectRoot: rootPath, selection: { kind: "full" } };
    return { kind: "full" };
  }
  return active.selection;
}

/** Compatibilité d'API pour les appelants historiques : l'état réel reste la
 * sélection discriminée unique `activeExportDerivation`. */
export function rememberExportExtraction(plugin: ExportWorkflowPlugin, extractionId: string | null, editorialRootPath?: string | null): void {
  rememberExportDerivation(plugin, extractionId ? { kind: "extraction", id: extractionId } : { kind: "full" }, editorialRootPath);
}

export function currentExportExtractionId(plugin: ExportWorkflowPlugin, editorialRootPath?: string | null): string | null {
  const selection = currentExportDerivation(plugin, editorialRootPath);
  return selection.kind === "extraction" ? selection.id : null;
}

export type ResolvedPublicationSelection =
  | {
      ok: true;
      contentVariant: ContentVariant | null;
      contentExtraction: ContentExtraction | null;
      contentCollection: ContentCollection | null;
    }
  | {
      ok: false;
      reason:
        | "variants-corrupted"
        | "extractions-corrupted"
        | "collections-corrupted"
        | "extraction-unavailable"
        | "collection-unavailable";
      message: string;
    };

export function resolveEditorialRootForScope(
  app: App,
  plugin: ExportWorkflowPlugin,
  scope?: CompileScope | null,
): TFolder | null {
  const globalRoot = plugin.getProjectFolder();
  if (!scope?.projectRoot) return globalRoot;
  const candidate = app.vault.getAbstractFileByPath(normalizePath(scope.projectRoot));
  return candidate instanceof TFolder ? candidate : globalRoot;
}

/** Résout la variante active et la dérivation active (extraction ou collection)
 * pour la racine éditoriale demandée. Ne remplace JAMAIS silencieusement une
 * publication filtrée par le document intégral si le fichier est corrompu ou
 * si l'entrée sélectionnée est indisponible. */
export async function resolvePublicationSelection(
  app: App,
  plugin: ExportWorkflowPlugin,
  editorialRoot?: TFolder | null,
  options?: { includeVariant?: boolean },
): Promise<ResolvedPublicationSelection> {
  const effectiveRoot = editorialRoot ?? plugin.getProjectFolder();
  let contentVariant: ContentVariant | null = null;
  if (options?.includeVariant !== false) {
    try {
      contentVariant = await selectedContentVariant(app, plugin.settings, effectiveRoot);
    } catch (error) {
      if (error instanceof ContentVariantsFileCorruptedError) {
        return { ok: false, reason: "variants-corrupted", message: t("contentVariants.invalidFile") };
      }
      throw error;
    }
  }

  const selection = currentExportDerivation(plugin, effectiveRoot?.path);
  if (selection.kind === "full") {
    return { ok: true, contentVariant, contentExtraction: null, contentCollection: null };
  }

  if (selection.kind === "extraction") {
    try {
      const store = await loadContentExtractions(app, plugin.settings, effectiveRoot);
      const extraction = store.extractions.find((item) => item.id === selection.id);
      if (!extraction) {
        return { ok: false, reason: "extraction-unavailable", message: t("contentDerivation.unavailableExtraction") };
      }
      return { ok: true, contentVariant, contentExtraction: extraction, contentCollection: null };
    } catch (error) {
      if (error instanceof ContentExtractionsFileCorruptedError) {
        return { ok: false, reason: "extractions-corrupted", message: t("contentExtractions.notice.exportFileCorrupted") };
      }
      throw error;
    }
  }

  try {
    const store = await loadContentCollections(app, plugin.settings, effectiveRoot);
    const collection = store.collections.find((item) => item.id === selection.id);
    if (!collection) {
      return { ok: false, reason: "collection-unavailable", message: t("contentDerivation.unavailableCollection") };
    }
    return { ok: true, contentVariant, contentExtraction: null, contentCollection: collection };
  } catch (error) {
    if (error instanceof ContentCollectionsFileCorruptedError) {
      return { ok: false, reason: "collections-corrupted", message: t("contentCollections.notice.exportFileCorrupted") };
    }
    throw error;
  }
}

/** Mémorise la portée d'export pour la durée de la session — aucune
 * sauvegarde settings, aucun état persistant. */
export function rememberExportScope(plugin: ExportWorkflowPlugin, scope: CompileScope): void {
  plugin.activeExportScope = scope;
}

/**
 * Portée d'export courante :
 *  - aucun projet actif → null ;
 *  - une portée de session existe déjà et appartient au projet actif → elle
 *    est réutilisée telle quelle ;
 *  - sinon (aucune portée de session, ou portée d'un ANCIEN projet) → repli
 *    sur la portée Projet entier du projet actif, mémorisée à son tour.
 *
 * Une portée héritée d'un projet précédent n'est donc jamais réutilisée
 * après un changement de projet.
 */
export function currentExportScope(plugin: ExportWorkflowPlugin): CompileScope | null {
  const root = plugin.getProjectFolder();
  if (!root) return null;
  const existing = plugin.activeExportScope;
  if (existing && existing.projectRoot === root.path) return existing;
  const scope = createProjectScope(root.path);
  rememberExportScope(plugin, scope);
  return scope;
}

/** Nom de base (sans extension) de l'export, dérivé du preset actif — même
 * source que l'ancien `PreviewView.exportFileName()` / `ExportPanel`, jamais
 * une seconde logique de nom.
 *
 * `projectRoot`, quand fourni, fait dépendre le repli sans preset de la
 * langue STRUCTURELLE du projet (`detectProjectStructureLocale`) plutôt que
 * de la locale momentanée de l'UI — un projet anglais garde "Manuscript"
 * même si l'interface est passée en français, et inversement. Omis (appelant
 * historique sans accès à un TFolder), le repli reste la locale UI active. */
export function exportBaseName(settings: FeuilletsSettings, app?: App, projectRoot?: TFolder | null): string {
  const explicit = activePresetConfig(settings).fileName;
  if (explicit) return explicit.replace(/\.md$/i, "");
  const fallbackLocale = app && projectRoot ? detectProjectStructureLocale(app, projectRoot, getLocale()) : getLocale();
  return projectCreationNames(fallbackLocale).manuscript;
}

function exportSaveRequest(app: App, settings: FeuilletsSettings, format: ExportFormat, baseName: string): ExportSaveRequest {
  const extension = format === "pandoc" ? "zip" : format;
  const suggestedBase = format === "pandoc" && !baseName.toLowerCase().endsWith("-pandoc")
    ? `${baseName}-pandoc` : baseName;
  return {
    fileName: exportFileName(suggestedBase, extension),
    folderPath: settings.lastExportFolder ?? getOutputFolderPath(app, settings) ?? "",
    extension,
  };
}

/**
 * Point d'entrée commun de session pour lancer un export :
 *  - portée : argument explicite, sinon `currentExportScope(plugin)` ;
 *  - format : argument explicite, sinon `settings.exportFormat`, repli
 *    `"docx"` ;
 *  - nom : argument explicite, sinon `exportBaseName(settings)`.
 *
 * La portée réellement utilisée est mémorisée avant l'appel à
 * `exportWithScope()`, qui reste l'unique moteur d'écriture — aucune
 * compilation n'est réimplémentée ici.
 *
 * Flush avant export : si le plugin expose le hook optionnel
 * `flushContinuWritesForProject`, il est appelé sur `resolvedScope.projectRoot`
 * AVANT `exportWithScope()` — des frappes encore en attente dans une session
 * Continu doivent être écrites avant que l'export ne compile le document.
 * Un retour `false` (fichier resté dirty après flush) ABANDONNE l'export :
 * aucun fichier de sortie n'est écrit, aucun texte local n'est compilé.
 */
export async function runExportWorkflow(
  app: App,
  plugin: ExportWorkflowPlugin,
  scope?: CompileScope | null,
  format?: string,
  baseName?: string
): Promise<string | undefined> {
  const resolvedScope = scope ?? plugin.getActiveEditorialScope?.() ?? currentExportScope(plugin);
  if (!resolvedScope) {
    new Notice(t("main.notice.projectFolderNotFound"));
    return undefined;
  }
  const editorialDocument = resolvedScope.type === "file"
    ? resolveEditorialDocument(app, plugin.settings, resolvedScope.path) : null;
  if (!editorialDocument) rememberExportScope(plugin, resolvedScope);

  if (typeof plugin.flushContinuWritesForProject === "function") {
    const clean = await plugin.flushContinuWritesForProject(resolvedScope.projectRoot);
    if (!clean) return undefined;
  }

  const settings = plugin.settings;
  const resolvedFormat = (format || settings.exportFormat || "docx") as ExportFormat;
  const scopeProjectRoot = resolveEditorialRootForScope(app, plugin, resolvedScope);
  const resolvedBaseName = baseName || editorialDocument?.basename || exportBaseName(settings, app, scopeProjectRoot);
  const publication = editorialDocument
    ? { ok: true as const, contentVariant: null, contentExtraction: null, contentCollection: null }
    : await resolvePublicationSelection(app, plugin, scopeProjectRoot);
  if (!publication.ok) {
    new Notice(publication.message);
    return undefined;
  }
  const derivation = { contentExtraction: publication.contentExtraction, contentCollection: publication.contentCollection };
  if (!SUPPORTED_EXPORT_FORMATS.includes(resolvedFormat)) {
    new Notice(t("export.notice.unknownFormat", { format: resolvedFormat }));
    return undefined;
  }
  try {
    const picker = plugin.exportInteractions?.chooseDestination ?? chooseExportDestination;
    const destination = resolvedFormat === "pdf" ? undefined
      : await picker(app, exportSaveRequest(app, settings, resolvedFormat, resolvedBaseName));
    if (destination === null) return undefined;
    const path = await exportWithScope(app, settings, resolvedScope, resolvedFormat, resolvedBaseName, derivation.contentExtraction, derivation.contentCollection, compile, plugin.cslCitationHost, destination);
    if (!path) return undefined;
    try { (plugin.exportInteractions?.presentResult ?? presentExportResult)(app, path); }
    catch (error) { console.error("Feuillets: presenting export result", error); }
    settings.lastExportFolder = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "";
    try { await plugin.saveSettings?.(); }
    catch (error) { console.error("Feuillets: remembering export folder", error); }
    return path;
  } catch (error) {
    new Notice(error instanceof Error ? error.message : t("export.save.failed"));
    return undefined;
  }
}
