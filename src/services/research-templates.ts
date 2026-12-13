import { TFile, normalizePath } from "obsidian";
import type { App } from "obsidian";
import { getProjectFolder, resourcesFolderPath, resourcesSubfolderPath, detectProjectStructureLocale } from "./folder-structure.js";
import { projectCreationNames } from "../i18n/project-creation.js";
import { FALLBACK_LOCALE, type Locale } from "../i18n/index.js";
import { escapeRegExp } from "../utils/core.js";

/** Exact historical generic titles baked into pre-i18n research templates
 * (see RESEARCH_FOLDERS.*.newName in utils/project-modes.ts and the
 * hardcoded template literals in services/project-files.ts) — matched
 * verbatim, never a broad "Nouveau/Nouvel/Nouvelle \w+" pattern, so a real
 * user title such as "Nouveau Monde" is never touched. */
const LEGACY_GENERIC_TEMPLATE_TITLES: readonly string[] = [
  "Nouveau lieu",
  "Nouveau terme",
  "Nouveau concept",
  "Nouveau personnage",
  "Nouvel événement",
  "Nouvelle source",
  "Nouvelle référence",
  "Nouvelle entrée",
  "Nouvelle note",
];

export function getResearchTemplate(
  app: App,
  settings: FeuilletsSettings,
  sectionKey: string,
  defaultName: string,
  fallbackLocale?: Locale
): Promise<string>;
/** Compatibility overload for callers from the pre-G5 test/runtime surface. */
export function getResearchTemplate(
  app: App,
  settings: FeuilletsSettings,
  _legacyPreset: unknown,
  sectionKey: string,
  defaultName: string,
  fallbackLocale?: Locale
): Promise<string>;
export async function getResearchTemplate(
  app: App,
  settings: FeuilletsSettings,
  sectionKeyOrLegacy: unknown,
  defaultNameOrSectionKey: string,
  legacyDefaultNameOrFallback?: string,
  explicitFallback?: Locale
): Promise<string> {
  const isLegacyThreeArg = typeof legacyDefaultNameOrFallback === "string" && !["fr", "en", "es", "de", "pt-br", "tr"].includes(legacyDefaultNameOrFallback);
  const sectionKey = typeof sectionKeyOrLegacy === "string" ? sectionKeyOrLegacy : defaultNameOrSectionKey;
  const defaultName = typeof sectionKeyOrLegacy === "string" ? defaultNameOrSectionKey : (isLegacyThreeArg ? legacyDefaultNameOrFallback : "");
  const fallbackLocale = typeof sectionKeyOrLegacy === "string"
    ? (legacyDefaultNameOrFallback === "fr" || legacyDefaultNameOrFallback === "en" || legacyDefaultNameOrFallback === "es" || legacyDefaultNameOrFallback === "de" || legacyDefaultNameOrFallback === "pt-br" || legacyDefaultNameOrFallback === "tr" ? legacyDefaultNameOrFallback : undefined)
    : explicitFallback;
  const root = getProjectFolder(app, settings);
  if (root) {
    const fallback = fallbackLocale ?? FALLBACK_LOCALE;
    const resPath = resourcesFolderPath(app, root, fallback);
    if (resPath) {
      const projectLocale = detectProjectStructureLocale(app, root, fallback);
      const names = projectCreationNames(projectLocale);
      const primary = names.resourceSubfolders.templates;
      const alternatives = (["fr", "en", "es", "de", "pt-br", "tr"] as const).map((locale) => projectCreationNames(locale).resourceSubfolders.templates);
      const templatesPath = resourcesSubfolderPath(
        app,
        resPath,
        primary,
        ...alternatives,
        "Template"
      );

      /* Nom (anglais) du fichier modèle, avec repli sur l'ancien nom français
         si l'utilisateur a personnalisé ce fichier avant ce renommage — voir
         le même principe pour les champs frontmatter (LEGACY_FIELD_ALIASES). */
      const fileNames: Record<string, string[]> = {
        sources: ["Sources.md"],
        bibliographie: ["Bibliography.md", "Bibliographie.md"],
        personnages: ["Characters.md", "Personnages.md", "Acteurs.md"],
        lieux: ["Places.md", "Lieux.md", "Geographie.md"],
        codex: ["Lore.md", "Concepts.md"],
        glossaire: ["Glossary.md", "Glossaire.md"],
        evenements: ["Events.md", "Evenements.md"],
      };

      const candidates = fileNames[sectionKey] || [];
      for (const name of candidates) {
        const templatePath = normalizePath(`${templatesPath}/${name}`);
        const file = app.vault.getAbstractFileByPath(templatePath);
        if (file instanceof TFile) {
          try {
            let content = await app.vault.read(file);
            // Remplacement dynamique du titre générique historique si présent
            for (const legacyTitle of LEGACY_GENERIC_TEMPLATE_TITLES) {
              const pattern = new RegExp(`title:\\s*["']?${escapeRegExp(legacyTitle)}["']?`);
              if (pattern.test(content)) {
                content = content.replace(pattern, `title: "${defaultName}"`);
                break;
              }
            }
            return content;
          } catch (err) {
            console.error("Feuillets: Failed to read user template:", err);
          }
        }
      }
    }
  }

  // Templates par défaut (en secours)
  if (sectionKey === "sources") {
    return [
      "---",
      `title: "${defaultName}"`,
      "author: ",
      "date: ",
      "publisher: ",
      "pages: ",
      "url: ",
      "synopsis: ",
      "tags:",
      "  - source",
      "---",
      ""
    ].join("\n");
  }
  if (sectionKey === "bibliographie") {
    return [
      "---",
      `title: "${defaultName}"`,
      "author: ",
      "date: ",
      "publisher: ",
      "synopsis: ",
      "tags:",
      "  - bibliographie",
      "---",
      ""
    ].join("\n");
  }
  if (sectionKey === "personnages") {
    return [
      "---",
      "last_name: ",
      "first_name: ",
      "birth: ",
      "death: ",
      "role: ",
      "synopsis: ",
      "tags:",
      "  - personnage",
      "---",
      ""
    ].join("\n");
  }
  if (sectionKey === "lieux") {
    return [
      "---",
      `title: "${defaultName}"`,
      "description: ",
      "tags:",
      "  - lieu",
      "---",
      ""
    ].join("\n");
  }
  if (sectionKey === "codex") {
    return [
      "---",
      `title: "${defaultName}"`,
      "description: ",
      "tags:",
      "  - codex",
      "---",
      ""
    ].join("\n");
  }
  if (sectionKey === "glossaire") {
    return [
      "---",
      `title: "${defaultName}"`,
      "definition: ",
      "synopsis: ",
      "tags:",
      "  - glossaire",
      "---",
      ""
    ].join("\n");
  }
  if (sectionKey === "evenements") {
    return [
      "---",
      `title: "${defaultName}"`,
      "date: ",
      "end_date: ",
      "synopsis: ",
      "tags:",
      "  - evenement",
      "---",
      ""
    ].join("\n");
  }
  return "";
}
