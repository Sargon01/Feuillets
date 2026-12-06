/** Transformations appliquées au corps de chaque feuillet pendant la
 * compilation (voir readBody, services/compile-export.js). Elles s'appliquent
 * soit au corps entier d'une scène, soit bloc par bloc sur une page de titre à
 * rôles — d'où leur regroupement ici plutôt qu'en ligne dans `compile()`.
 *
 * Pur : aucune dépendance à Obsidian, tout arrive en paramètre. */

import { parser } from "@lezer/markdown";
import { parseMarkdownWithBoundedDestinations } from "./markdown-destination-parser.js";
import { pandocImageAttributeEnd } from "../services/image-markdown.js";
import { scanTechnicalSyntax, type InlineMarkdownSpan } from "./compile-technical-syntax.js";
import { frenchTypography } from "./core.js";
import { renamespaceFootnotes, renumberFootnotesAcrossTexts } from "./footnotes.js";

/* Un wikilien, mais PAS un embed. Décomposition :
     (?<!!)              — pas précédé de « ! » : ![[image.png]] reste un embed
                           et doit traverser la compilation intact.
     \[\[([^\]|#]+)      — la cible, jusqu'au premier « | », « # » ou « ] »
     (?:#[^\]|]*)?       — ancre de titre éventuelle, jetée
     (?:\|([^\]]*))?     — alias éventuel, qui prime sur la cible
     \]\]
   Le texte conservé est l'alias s'il existe, sinon la cible : un wikilien est
   un outil d'organisation du coffre, il n'a rien à faire dans un manuscrit
   livré, mais le mot qu'il porte, si. */
const WIKILINK_RE = /(?<!!)\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;

// Treat a wikilink in a readable label as one inline object so that Lezer
// can see the enclosing Markdown link before stripWikilinks removes it.
const compilationParser = parser.configure({
  defineNodes: ["ObsidianWikilink"],
  parseInline: [{
    name: "ObsidianWikilink",
    before: "Link",
    parse(context, next, position) {
      if (next !== 91 || context.char(position + 1) !== 91) return -1;
      const wiki = /\[\[[^[\]\r\n]+\]\]/y;
      wiki.lastIndex = position - context.offset;
      return wiki.exec(context.text)
        ? context.addElement(context.elt("ObsidianWikilink", position, context.offset + wiki.lastIndex))
        : -1;
    },
  }],
});

/**
 * Espace de noms des notes de bas de page d'un feuillet, dérivé de son chemin.
 * Chaque fichier numérote ses notes à partir de 1 sans savoir que la
 * compilation les concatène : sans ce préfixe, deux `[^1]` de deux scènes
 * différentes pointeraient sur la même note.
 *
 * ATTENTION — la substitution est aveugle aux accents : tout caractère non
 * alphanumérique ASCII devient « - ». Deux feuillets dont les noms ne
 * diffèrent QUE par des caractères accentués aux mêmes positions (« Scène é »
 * et « Scène è ») produisent donc le même préfixe, et leurs notes se
 * mélangeraient. Cas rare mais réel ; le corriger demande de suffixer un
 * condensé du chemin (voir bookmarkIdFor, utils/docx-bookmarks.js), au prix
 * d'étiquettes de notes moins lisibles dans le Manuscrit.md compilé.
 */
export function footnotePrefixFor(path: string): string {
  return String(path || "")
    .replace(/\.md$/i, "")
    .replace(/[^a-zA-Z0-9]+/g, "-");
}

/**
 * Retire les wikiliens en conservant leur texte lisible. Les embeds
 * (`![[…]]`) sont laissés intacts : ce sont des images, pas des liens.
 */
export function stripWikilinks(str: string): string {
  return str.replace(WIKILINK_RE, (_match: string, target: string, alias?: string) =>
    (alias !== undefined ? alias : target).trim()
  );
}

const referenceKey = (label: string) => label.slice(1, -1).trim().replace(/\s+/g, " ").toLowerCase().toUpperCase();

function addReferenceKeys(text: string, tree: ReturnType<typeof parseMarkdownWithBoundedDestinations>, references: Set<string>): void {
  tree.iterate({
    enter(node) {
      if (node.name !== "LinkReference") return;
      const label = node.node.getChild("LinkLabel");
      if (label && !text.startsWith("[^", label.from)) references.add(referenceKey(text.slice(label.from, label.to)));
      return false;
    },
  });
}

export function collectMarkdownReferenceKeys(texts: readonly string[]): ReadonlySet<string> {
  const keys = new Set<string>();
  for (const text of new Set(texts)) {
    if (text.includes("]:")) addReferenceKeys(text, parseMarkdownWithBoundedDestinations(text, compilationParser), keys);
  }
  return keys;
}

interface MarkdownPiece {
  text: string;
  technical: boolean;
}

/** Separate readable text from syntax before any of the compilation passes.
 * Full references have a separate key. In shortcut and collapsed references
 * the first bracketed span is itself the key, even though it also displays. */
function splitTechnicalMarkdown(text: string, sharedReferences?: ReadonlySet<string>): MarkdownPiece[] {
  const pieces: MarkdownPiece[] = [];
  let position = 0;
  let inline = new Map<number, InlineMarkdownSpan>();
  const appendReadable = (to: number) => {
    scanTechnicalSyntax(text, position, to, inline, (from, end, technical) => {
      pieces.push({ text: text.slice(from, end), technical });
    });
    inline = new Map();
  };
  if (!/[[<`~\\]/.test(text)) {
    appendReadable(text.length);
    return pieces;
  }

  const tree = parseMarkdownWithBoundedDestinations(text, compilationParser);
  const localReferences = new Set<string>();
  if (!sharedReferences && text.includes("]:")) addReferenceKeys(text, tree, localReferences);
  const references = sharedReferences ?? localReferences;

  const protect = (from: number, to: number) => {
    if (to <= position) return;
    if (from > position) appendReadable(from);
    pieces.push({ text: text.slice(Math.max(from, position), to), technical: true });
    position = to;
  };
  tree.iterate({
    enter(node) {
      if (node.to <= position) return false;
      if (node.name === "Escape" || node.name === "ObsidianWikilink") {
        // Inline math can contain Markdown escapes. Keep them available as
        // source text, while retaining their protection in the prose pass.
        inline.set(node.from, { to: node.to, kind: node.name === "Escape" ? "escape" : "wikilink" });
        return false;
      }
      if (node.name === "InlineCode" || node.name === "FencedCode" || node.name === "CodeBlock" ||
          node.name === "Autolink" ||
          (node.name === "LinkReference" && !text.startsWith("[^", node.from))) {
        protect(node.from, node.to);
        return false;
      }
      if (node.name === "Link" || node.name === "Image") {
        const image = node.name === "Image";
        if (image && text.startsWith("![[", node.from) && text.slice(node.to - 2, node.to) === "]]") {
          protect(node.from, node.to);
          return false;
        }
        const label = node.node.getChild("LinkLabel");
        if (label && label.to - label.from === 2) {
          protect(node.from, image ? pandocImageAttributeEnd(text, node.to) : node.to);
          return false;
        }
        const explicit = label || node.node.getChild("URL") || node.node.getChild("LinkTitle");
        if (label && !image && !references.has(referenceKey(text.slice(label.from, label.to)))) {
          // Unresolved [a][b] can also be consecutive LaTeX options. The
          // syntax scanner keeps both Markdown marks opaque to math.
          inline.set(node.from, { to: node.from + 1, kind: "reference" });
        } else if (explicit) {
          protect(node.from, node.from + (image ? 2 : 1));
        } else if (references.size && references.has(referenceKey(text.slice(node.from + (image ? 1 : 0), node.to)))) {
          protect(node.from, image ? pandocImageAttributeEnd(text, node.to) : node.to);
          return false;
        }
      }
      if (node.name === "LinkLabel" && (node.node.parent?.name === "Link" || node.node.parent?.name === "Image")) {
        const end = node.node.parent.name === "Image" ? pandocImageAttributeEnd(text, node.to) : node.to;
        if (node.node.parent.name === "Image" || references.has(referenceKey(text.slice(node.from, node.to)))) {
          protect(node.from - 1, end);
        } else {
          inline.set(node.from - 1, { to: end, kind: "reference" });
        }
        return false;
      }
      if (node.name !== "LinkMark" || text[node.from] !== "(") return;
      const owner = node.node.parent;
      if (owner?.name !== "Image" && owner?.name !== "Link") return;
      const end = owner.name === "Image" ? pandocImageAttributeEnd(text, owner.to) : owner.to;
      protect(node.from - 1, end);
    },
  });
  appendReadable(text.length);
  return pieces;
}

/** The same protection is needed when manuscript-wide numbering runs
 * after the per-feuillet transforms. Images cannot contribute note IDs. */
export function renumberCompiledFootnotes(texts: string[]): string[] {
  if (!texts.some((text) => text.includes("[^"))) return [...texts];
  const references = collectMarkdownReferenceKeys(texts);
  const segments = texts.map((text) => text.includes("[^") ? splitTechnicalMarkdown(text, references) : [{ text, technical: false }]);
  const readable = segments.flatMap((pieces) => pieces.filter((piece) => !piece.technical).map((piece) => piece.text));
  const numbered = renumberFootnotesAcrossTexts(readable);
  let index = 0;
  return segments.map((pieces) => pieces.map((piece) => piece.technical ? piece.text : numbered[index++]).join(""));
}

/** Local note namespacing for the Preview path that assembles source segments directly. */
export function renamespaceCompiledFootnotes(text: string, prefix: string): string {
  if (!text.includes("[^")) return text;
  return splitTechnicalMarkdown(text).map((piece) => piece.technical ? piece.text : renamespaceFootnotes(piece.text, prefix)).join("");
}

export function applyCompileTransforms(
  str: string,
  footnotePrefix: string,
  applyFrenchTypography = false,
  references?: ReadonlySet<string>,
): string {
  return splitTechnicalMarkdown(str, references).map((piece, index, pieces) => {
    if (piece.technical) return piece.text;
    const readable = stripWikilinks(renamespaceFootnotes(piece.text, footnotePrefix))
      .replace(/(\\\\)|\\[ \u00a0]/g, (_match, escapedBackslash: string | undefined) => escapedBackslash ?? "\u00a0");
    if (!applyFrenchTypography) return readable;
    const previous = pieces[index - 1];
    // The historical rule also inserts a space after the last character of
    // a token when the following punctuation belongs to prose.
    const spacing = previous?.technical && /[\wÀ-ÿ…!?.]$/.test(previous.text) && /^[;:!?]/.test(readable)
      ? "\u202f" : "";
    return spacing + frenchTypography(readable, false);
  }).join("");
}
