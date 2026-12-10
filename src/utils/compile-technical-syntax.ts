import {
  maskSourceSpans, sourceMathBlocks, unionSourceSpans, type SourceBlockSpan, type SourceMathContainer, type SourceSpan,
} from "./source-markdown-syntax.js";

/** Source-only protections applied after Markdown has identified its own syntax. */
const LATEX_ARGUMENT_COMMANDS =
  /\\(?:label|ref|eqref|pageref|cite|citet|citep|includepdf|includegraphics|input|include|bibliography|bibliographystyle|pagestyle|thispagestyle|begin|end|addcontentsline|vspace|hspace|newcommand|renewcommand)(?![A-Za-z])\*?/y;

const URL = /(?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)[^\s<>"`{}]+/iy;
const PATH = /(?:[A-Za-z]:[\\/]|\\\\(?=[\w.-]+\\)|\/(?!\/)|(?:~|\.{1,2})\/)(?:\\[ \u00a0]|[^\s<>"`()[\]{}])*/uy;
const SOURCE_URL = new RegExp(URL.source.replace("[^", "[^\\0"), URL.flags);
const SOURCE_PATH = new RegExp(PATH.source.replace("[^", "[^\\0"), PATH.flags);
const SOURCE_LATEX_COMMAND = /\\[A-Za-z]+\*?/y;
const RELATIVE_FILE_PATH = /(?:[\p{L}\p{N}_.'’-]+\/)+(?:\\[ \u00a0]|[\p{L}\p{N}_.'’-])+\.[\p{L}\p{N}]+/uy;
const DOCUMENT_EXTENSION = /\.(?:md|txt|pdf|docx|odt|tex|bib|csl)(?![\p{L}\p{N}_])/iu;
const DOCUMENT_FILENAME = new RegExp("[\\p{L}\\p{N}_.'’-]+" + DOCUMENT_EXTENSION.source, "iuy");
const SOURCE_SCAN_TRIGGER = new RegExp(
  String.raw`[/@$\\{]|\[\^|[0-9]:|:::| {2}\r?\n|mailto:|www\.|` + DOCUMENT_EXTENSION.source, "iu",
);
const PANDOC_DIV_FENCE = /[ \t]*(?:>[ \t]*)*:{3,}(?=[ \t{\r\n]|$)[^\r\n]*/y;
const MARKDOWN_HARD_BREAK = / {2,}(?=\r?\n)/y;
const TIME = /\d{1,2}:\d{2}(?::\d{2})?(?!\w)/y;
// Same unbraced word/internal-punctuation rules as the Pandoc citation parser.
// The braced alternative stops at the first brace or whitespace on failed input.
const CITEKEY = /@(?:\{[^{}\s[\]@,;]+\}|\w+(?:[:.#$%&+?<>/~-]\w+)*)/y;
const ESCAPED_BRACKETS = /\\\[[^[\]\r\n]*\]/y;
const FOOTNOTE_MARKER = /\[\^[^[\]\r\n]+\]/y;
const ATTRIBUTE_ID = /\{#[\p{L}\p{N}_][\p{L}\p{N}_.:/-]*(?=[ \t}]|$)/uy;
const ARGUMENT_SPACE = /[ \t\r\n]*/y;
const WORD_CHAR = /[\p{L}\p{N}_]/u;
const WHITESPACE = /\s/;
const PATH_TOKEN_CHAR = /[\p{L}\p{N}_.+-]/u;

export type InlineMarkdownSpan = { to: number; kind: "escape" | "wikilink" | "reference" | "option" };

function endOfMatch(pattern: RegExp, text: string, from: number): number {
  pattern.lastIndex = from;
  return pattern.test(text) ? pattern.lastIndex : from;
}

function latexArgumentEnd(text: string, from: number): number {
  const close = [text[from] === "{" ? "}" : "]"];
  for (let i = from + 1; i < text.length; i++) {
    const ch = text[i];
    if (ch === "\\") {
      i++;
    } else if (ch === close[close.length - 1]) {
      close.pop();
      if (!close.length) return i + 1;
    } else if (ch === "{") {
      close.push("}");
    } else if (ch === "[" && close[close.length - 1] === "]") {
      close.push("]");
    }
  }
  // An incomplete argument is ambiguous. Preserve the rest of this paragraph,
  // both to avoid editing the argument and to avoid retrying every inner opener.
  return text.length;
}

function latexCommandEnd(
  text: string, from: number, preserveSource: boolean, inline: ReadonlyMap<number, InlineMarkdownSpan>, offset: number,
): number {
  let end = endOfMatch(preserveSource ? SOURCE_LATEX_COMMAND : LATEX_ARGUMENT_COMMANDS, text, from);
  if (end === from) return from;
  while (end < text.length) {
    const arg = endOfMatch(ARGUMENT_SPACE, text, end);
    const option = preserveSource ? inline.get(offset + arg) : undefined;
    if (option?.kind === "option") {
      end = option.to - offset;
      continue;
    }
    if (text[arg] !== "{" && text[arg] !== "[") break;
    // Keep Markdown’s note and wikilink openers available to compilation.
    if (text[arg] === "[" && (text[arg + 1] === "^" || text[arg + 1] === "[")) break;
    end = latexArgumentEnd(text, arg);
  }
  return end;
}

type MathDelimiter = "$" | "$$" | "\\(" | "\\[";

// Positive means a closing position. A negative index marks where a
// blocked search can retry. Zero means no closure before the paragraph ends.
function findMathEnd(
  text: string,
  from: number,
  delimiter: MathDelimiter,
  inline: ReadonlyMap<number, InlineMarkdownSpan>,
  offset: number
): number {
  const texClose = delimiter === "\\(" ? ")" : delimiter === "\\[" ? "]" : "";
  const display = delimiter === "$$";
  const lineEnd = display && atLineEnd(text, from + 2);

  for (let i = from + delimiter.length; i < text.length; i++) {
    const span = inline.get(offset + i);
    if (span?.kind === "reference") return -i;
    if (span?.kind === "wikilink") {
      i = span.to - offset - 1;
    } else if (text[i] === "\\") {
      if (texClose && text[i + 1] === texClose) return i + 2;
      i++;
    } else if (!texClose && text[i] === "$") {
      const start = i;
      while (text[i + 1] === "$") i++;
      const size = i - start + 1;
      if (display && size === 2) {
        // A display opener at the end of a line must not borrow the
        // opening delimiter of a later inline display.
        if (lineEnd && WHITESPACE.test(text[start - 1]) && /^[\p{L}\p{N}\\{]/u.test(text[i + 1] ?? "")) return -start;
        return i + 1;
      }
      if (!display && size === 1) {
        const after = text[i + 1] ?? "";
        if (!WHITESPACE.test(text[start - 1]) && !/\d/.test(after)) return i + 1;
        // A non-closing dollar that can open a new span (including a
        // currency prefix) must not be used to reach into a later formula.
        if (after && !WHITESPACE.test(after)) return -start;
      }
    }
  }
  return 0;
}

function lineContentEnd(text: string, from: number): number {
  let end = from;
  while (text[end] === " " || text[end] === "\t") end++;
  return end;
}

function atLineEnd(text: string, from: number): boolean {
  const end = lineContentEnd(text, from);
  return end === text.length || text[end] === "\n" || text.startsWith("\r\n", end);
}

function latexEnvironmentEnds(text: string): ReadonlyMap<number, number> {
  const opens: { name: string; from: number }[] = [];
  const ends = new Map<number, number>();
  for (const token of text.matchAll(/\\\\|\\(begin|end)\{([A-Za-z]+\*?)\}/g)) {
    const [, command, name] = token;
    if (command === "begin") opens.push({ name, from: token.index });
    if (command === "end" && opens[opens.length - 1]?.name === name) {
      ends.set(opens.pop()!.from, token.index + token[0].length);
    }
  }
  return ends;
}

function scanParagraph(
  text: string,
  offset: number,
  inline: ReadonlyMap<number, InlineMarkdownSpan>,
  protect: (from: number, to: number) => void,
  protectCitekeys: boolean,
  preserveSource: boolean,
): void {
  // A failed search rules out another attempt with the same delimiter
  // before the boundary it reached. Successful spans are consumed outright.
  const retryFrom = new Map<MathDelimiter, number>();
  const environments = preserveSource && text.includes("\\begin{") ? latexEnvironmentEnds(text) : undefined;
  for (let i = 0; i < text.length;) {
    if (preserveSource && text[i] === "\0") {
      do { i++; } while (text[i] === "\0");
      continue;
    }
    if (preserveSource && (i === 0 || text[i - 1] === "\n")) {
      const fenceEnd = endOfMatch(PANDOC_DIV_FENCE, text, i);
      if (fenceEnd > i) {
        protect(offset + i, offset + fenceEnd);
        i = fenceEnd;
        continue;
      }
    }
    const span = inline.get(offset + i);
    if (span?.kind === "wikilink") {
      i = span.to - offset;
      continue;
    }
    if (span?.kind === "reference") {
      protect(offset + i, span.to);
      i = span.to - offset;
      continue;
    }

    const ch = text[i];
    const next = text[i + 1];
    if (ch === "[" && next === "^") {
      const noteEnd = endOfMatch(FOOTNOTE_MARKER, text, i);
      if (noteEnd > i) {
        const end = preserveSource && text[noteEnd] === ":" ? noteEnd + 1 : noteEnd;
        if (!protectCitekeys || preserveSource) protect(offset + i, offset + end);
        i = end;
        continue;
      }
    }
    const previous = text[i - 1] ?? "";
    const boundary = !WORD_CHAR.test(previous) && previous !== "\\";
    let end = environments?.get(i) ?? i;
    if (preserveSource && ch === " " && previous !== " ") end = endOfMatch(MARKDOWN_HARD_BREAK, text, i);
    if (end === i && boundary && !PATH_TOKEN_CHAR.test(previous) && ch !== "$" && ch !== "@") {
      end = endOfMatch(preserveSource ? SOURCE_URL : URL, text, i);
      if (end === i && previous !== "/") end = endOfMatch(preserveSource ? SOURCE_PATH : PATH, text, i);
      if (preserveSource && end === i && previous !== "/" && previous !== "'" && previous !== "’" && WORD_CHAR.test(ch)) {
        end = endOfMatch(RELATIVE_FILE_PATH, text, i);
        if (end === i) end = endOfMatch(DOCUMENT_FILENAME, text, i);
      }
      if (end === i && /\d/.test(ch)) end = endOfMatch(TIME, text, i);
    }
    if (protectCitekeys && end === i && ch === "@" && boundary) end = endOfMatch(CITEKEY, text, i);
    if (end === i && ch === "{" && next === "#") end = endOfMatch(ATTRIBUTE_ID, text, i);
    if (end === i && ch === "\\") {
      if (preserveSource && (next === " " || next === "\u00a0")) end = i + 2;
      else if (boundary || preserveSource) end = latexCommandEnd(text, i, preserveSource, inline, offset);
    }

    let delimiter: MathDelimiter | undefined;
    let tokenEnd = i + 1;
    if (end === i && ch === "$") {
      while (text[tokenEnd] === "$") tokenEnd++;
      if (tokenEnd === i + 2) delimiter = "$$";
      if (tokenEnd === i + 1 && next && !WHITESPACE.test(next)) delimiter = "$";
    } else if (end === i && ch === "\\") {
      if (next === "(") delimiter = "\\(";
      if (next === "[") delimiter = "\\[";
    }
    if (delimiter && i >= (retryFrom.get(delimiter) ?? 0)) {
      const close = findMathEnd(text, i, delimiter, inline, offset);
      if (close > 0) end = close;
      else retryFrom.set(delimiter, close === 0 ? text.length : -close);
    }
    if (end === i && span?.kind === "escape") {
      if (!protectCitekeys && delimiter === "\\[") end = endOfMatch(ESCAPED_BRACKETS, text, i);
      if (end === i) end = span.to - offset;
    }

    if (end > i) {
      protect(offset + i, offset + end);
      i = end;
    } else {
      i = tokenEnd;
    }
  }
}

/** Scan Markdown gaps, retaining original UTF-16 offsets. Blank lines and
 * blockquote boundaries stop a math/LaTeX candidate without consuming input. */
export function scanTechnicalSyntax(
  source: string,
  from: number,
  to: number,
  inline: ReadonlyMap<number, InlineMarkdownSpan>,
  emit: (from: number, to: number, technical: boolean) => void,
  protectCitekeys = true,
  preserveSource = false,
): void {
  const text = source.slice(from, to);
  if (!inline.size && !(preserveSource ? SOURCE_SCAN_TRIGGER : /[:/@$\\{.]/).test(text)) {
    if (from < to) emit(from, to, false);
    return;
  }
  let paragraph = 0;
  let previousQuote = 0;
  let start = from;
  const protect = (left: number, right: number) => {
    if (start < left) emit(start, left, false);
    emit(left, right, true);
    start = right;
  };
  for (const line of text.matchAll(/[^\n]+(?:\n|$)|\n/g)) {
    const prefix = /^[ \t]*(?:>[ \t]*)*/.exec(line[0])![0];
    const quote = prefix.length - prefix.replace(/>/g, "").length;
    const blank = /^\s*$/.test(line[0].slice(prefix.length));
    if (blank || (line.index > 0 && quote !== previousQuote)) {
      const scanFrom = Math.max(paragraph, start - from);
      if (scanFrom < line.index) scanParagraph(text.slice(scanFrom, line.index), from + scanFrom, inline, protect, protectCitekeys, preserveSource);
      paragraph = blank ? line.index + line[0].length : line.index;
    }
    previousQuote = quote;
  }
  const scanFrom = Math.max(paragraph, start - from);
  scanParagraph(text.slice(scanFrom), from + scanFrom, inline, protect, protectCitekeys, preserveSource);
  if (start < to) emit(start, to, false);
}

/** Scan source syntax against the fixed-width Markdown view. Delimiters in
 * opaque spans cannot match. A final interval union retains the full span
 * even when a TeX, URL, or other lexical match crosses one of its edges. */
export function scanSourceTechnicalSyntax(
  text: string,
  inline: SourceSpan[],
  blocks: SourceBlockSpan[],
  markers: ReadonlyMap<number, InlineMarkdownSpan>,
  containers: SourceMathContainer[],
  emit: (from: number, to: number, technical: boolean) => void,
): void {
  const markdown = unionSourceSpans([...inline, ...blocks]);
  const view = markdown.length ? maskSourceSpans(text, markdown) : text;
  const maths = sourceMathBlocks(view, containers, blocks);
  const lexical: SourceSpan[] = [];
  const record = (from: number, to: number, technical: boolean) => {
    if (technical) lexical.push({ from, to });
  };
  let end = 0;
  for (const { from, to } of unionSourceSpans([...blocks, ...maths])) {
    if (end < from) scanTechnicalSyntax(view, end, from, markers, record, true, true);
    end = to;
  }
  if (end < text.length) scanTechnicalSyntax(view, end, text.length, markers, record, true, true);

  const escapes: SourceSpan[] = [];
  for (const [from, marker] of markers) if (marker.kind === "escape") escapes.push({ from, to: marker.to });
  const protectedSpans = unionSourceSpans([...markdown, ...maths, ...lexical,
    ...escapes]);
  end = 0;
  for (const { from, to } of protectedSpans) {
    if (end < from) emit(end, from, false);
    emit(from, to, true);
    end = to;
  }
  if (end < text.length) emit(end, text.length, false);
}
