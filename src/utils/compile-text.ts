/** Transformations appliquées au corps de chaque feuillet pendant la
 * compilation (voir readBody, services/compile-export.js). Elles s'appliquent
 * soit au corps entier d'une scène, soit bloc par bloc sur une page de titre à
 * rôles — d'où leur regroupement ici plutôt qu'en ligne dans `compile()`.
 *
 * Pur : aucune dépendance à Obsidian, tout arrive en paramètre. */

import { parser } from "@lezer/markdown";
import { parseMarkdownWithBoundedDestinations } from "./markdown-destination-parser.js";
import { bareMarkdownImageParts, pandocImageAttributeEnd, trailingHeadingAttributeStart } from "../services/image-markdown.js";
import { parsePandocCitationDocument } from "../services/pandoc-citation-parser.js";
import { scanSourceTechnicalSyntax, scanTechnicalSyntax, type InlineMarkdownSpan } from "./compile-technical-syntax.js";
import {
  maskObsidianComments, obsidianCommentSpans, type SourceBlockSpan, type SourceMathContainer, type SourceSpan,
} from "./source-markdown-syntax.js";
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

function isInlineCitationNote(text: string, from: number, match: string): boolean {
  if (text[from - 1] !== "^" || !match.includes("@")) return false;
  let escape = from - 2;
  while (text[escape] === "\\") escape--;
  if ((from - 2 - escape) % 2 !== 0) return false;
  const body = match.slice(1, -1);
  return parsePandocCitationDocument(body).occurrences[0]?.raw === body;
}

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
      const match = wiki.exec(context.text);
      return match && !isInlineCitationNote(context.text, match.index, match[0])
        ? context.addElement(context.elt("ObsidianWikilink", position, context.offset + wiki.lastIndex))
        : -1;
    },
  }],
});

const sourceParser = compilationParser.configure({
  defineNodes: ["PandocAttribute", "DenseInlineSource", "BareImageTail"],
  parseInline: [
    {
      name: "BoundInlineParsing",
      before: "Escape",
      parse(context, _next, position) {
        if (position !== context.offset || context.text.length < 8192) return -1;
        // Lezer scans earlier inline elements at every closing link marker.
        // Keep unusually dense paragraphs intact rather than retrying syntax
        // or guessing at link boundaries while editing the source.
        const markers = /[[\]_*`<{]/g;
        for (let count = 0; markers.test(context.text); count++) {
          if (count === 1024) return context.addElement(context.elt("DenseInlineSource", position, context.end));
        }
        return -1;
      },
    },
    {
      name: "PandocAttribute",
      before: "Link",
      parse(context, next, position) {
        if (next !== 123) return -1;
        const start = position - context.offset;
        const end = pandocImageAttributeEnd(context.text, start);
        return end > start ? context.addElement(context.elt("PandocAttribute", position, context.offset + end)) : -1;
      },
    },
  ],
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
  return str.replace(WIKILINK_RE, (match: string, target: string, alias: string | undefined, from: number) =>
    isInlineCitationNote(str, from, match) ? match : (alias ?? target).trim()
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
export function splitTechnicalMarkdown(
  text: string,
  sharedReferences?: ReadonlySet<string>,
  mode: "compile" | "citations" | "source" = "compile",
): MarkdownPiece[] {
  const source = mode === "source";
  const scanCitekeys = mode === "citations";
  const pieces: MarkdownPiece[] = [];
  const emit = (from: number, to: number, technical: boolean) => {
    pieces.push({ text: text.slice(from, to), technical });
  };
  let position = 0;
  let inline = new Map<number, InlineMarkdownSpan>();
  const appendReadable = (to: number) => {
    scanTechnicalSyntax(text, position, to, inline, emit, !scanCitekeys);
    inline = new Map();
  };
  if (!/[[<&`~\\]/.test(text) && !((scanCitekeys || source) && text.includes("{")) &&
      !(source && /\$\$|%%|^(?: {4}| {0,3}\t| {0,3}>)/m.test(text))) {
    if (source) scanTechnicalSyntax(text, 0, text.length, inline, emit, true, true);
    else appendReadable(text.length);
    return pieces;
  }

  const bareImages = new Map<number, SourceSpan>();
  const bareTails = new Map<number, number>();
  if (source && text.includes("![")) {
    for (const match of text.matchAll(/^ {0,3}(!\[[^\r\n]*)/gm)) {
      const line = match[1].trimEnd();
      const bare = bareMarkdownImageParts(line);
      if (!bare) continue;
      const start = match.index + match[0].length - match[1].length;
      bareImages.set(start, { from: start + bare.captionEnd, to: start + line.length });
      bareTails.set(start + bare.captionEnd + 1, start + line.length);
    }
  }

  // CommonMark can otherwise parse the first word of a note as a link
  // destination, hiding inline syntax in its definition from the tree.
  const input = source ? text.replace(/^( {0,3}(?:>[ \t]*)*\[\^[^[\]\r\n]+\]):/gm, "$1\0") : text;
  const markdownParser = !source ? compilationParser : !bareTails.size ? sourceParser : sourceParser.configure({
    parseInline: [{
      name: "BareImageTail",
      before: "Link",
      parse(context, next, position) {
        const end = next === 40 ? bareTails.get(position) : undefined;
        return end !== undefined && end <= context.end
          ? context.addElement(context.elt("BareImageTail", position, end)) : -1;
      },
    }],
  });
  const sourceInline = source && text.includes("%%") ? obsidianCommentSpans(input, markdownParser) : [];
  const tree = parseMarkdownWithBoundedDestinations(sourceInline.length ? maskObsidianComments(input, sourceInline) : input, markdownParser);
  const sourceBlocks: SourceBlockSpan[] = [];
  const mathContainers: SourceMathContainer[] = [];
  const localReferences = new Set<string>();
  if (!sharedReferences && text.includes("]:")) addReferenceKeys(text, tree, localReferences);
  const references = sharedReferences ?? localReferences;

  const protect = (from: number, to: number) => {
    if (source) {
      sourceBlocks.push({ from, to });
      return;
    }
    if (to <= position) return;
    if (from > position) appendReadable(from);
    pieces.push({ text: text.slice(Math.max(from, position), to), technical: true });
    position = to;
  };
  const protectInline = source
    ? (from: number, to: number) => { sourceInline.push({ from, to }); }
    : protect;
  const attributeEnd = (image: boolean, to: number) => image || source ? pandocImageAttributeEnd(text, to) : to;
  const htmlCodeEnds = new Map<number, number>();
  if ((scanCitekeys || source) && /<code\b/i.test(text)) {
    let opening: number | undefined;
    tree.iterate({ enter(node) {
      if (node.name !== "HTMLTag") return;
      const tag = text.slice(node.from, node.to);
      if (/^<code(?:\s|>)/i.test(tag) && !tag.endsWith("/>")) opening ??= node.from;
      if (opening !== undefined && /^<\/code\s*>$/i.test(tag)) {
        htmlCodeEnds.set(opening, node.to);
        opening = undefined;
      }
    } });
  }
  let headingAttribute: { from: number; to: number } | undefined;
  tree.iterate({
    enter(node) {
      if (headingAttribute && node.to > headingAttribute.from) {
        protect(headingAttribute.from, headingAttribute.to);
        headingAttribute = undefined;
      }
      if (node.to <= position) return false;
      if (scanCitekeys && /^(?:ATX|Setext)Heading[1-6]$/.test(node.name)) {
        const marks = node.node.getChildren("HeaderMark");
        const end = (node.name.startsWith("ATX") ? marks[1]?.from : marks[0]?.from) ?? node.to;
        const heading = text.slice(node.from, end).trimEnd();
        const attrStart = trailingHeadingAttributeStart(heading);
        if (attrStart >= 0) headingAttribute = { from: node.from + attrStart, to: node.from + heading.length };
      }
      if (scanCitekeys && (node.name === "ObsidianWikilink" || node.name === "HTMLBlock" ||
          node.name === "CommentBlock" || node.name === "Comment" || node.name === "HTMLTag")) {
        protect(node.from, htmlCodeEnds.get(node.from) ?? node.to);
        return false;
      }
      if (source) {
        if (node.name === "Blockquote") mathContainers.push({ from: node.from, to: node.to });
        if (node.name === "ListItem") {
          const mark = node.node.getChild("ListMark");
          if (mark) mathContainers.push({ from: node.from, to: node.to, listMarkTo: mark.to });
        }
        if (node.name === "CodeBlock") {
          sourceBlocks.push({ from: node.from, to: node.to, indentedCode: true });
          return false;
        }
        const codeEnd = htmlCodeEnds.get(node.from);
        if (codeEnd !== undefined) {
          const nextLine = text.indexOf("\n", node.from);
          (nextLine < 0 || codeEnd <= nextLine ? protectInline : protect)(node.from, codeEnd);
          return false;
        }
        if (node.name === "HTMLBlock" || node.name === "CommentBlock" || node.name === "ProcessingInstructionBlock") {
          protect(node.from, node.to);
          return false;
        }
        if (node.name === "ObsidianWikilink" || node.name === "Comment" || node.name === "HTMLTag" ||
            node.name === "PandocAttribute" || node.name === "InlineCode" || node.name === "Entity" ||
            node.name === "Autolink" || node.name === "ProcessingInstruction" ||
            node.name === "DenseInlineSource") {
          protectInline(node.from, node.to);
          return false;
        }
      }
      if (node.name === "Escape" || node.name === "ObsidianWikilink") {
        // Inline math can contain Markdown escapes. Keep them available as
        // source text, while retaining their protection in the prose pass.
        inline.set(node.from, { to: node.to, kind: node.name === "Escape" ? "escape" : "wikilink" });
        return false;
      }
      if (node.name === "InlineCode" || node.name === "FencedCode" || node.name === "CodeBlock" || node.name === "Entity" ||
          node.name === "Autolink" ||
          (node.name === "LinkReference" && !text.startsWith("[^", node.from))) {
        protect(node.from, node.to);
        return false;
      }
      if (node.name === "Link" || node.name === "Image") {
        const image = node.name === "Image";
        if (image && text.startsWith("![[", node.from) && text.slice(node.to - 2, node.to) === "]]") {
          protectInline(node.from, node.to);
          return false;
        }
        const bare = source && image && !node.node.getChild("URL") ? bareImages.get(node.from) : undefined;
        if (bare) {
          protectInline(node.from, node.from + 2);
          protectInline(bare.from, bare.to);
        }
        const label = node.node.getChild("LinkLabel");
        if (label && label.to - label.from === 2) {
          protectInline(node.from, attributeEnd(image, node.to));
          return false;
        }
        const explicit = label || node.node.getChild("URL") || node.node.getChild("LinkTitle") ||
          ((scanCitekeys || source) && node.node.getChildren("LinkMark").some((mark) => text[mark.from] === "("));
        const unresolved = label && !image && !references.has(referenceKey(text.slice(label.from, label.to)));
        if (source && unresolved) {
          // Two undefined brackets can be LaTeX options. The lexical pass
          // may claim both together when they are arguments of a command.
          inline.set(node.from, { to: node.to, kind: "option" });
        }
        if (!source && unresolved) {
          // Unresolved [a][b] can also be consecutive LaTeX options. The
          // syntax scanner keeps both Markdown marks opaque to math.
          inline.set(node.from, { to: node.from + 1, kind: "reference" });
        } else if (explicit) {
          protectInline(node.from, node.from + (image ? 2 : 1));
        } else if (references.size && references.has(referenceKey(text.slice(node.from + (image ? 1 : 0), node.to)))) {
          protectInline(node.from, attributeEnd(image, node.to));
          return false;
        }
      }
      if (node.name === "LinkLabel" && (node.node.parent?.name === "Link" || node.node.parent?.name === "Image")) {
        const image = node.node.parent.name === "Image";
        const end = attributeEnd(image, node.to);
        if (source || image || references.has(referenceKey(text.slice(node.from, node.to)))) {
          protectInline(node.from - 1, end);
        } else {
          inline.set(node.from - 1, { to: end, kind: "reference" });
        }
        return false;
      }
      if (node.name !== "LinkMark" || text[node.from] !== "(") return;
      const owner = node.node.parent;
      if (owner?.name !== "Image" && owner?.name !== "Link") return;
      protectInline(node.from - 1, attributeEnd(owner.name === "Image", owner.to));
    },
    leave(node) {
      if (headingAttribute && /^(?:ATX|Setext)Heading[1-6]$/.test(node.name)) {
        protect(headingAttribute.from, headingAttribute.to);
        headingAttribute = undefined;
      }
    },
  });
  if (source) scanSourceTechnicalSyntax(text, sourceInline, sourceBlocks, inline, mathContainers, emit);
  else appendReadable(text.length);
  return pieces;
}

/** Leave citation keys readable while retaining the compilation syntax boundaries. */
export function maskTechnicalMarkdownForCitations(text: string, references?: ReadonlySet<string>): string {
  return splitTechnicalMarkdown(text, references, "citations")
    .map((piece) => piece.technical ? piece.text.replace(/[^\r\n]/g, "\u0000") : piece.text)
    .join("");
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

const PANDOC_NBSP_RE = /(\\\\)|\\[ \u00a0]/g;

function replacePandocNonBreakingSpaces(readable: string): string {
  return readable.replace(PANDOC_NBSP_RE, (_match, escapedBackslash: string | undefined) => escapedBackslash ?? "\u00a0");
}

/** Converts Pandoc non-breaking spaces (`\ `) outside protected technical
 * Markdown spans (code, math, paths, LaTeX commands, escapes, links/URLs)
 * into U+00A0 using the shared Chantier B splitter. */
export function normalizePandocNonBreakingSpaces(text: string, references?: ReadonlySet<string>): string {
  if (!text.includes("\\")) return text;
  return splitTechnicalMarkdown(text, references)
    .map((piece) => (piece.technical ? piece.text : replacePandocNonBreakingSpaces(piece.text)))
    .join("");
}

export function applyCompileTransforms(
  str: string,
  footnotePrefix: string,
  applyFrenchTypography = false,
  references?: ReadonlySet<string>,
): string {
  return splitTechnicalMarkdown(str, references).map((piece, index, pieces) => {
    if (piece.technical) return piece.text;
    const readable = replacePandocNonBreakingSpaces(stripWikilinks(renamespaceFootnotes(piece.text, footnotePrefix)));
    if (!applyFrenchTypography) return readable;
    const previous = pieces[index - 1];
    // The historical rule also inserts a space after the last character of
    // a token when the following punctuation belongs to prose.
    const spacing = previous?.technical && /[\wÀ-ÿ…!?.]$/.test(previous.text) && /^[;:!?]/.test(readable)
      ? "\u202f" : "";
    return spacing + frenchTypography(readable, false);
  }).join("");
}
