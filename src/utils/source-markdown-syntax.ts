import type { MarkdownParser } from "@lezer/markdown";
import { parseMarkdownWithBoundedDestinations } from "./markdown-destination-parser.js";

export interface SourceSpan { from: number; to: number }

/** Intersecting spans are combined, but adjacent spans keep their bounds.
 * The prose pass uses the opening bracket of a link as quote context. */
export function unionSourceSpans(spans: SourceSpan[]): SourceSpan[] {
  const result: SourceSpan[] = [];
  for (const { from, to } of spans.sort((a, b) => a.from - b.from)) {
    const last = result[result.length - 1];
    if (last && last.to > from) last.to = Math.max(last.to, to);
    else if (from < to) result.push({ from, to });
  }
  return result;
}

export function maskSourceSpans(text: string, spans: readonly SourceSpan[], fill = "\0"): string {
  const parts: string[] = [];
  let end = 0;
  for (const span of spans) {
    parts.push(text.slice(end, span.from), text.slice(span.from, span.to)
      .replace(/[^\r\n]+/g, (run) => fill.repeat(run.length)));
    end = span.to;
  }
  parts.push(text.slice(end));
  return parts.join("");
}

/** Let Markdown claim code, escapes and destinations before a marker can
 * open a comment. A comment ending beyond the current inline context also
 * takes precedence at the next block boundary, before a stray fence can
 * claim subsequent lines. The final tree is parsed from the masked source. */
export function obsidianCommentSpans(text: string, parser: MarkdownParser): SourceSpan[] {
  const comments: SourceSpan[] = [];
  let commentEnd = 0;
  const commentParser = parser.configure({
    defineNodes: ["ObsidianComment", { name: "ObsidianCommentBlock", block: true }],
    parseInline: [{
      name: "ObsidianComment",
      before: "BoundInlineParsing",
      parse(context, next, position) {
        if (position >= commentEnd) {
          if (next !== 37 || context.char(position + 1) !== 37) return -1;
          const closing = text.indexOf("%%", position + 2);
          commentEnd = closing < 0 ? text.length : closing + 2;
          comments.push({ from: position, to: commentEnd });
        }
        return context.addElement(context.elt("ObsidianComment", position, Math.min(commentEnd, context.end)));
      },
    }],
    parseBlock: [{
      name: "ObsidianCommentBlock",
      before: "IndentedCode",
      parse(context, line) {
        if (context.lineStart + line.pos >= commentEnd) return false;
        const from = context.lineStart + line.pos;
        while (context.lineStart + line.text.length < commentEnd && context.nextLine()) { /* consume the comment */ }
        if (commentEnd < context.lineStart + line.text.length) {
          context.parser.parseInline(line.text.slice(commentEnd - context.lineStart), commentEnd);
        }
        context.nextLine();
        context.addElement(context.elt("ObsidianCommentBlock", from, context.prevLineEnd()));
        return true;
      },
    }],
  });
  parseMarkdownWithBoundedDestinations(text, commentParser);
  return comments;
}

/** Keep internal comment lines blank for block parsing. On the closing
 * line, use neutral text when a visible suffix would otherwise become
 * indented code under the spaces replacing the comment. */
export function maskObsidianComments(text: string, spans: readonly SourceSpan[]): string {
  const parts: string[] = [];
  let end = 0;
  for (const span of spans) {
    const comment = text.slice(span.from, span.to);
    const lastLineStart = comment.lastIndexOf("\n") + 1;
    // Test the suffix at the marker. In particular a following %% is
    // non-blank, so short adjacent comments don't rescan the same line.
    const suffix = /[ \t\r]*(?=\n|$)/y;
    suffix.lastIndex = span.to;
    const fill = suffix.test(text) ? " " : "\0";
    parts.push(text.slice(end, span.from),
      comment.slice(0, lastLineStart).replace(/[^\r\n]+/g, (run) => " ".repeat(run.length)),
      comment.slice(lastLineStart).replace(/[^\r\n]+/g, (run) => fill.repeat(run.length)));
    end = span.to;
  }
  parts.push(text.slice(end));
  return parts.join("");
}

export interface SourceBlockSpan extends SourceSpan { indentedCode?: true }
export interface SourceMathContainer extends SourceSpan { listMarkTo?: number }

interface MathScope extends SourceMathContainer { indent: number; depth: number; parent?: MathScope }
interface MathLine {
  from: number; end: number; first: number; last: number; paragraphEnd: number;
  scope?: MathScope;
}
interface MathToken {
  from: number; to: number; line: number; kind: string; name?: string;
  first: boolean; last: boolean; childStart?: number;
}
interface MathGroup extends SourceSpan {
  scope?: MathScope;
  byScope: ReadonlyMap<MathScope | undefined, MathGroup>;
  openers: Map<string, number>;
  dollars: MathToken[];
  brackets: MathToken[];
  environments: MathToken[];
}

const horizontalSpace = (ch: string) => ch === " " || ch === "\t";
const mathTokenKey = (kind: string, name?: string) => name ?? (kind === "\\]" ? "\\[" : kind);

/** Resolve the actual container prefix on this line. Lezer may keep a
 * paragraph in a list or quote by lazy continuation, but a display
 * delimiter on a line without that prefix belongs to the enclosing scope.
 * Walking stops at the first missing prefix, even in a deeply nested tree. */
function mathLinePrefix(text: string, from: number, end: number, active: readonly MathScope[]) {
  let first = from;
  let column = 0;
  let scope: MathScope | undefined;
  const advance = () => { column += text[first++] === "\t" ? 4 - column % 4 : 1; };
  for (const candidate of active) {
    const { listMarkTo } = candidate;
    const base = column;
    if (listMarkTo === undefined) {
      while (first < end && horizontalSpace(text[first])) advance();
      if (text[first] !== ">") break;
      advance();
      if (horizontalSpace(text[first])) advance();
    } else if (from < listMarkTo && listMarkTo <= end) {
      // CommonMark's list padding is 1–4 columns. Further whitespace
      // starts at the same base as one column of padding.
      while (first < listMarkTo) advance();
      const afterMark = column;
      if (horizontalSpace(text[first])) advance();
      const padded = { first, column };
      while (column - afterMark < 5 && horizontalSpace(text[first])) advance();
      if (column - afterMark >= 5) {
        first = padded.first;
        column = padded.column;
        candidate.indent = afterMark + 1 - base;
      } else {
        candidate.indent = column - base;
      }
    } else {
      const required = base + candidate.indent;
      while (column < required && horizontalSpace(text[first])) advance();
      if (!candidate.indent || column < required) break;
    }
    scope = candidate;
  }
  return { first, scope };
}

/** A complete pair is owned by its endpoints. A nested Markdown node inside
 * it may be a TeX operator, so its boundaries do not split the pair.
 * Sibling containers and explicit code/HTML barriers still separate tokens.
 * Indented code stays masked, but can also be the indentation of TeX body
 * lines between two visible delimiters. */
export function sourceMathBlocks(
  text: string, containers: readonly SourceMathContainer[], blocks: readonly SourceBlockSpan[],
): SourceSpan[] {
  if (!/\$\$|\\(?:\[|begin\{)/.test(text)) return [];
  const lines: MathLine[] = [];
  const active: MathScope[] = [];
  let containerIndex = 0;
  for (const match of text.matchAll(/[^\n]*(?:\n|$)/g)) {
    if (!match[0]) break;
    const from = match.index;
    const end = from + match[0].length;
    while (active.length && active[active.length - 1].to <= from) active.pop();
    while (containers[containerIndex]?.from < end) {
      const container = containers[containerIndex++];
      while (active.length && active[active.length - 1].to <= container.from) active.pop();
      const parent = active[active.length - 1];
      active.push({ ...container, indent: 0, depth: (parent?.depth ?? 0) + 1, parent });
    }
    const prefix = active.length ? mathLinePrefix(text, from, end, active) : { first: from };
    let { first } = prefix;
    let last = end;
    while (first < last && /[ \t\0\r\n]/.test(text[first])) first++;
    while (last > first && /[ \t\0\r\n]/.test(text[last - 1])) last--;
    lines.push({ ...prefix, from, end, first, last, paragraphEnd: end });
  }
  let paragraphEnd = text.length;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (line.first === line.last) paragraphEnd = line.from;
    line.paragraphEnd = paragraphEnd;
  }

  const barriers = unionSourceSpans(blocks.filter((block) => !block.indentedCode));
  const groups: MathGroup[] = [];
  let byScope = new Map<MathScope | undefined, MathGroup>();
  let barrier = 0;
  let lineIndex = 0;
  const tokenPattern = /\${2,}|\\(?:([[\]])|(begin|end)\{([A-Za-z]+\*?)\}|[\\$])/g;
  for (const match of text.matchAll(tokenPattern)) {
    while (match.index >= lines[lineIndex].end) lineIndex++;
    const line = lines[lineIndex];
    const from = match.index;
    const to = from + match[0].length;
    const [kind, bracket, environment, name] = match;
    const first = from === line.first;
    const last = to === line.last;
    const isDollar = kind === "$$" && (first || last);
    const isBracket = bracket && (bracket === "[" ? first : last);
    if (!isDollar && !isBracket && !environment) continue;
    if (barriers[barrier]?.to <= from) {
      while (barriers[barrier]?.to <= from) barrier++;
      byScope = new Map();
    }
    const scope = line.scope;
    const key = mathTokenKey(kind, name);
    let group = byScope.get(scope);
    if (!group) {
      group = {
        from: Math.max(scope?.from ?? 0, barriers[barrier - 1]?.to ?? 0),
        to: Math.min(scope?.to ?? text.length, barriers[barrier]?.from ?? text.length),
        scope, byScope, openers: new Map(), dollars: [], brackets: [], environments: [],
      };
      groups.push(group);
      byScope.set(scope, group);
    }
    const token = { from, to, line: lineIndex, first, last, kind: environment || kind, name };
    if (((isDollar && first) || bracket === "[" || environment === "begin") && !group.openers.has(key)) {
      group.openers.set(key, from);
    }
    if (isDollar) group.dollars.push(token);
    else if (isBracket) group.brackets.push(token);
    else group.environments.push(token);
  }

  const result: SourceSpan[] = [];
  // Give local pairs priority. Unclaimed closers from child scopes become
  // available before the enclosing scope decides where its displays end.
  groups.sort((a, b) => (b.scope?.depth ?? 0) - (a.scope?.depth ?? 0));
  for (const group of groups) pairMathTokens(group, lines, result);
  return result;
}

function pairMathTokens(group: MathGroup, lines: readonly MathLine[], result: SourceSpan[]): void {
  const { dollars, brackets, environments, scope } = group;
  const add = (open: MathToken, to: number) => result.push({ from: open.from, to });
  const incomplete = (open: MathToken, next = group.to) =>
    add(open, Math.max(open.to, Math.min(next, group.to, lines[open.line].paragraphEnd)));
  const forwardCloser = (token: MathToken, family: "dollars" | "brackets" | "environments") => {
    if (!scope) return;
    const key = mathTokenKey(token.kind, token.name);
    const childStart = token.childStart ?? scope.from;
    // At most one closer per family per line can take this path. Each
    // forwarded token moves strictly up the hierarchy and stays in its
    // gap between explicit barriers.
    for (let parent = scope.parent;; parent = parent?.parent) {
      const enclosing = group.byScope.get(parent);
      const opening = enclosing?.openers.get(key);
      if (enclosing && opening !== undefined && opening < childStart && token.to <= enclosing.to) {
        enclosing[family].push({ ...token, first: false, childStart });
        return;
      }
      if (!parent) return;
    }
  };
  const hasContent = (line: MathLine | undefined) => !!line && line.first < line.last &&
    line.first >= group.from && line.first < group.to &&
    (!scope || !!line.scope && line.scope.from >= scope.from && line.scope.to <= scope.to);
  const looksLikeOpening = (token: MathToken) => token.first &&
    (!token.last || (!hasContent(lines[token.line - 1]) && hasContent(lines[token.line + 1])));

  dollars.sort((a, b) => a.from - b.from);
  brackets.sort((a, b) => a.from - b.from);
  environments.sort((a, b) => a.from - b.from);

  let open: MathToken | undefined;
  let usedAsClosing = false;
  for (let i = 0; i < dollars.length; i++) {
    const token = dollars[i];
    const next = dollars[i + 1];
    const laterClose = next?.last && next.line > token.line && !looksLikeOpening(next);
    const beginsNext = looksLikeOpening(token) && laterClose;
    if (open && token.last && !beginsNext) {
      add(open, token.to);
      // When both sides of a bare middle delimiter have the same topology,
      // it can also open the next block. Protect both plausible bodies.
      const ambiguous = laterClose && token.first &&
        hasContent(lines[token.line - 1]) === hasContent(lines[token.line + 1]);
      open = ambiguous ? token : undefined;
      usedAsClosing = Boolean(open);
    } else if (token.first) {
      if (open) incomplete(open, token.from);
      open = token;
      usedAsClosing = false;
    } else {
      forwardCloser(token, "dollars");
    }
  }
  if (open) {
    incomplete(open);
    if (open.last && !usedAsClosing) forwardCloser(open, "dollars");
  }

  open = undefined;
  for (const token of brackets) {
    if (token.kind === "\\[") {
      if (open) incomplete(open, token.from);
      open = token;
    } else if (open) {
      add(open, token.to);
      open = undefined;
    } else forwardCloser(token, "brackets");
  }
  if (open) incomplete(open);

  const stack: MathToken[] = [];
  for (const token of environments) {
    if (token.kind === "begin") stack.push(token);
    else if (stack[stack.length - 1]?.name === token.name) add(stack.pop()!, token.to);
    else if (token.last) forwardCloser(token, "environments");
  }
  for (let i = 0; i < stack.length; i++) {
    if (stack[i].first) incomplete(stack[i], stack[i + 1]?.from);
  }
}
