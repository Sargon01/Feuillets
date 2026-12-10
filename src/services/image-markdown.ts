import { parseMarkdownWithBoundedDestinations } from "../utils/markdown-destination-parser.js";
import type { SyntaxNode } from "@lezer/common";

/**
 * Shared image-Markdown semantics: one parser, one formatter, reused by
 * Continu's inline renderer (utils/cm-scrivenings-markdown.ts), the Pandoc
 * package's media collector (services/compile-export.ts), and the
 * add/edit/remove image-caption editor actions — instead of several
 * incompatible ad-hoc regexes.
 *
 * Canonical syntax (the Markdown source is the only source of truth — never
 * YAML, sidecar metadata, or custom HTML):
 *   ![[image.png]]                       plain embed
 *   ![](image.png)                       plain embed
 *   ![[image.png|300]]                   plain embed, explicit width
 *   ![[image.png|300x200]]               plain embed, explicit width/height
 *   ![Caption](image.png)                captioned
 *   ![Caption](<Pasted image ....png>)   captioned, target contains spaces
 *   ![Caption](folder/image%20name.png)  captioned, URI-encoded target
 *
 * A wikilink's numeric alias (`|300`, `|300x200`) is always a size, never a
 * caption — this mirrors exactly the rule export-render.ts's `realCaption`
 * already applies to Obsidian's own rendered `alt` attribute.
 */

export type ImageMarkdownSyntax = "wikilink" | "markdown";

export interface ParsedImageMarkdown {
  syntax: ImageMarkdownSyntax;
  /** Raw target/destination exactly as written (angle brackets stripped,
   * still URI-encoded if it was) — never decoded here; decoding is a
   * resolution-time concern (see the existing `decodeURIComponent`
   * fallbacks in scrivenings-view.ts and compile-export.ts). */
  target: string;
  /** Real caption text, present only for the standard Markdown syntax with
   * non-empty alt text — never a numeric wikilink alias. */
  caption?: string;
  /** Raw optional title, including its original Markdown delimiters. */
  title?: string;
  /** Raw Pandoc attribute suffix, including any separating whitespace. */
  attributes?: string;
  /** Original text from `(` through the closing `)` when spelling differs from the canonical form. */
  destinationAndTitle?: string;
  width?: number;
  height?: number;
}

const WIKILINK_SIZE_RE = /^([0-9]+)(?:x([0-9]+))?$/;

function parseWikilinkAlias(alias: string): { width?: number; height?: number } {
  const match = WIKILINK_SIZE_RE.exec(alias);
  if (!match) return {};
  const width = Number(match[1]);
  const height = match[2] === undefined ? undefined : Number(match[2]);
  return {
    ...(Number.isFinite(width) ? { width } : {}),
    ...(height !== undefined && Number.isFinite(height) ? { height } : {}),
  };
}

/** Strips one layer of CommonMark angle-bracket destination wrapping
 * (`<target>` -> `target`) — a destination that isn't wrapped is returned
 * trimmed and otherwise untouched. */
export function stripAngleBrackets(destination: string): string {
  const trimmed = destination.trim();
  if (trimmed.length >= 2 && trimmed.startsWith("<") && trimmed.endsWith(">")) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

/**
 * Parses ONE full image embed, given exactly its text (e.g. an already
 * `.trim()`-ed source line — callers own locating that substring). `null`
 * for anything that is not a recognized image embed at all; callers that
 * only want to treat known raster extensions as images still check the
 * target's extension themselves (this parser is syntax-only, extension-
 * agnostic, so it stays reusable for callers with different extension
 * policies).
 */
export function parseImageMarkdown(embed: string, preserveCaptionEscapes = false): ParsedImageMarkdown | null {
  const trimmed = embed.trim();
  if (trimmed.startsWith("![[") && trimmed.endsWith("]]")) {
    const inner = trimmed.slice(3, -2);
    const pipe = inner.indexOf("|");
    const target = (pipe < 0 ? inner : inner.slice(0, pipe)).trim();
    if (!target) return null;
    const size = pipe < 0 ? {} : parseWikilinkAlias(inner.slice(pipe + 1).trim());
    return { syntax: "wikilink", target, ...size };
  }
  if (!trimmed.startsWith("![") || !trimmed.includes("](")) return null;

  const image = parseMarkdownWithBoundedDestinations(trimmed).topNode.firstChild?.firstChild;
  if (image?.name === "Image" && image.from === 0 && image.getChild("URL")) {
    return parseMarkdownImageNode(trimmed, image, trimmed.length, preserveCaptionEscapes);
  }

  // Feuillets already accepts bare paths containing spaces in standalone
  // images. Keep that fallback for paths that CommonMark does not parse.
  const bare = bareMarkdownImageParts(trimmed);
  if (!bare) return null;
  const source = trimmed.slice(2, bare.captionEnd);
  const caption = preserveCaptionEscapes ? source : unescapeImageCaption(source);
  return { syntax: "markdown", target: bare.target, ...(caption ? { caption } : {}) };
}

/** Source boundary for the existing standalone-image fallback. The caller
 * supplies the exact trimmed line, after excluding code and comments. */
export function bareMarkdownImageParts(line: string): { captionEnd: number; target: string } | null {
  if (!line.startsWith("![") || !line.endsWith(")")) return null;
  const captionEnd = findUnescapedCaptionEnd(line, 2);
  if (captionEnd < 0) return null;
  const target = stripAngleBrackets(line.slice(captionEnd + 2, -1));
  return target ? { captionEnd, target } : null;
}

/** Reads an inline image already located by the shared Markdown grammar. */
export function parseMarkdownImageNode(text: string, image: SyntaxNode, end: number, preserveCaptionEscapes = false): ParsedImageMarkdown | null {
  const url = image.getChild("URL");
  if (!url) return null;
  const suffixEnd = pandocImageAttributeEnd(text, image.to);
  if (suffixEnd !== end) return null;
  const target = stripAngleBrackets(text.slice(url.from, url.to));
  if (!target) return null;
  const open = image.getChildren("LinkMark").find((mark) => text[mark.from] === "(");
  if (!open) return null;
  const source = text.slice(image.from + 2, open.from - 1);
  const caption = preserveCaptionEscapes ? source : unescapeImageCaption(source);
  const title = image.getChild("LinkTitle");
  const attributes = text.slice(image.to, suffixEnd);
  const originalTail = text.slice(open.from, image.to);
  return {
    syntax: "markdown",
    target,
    ...(caption ? { caption } : {}),
    ...(title ? { title: text.slice(title.from, title.to) } : {}),
    ...(attributes ? { attributes } : {}),
    ...(originalTail !== `(${formatImageTarget(target)})` || attributes ? { destinationAndTitle: originalTail } : {}),
  };
}

/** End of one optional Pandoc attribute block after an image. Treat the
 * entire suffix as syntax, including opaque IDs and quoted values. */
export function pandocImageAttributeEnd(text: string, from: number): number {
  const opening = /[ \t]*\{/y;
  opening.lastIndex = from;
  if (!opening.exec(text)) return from;

  // Pandoc attributes are identifiers, classes, key/value pairs, or "-".
  // A brace-delimited remark on the same line remains ordinary prose.
  const attribute = /(?:[#.][^{}\s"]+|[\p{L}\p{N}_:.-]+=(?:"(?:[^"\\\r\n]|\\[^\r\n])*"|'(?:[^'\\\r\n]|\\[^\r\n])*'|(?:[^{}"'\\\s]|\\[^\r\n])+)|-)(?=[ \t}])/uy;
  const separator = /[ \t]*(\})?/y;
  separator.lastIndex = opening.lastIndex;
  separator.exec(text);
  let position = separator.lastIndex;
  while (true) {
    attribute.lastIndex = position;
    if (!attribute.exec(text)) return from;
    separator.lastIndex = attribute.lastIndex;
    const end = separator.exec(text);
    if (end?.[1]) return separator.lastIndex;
    position = separator.lastIndex;
  }
}

/** Locates a trailing Pandoc attribute block `{...}` at the end of a heading text slice. */
export function trailingHeadingAttributeStart(text: string): number {
  const trimmedEnd = text.replace(/[ \t]+$/u, "");
  if (!trimmedEnd.endsWith("}")) return -1;
  const openBrace = trimmedEnd.lastIndexOf("{");
  if (openBrace < 0) return -1;
  let attrStart = openBrace;
  while (attrStart > 0 && (trimmedEnd[attrStart - 1] === " " || trimmedEnd[attrStart - 1] === "\t")) {
    attrStart--;
  }
  return pandocImageAttributeEnd(trimmedEnd, attrStart) === trimmedEnd.length ? attrStart : -1;
}

/** CommonMark punctuation escapes are decoded for lookup only. */
export function markdownImageLinkpath(target: string): string {
  return target.replace(/\\([!-/:-@[-`{-~])/g, "$1");
}

export function imageLinkpath(image: ParsedImageMarkdown): string {
  return image.syntax === "markdown" ? markdownImageLinkpath(image.target) : image.target;
}

/**
 * Index of the `]` that closes the `[...]` caption span starting at
 * `start`, or `-1` if none exists. A deterministic scanner, not a full
 * Markdown parser: it only needs to (a) skip a backslash-escaped character
 * — so an escaped `\]` is never mistaken for the real terminator, even when
 * immediately followed by `(` (e.g. a caption containing the literal text
 * `]( `) — and (b) require the candidate `]` to be immediately followed by
 * `(`, exactly the shape `formatCaptionedImageMarkdown` always produces.
 */
function findUnescapedCaptionEnd(text: string, start: number): number {
  let i = start;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "\\") {
      i += 2; // the escaped character itself is never structural here
      continue;
    }
    if (ch === "]" && text[i + 1] === "(") return i;
    i += 1;
  }
  return -1;
}

/** True when `target` needs `<...>` CommonMark destination wrapping to stay
 * parseable as a single, unambiguous destination — currently: any
 * whitespace. Obsidian does not accept a bare, unencoded space there. */
export function imageTargetNeedsAngleBrackets(target: string): boolean {
  return /\s/.test(target);
}

/** `target` as it must appear between the parentheses of a Markdown image
 * destination: wrapped in `<...>` only when required. */
export function formatImageTarget(target: string): string {
  return imageTargetNeedsAngleBrackets(target) ? `<${target}>` : target;
}

/** Escapes the three characters that would otherwise be structurally
 * significant once the result is re-parsed:
 * - `\` (would escape whatever follows);
 * - `]` (could close the caption early — see `findUnescapedCaptionEnd`);
 * - `[` (only actually ambiguous as the very first character, where an
 *   unescaped one would make the result start with `![[`, indistinguishable
 *   from a wikilink embed — escaped everywhere for a single, uniform rule
 *   rather than a leading-position special case).
 * Accents, Unicode, French punctuation, apostrophes and parentheses need no
 * escaping inside `[...]` and are left exactly as typed — parentheses are
 * only ever structural inside the destination `(...)`, never inside the
 * caption span itself. Order matters: backslashes first, so the backslashes
 * this function itself introduces are never re-escaped. */
export function escapeImageCaption(caption: string): string {
  return caption.replace(/\\/g, "\\\\").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

/** Inverse of `escapeImageCaption`: `\[` -> `[`, `\]` -> `]`, `\\` -> `\`,
 * scanned left to right so a doubled backslash is never mistaken for two
 * separate escapes. */
export function unescapeImageCaption(caption: string): string {
  return caption.replace(/\\([\\[\]])/g, "$1");
}

/** `![[target]]` — the plain, Obsidian-native embed form. */
export function formatPlainImageMarkdown(target: string): string {
  return `![[${target}]]`;
}

/** `![Caption](target)`, angle-bracket-wrapping `target` when it contains
 * whitespace and escaping `caption` — never `![Caption](target with spaces)`,
 * which Obsidian would misparse. */
export function formatCaptionedImageMarkdown(target: string, caption: string): string {
  return `![${escapeImageCaption(caption)}](${formatImageTarget(target)})`;
}

/** Caption edits splice around the original destination, title and suffix. */
export function formatImageWithCaption(image: ParsedImageMarkdown, caption: string): string {
  if (image.destinationAndTitle !== undefined) {
    return `![${escapeImageCaption(caption)}]${image.destinationAndTitle}${image.attributes ?? ""}`;
  }
  return formatCaptionedImageMarkdown(image.target, caption);
}

const FENCE_LINE_RE = /^(```|~~~)/;

/**
 * Every image embed found in a whole Markdown document — reuses
 * `parseImageMarkdown()` for each candidate line, never a second,
 * incompatible embed syntax. Same one-embed-per-whole-line convention
 * already used throughout Feuillets (Continu's `parseImageLine`,
 * cm-scrivenings-markdown.ts; the normal editor's own widget,
 * cm-editor-image-caption.ts): a line only counts when its ENTIRE trimmed
 * text is one recognized image embed — this is also what makes inline-code
 * (`` `![[photo.jpg]]` ``) safe with NO separate detection: the leading
 * backtick already fails `parseImageMarkdown`'s own strict `![[`/`![`
 * prefix check.
 *
 * Lines inside a FENCED code block are skipped — any line starting with
 * ` ``` ` or `~~~` toggles fence state. This is a deliberate simplification
 * (a real CommonMark fence also requires the SAME character and at least
 * the SAME length to close) rather than a full fence parser: correct for
 * every ordinary fenced block, and this module has no Lezer/syntax-tree
 * access to do better outside a live CodeMirror instance — exactly why this
 * helper exists instead of reusing Continu's own AST-based fence detection
 * (cm-scrivenings-markdown.ts), which requires a live EditorState this
 * module never has (it is read straight from a file's on-disk content).
 *
 * Never a stale-cache concern: this reads the CONTENT the caller already
 * has (see resolveImageResourceFileMove(), services/image-resources.ts),
 * never `metadataCache`.
 */
export function findImageEmbedsInMarkdown(content: string): ParsedImageMarkdown[] {
  const embeds: ParsedImageMarkdown[] = [];
  let inFence = false;
  for (const rawLine of content.split("\n")) {
    const line = rawLine.trim();
    if (FENCE_LINE_RE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const parsed = parseImageMarkdown(line);
    if (parsed) embeds.push(parsed);
  }
  return embeds;
}
