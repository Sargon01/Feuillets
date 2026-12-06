import { parser, type MarkdownParser } from "@lezer/markdown";

/**
 * Lezer retries a bare destination at each `](`, even when every retry
 * reaches the end of the same token. Pair parentheses once per token and
 * neutralize only openers that cannot finish a bare destination or title.
 * The view has the same UTF-16 offsets. Callers must read the original text.
 */
export function parseMarkdownWithBoundedDestinations(text: string, markdownParser: MarkdownParser = parser) {
  if (!text.includes("](")) return markdownParser.parse(text);
  const tokens = /[^ \t\r\n]+/g;
  const whitespace = /[ \t\r\n]*/y;
  const chunks: string[] = [];
  let copied = 0;
  for (const token of text.matchAll(tokens)) {
    const value = token[0];
    const first = value.indexOf("](");
    if (first < 0 || value.indexOf("](", first + 2) < 0) continue;
    const end = token.index + value.length;
    whitespace.lastIndex = end;
    whitespace.exec(text);
    // A blockquote marker can disappear before Lezer sees a continued title.
    if (/[)"'(>]/.test(text[whitespace.lastIndex] ?? "")) continue;

    const openings: number[] = [];
    for (let i = 0; i < value.length; i++) {
      if (value[i] === "\\") i++;
      else if (value[i] === "(") openings.push(i);
      else if (value[i] === ")") openings.pop();
    }
    for (const i of openings) {
      if (value[i - 1] !== "]" || i + 1 === value.length || value[i + 1] === "<") continue;
      const offset = token.index + i;
      chunks.push(text.slice(copied, offset), "\0");
      copied = offset + 1;
    }
  }

  if (!chunks.length) return markdownParser.parse(text);
  chunks.push(text.slice(copied));
  return markdownParser.parse(chunks.join(""));
}
