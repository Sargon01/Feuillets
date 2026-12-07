/** Génération de la Table des illustrations (Phase 7).
 *
 * Même principe que Sommaire/Table des matières (services/contents-
 * generator.ts) : calculée à la compilation à partir des `segments` déjà
 * produits par `compile()` (services/compile-export.ts) — jamais d'un
 * fichier Markdown source propre, jamais de syntaxe de légende inventée.
 * Élément "generated" du modèle commun de composition (services/book-
 * composition.ts). Pas de numéros de page ici : ils dépendent de la mise en
 * page (Phase 11).
 *
 * Volontairement minimal : seules les images Markdown standard
 * `![Légende](chemin)` avec un texte alternatif non vide comptent comme
 * illustration légendée. Ni table des tableaux, ni table des figures
 * séparée, ni nouvelle syntaxe de légende — ce module pourra être enrichi
 * plus tard si une vraie source de légende est ajoutée. */

import { translate, getLocale, type Locale } from "../i18n/index.js";

import { parseMarkdownWithBoundedDestinations } from "../utils/markdown-destination-parser.js";
import { parseMarkdownImageNode, pandocImageAttributeEnd, unescapeImageCaption } from "./image-markdown.js";
import { parsePandocCitationDocument } from "./pandoc-citation-parser.js";
import { maskPandocCrossReferenceContexts, stripPandocXrefRawMarkup } from "./cross-reference-pandoc.js";
import { normalizePandocNonBreakingSpaces } from "../utils/compile-text.js";

export const ILLUSTRATION_TABLE_MARKER = "FEUILLETS-ILLUSTRATION-TABLE";
export const ILLUSTRATION_TABLE_CLASS = "feuillets-illustration-table";

export interface IllustrationTableOptions {
  /** Preserve distinct entries with identical captions when numbered figures are active. */
  preserveDuplicates?: boolean;
}

/** Légendes d'illustrations réellement présentes dans le manuscrit compilé,
 * dans leur ordre réel — les pages Front sont IGNORÉES (comme pour Sommaire/
 * TDM), les images sans texte alternatif sont ignorées (elles ne matchent
 * même pas le motif), et les doublons EXACTS ne sont conservés qu'une fois
 * (première occurrence), sauf lorsque la numérotation commune des figures
 * est active (`preserveDuplicates: true`). */
export function extractIllustrationCaptions(
  segments: CompileSegment[],
  options: IllustrationTableOptions = {},
): string[] {
  return collectCaptions(segments, options, false);
}

function collectCaptions(
  segments: CompileSegment[],
  options: IllustrationTableOptions,
  omitCitations: boolean,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const preserveDuplicates = options.preserveDuplicates === true;
  for (const segment of segments) {
    if (segment.frontType) continue;
    const text = segment.text || "";
    if (!text.includes("![")) continue;
    parseMarkdownWithBoundedDestinations(text).iterate({
      enter(node) {
        if (node.name !== "Image") return;
        const rawCaption = parseMarkdownImageNode(text, node.node, pandocImageAttributeEnd(text, node.to), true)?.caption;
        if (!rawCaption) return false;
        const caption = illustrationCaptionText(rawCaption);
        if (!caption || (!preserveDuplicates && seen.has(caption))) return false;
        if (!preserveDuplicates) seen.add(caption);
        const visible = omitCitations ? withoutCitations(rawCaption) : rawCaption;
        const entry = visible === rawCaption ? caption : illustrationCaptionText(visible);
        if (entry) out.push(entry);
        return false;
      },
    });
  }
  return out;
}

function illustrationCaptionText(caption: string): string {
  return unescapeImageCaption(normalizePandocNonBreakingSpaces(stripPandocXrefRawMarkup(caption))).trim();
}

function withoutCitations(caption: string): string {
  if (!caption.includes("@")) return caption;
  const parts: string[] = [];
  let from = 0;
  for (const occurrence of parsePandocCitationDocument(caption, maskPandocCrossReferenceContexts(caption)).occurrences) {
    parts.push(caption.slice(from, occurrence.from));
    from = occurrence.to;
  }
  parts.push(caption.slice(from));
  return parts.join("");
}

/** Table des illustrations : titre `# Table des illustrations` suivi d'une
 * légende par ligne, dans leur ordre réel. `null` s'il n'existe aucune
 * illustration légendée — jamais de page générée vide (règle explicite de
 * la Phase 7, contrairement à Sommaire/TDM qui affichent toujours leur
 * titre). */
export function generateTableOfIllustrations(
  segments: CompileSegment[],
  locale: Locale = getLocale(),
  options: IllustrationTableOptions = {},
): string | null {
  // The list is a copy. Cite the work only where the actual figure occurs.
  const captions = collectCaptions(segments, options, true);
  if (!captions.length) return null;
  return `# ${translate(locale, "tables.illustrationsLabel")}\n\n${captions.map((c) => `- ${c}`).join("\n")}\n`;
}
