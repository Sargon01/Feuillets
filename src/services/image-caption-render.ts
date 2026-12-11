import { MarkdownRenderer, type App, type Component } from "obsidian";
import { createScopedElement } from "./citation-render-nodes.js";
import { flattenPandocCitationElementsForStaticRender } from "./pandoc-citation-preview.js";
import { protectCitationKeysForStaticMarkdown, STATIC_RENDER_ATTR, STATIC_RENDER_ATTR_VALUE } from "./pandoc-citation-static-csl.js";

/** Render inline captions together, using the same Markdown renderer as the
 * manuscript. The prefix keeps text such as "- panel" in an inline context. */
export async function renderImageCaptions(
  app: App,
  captions: readonly string[],
  sourcePath: string,
  component: Component,
  doc: Document,
): Promise<ReadonlyMap<number, HTMLElement>> {
  const result = new Map<number, HTMLElement>();
  if (!captions.length) return result;
  let prefix = "FEUILLETSCAPTION";
  while (captions.some((caption) => caption.includes(prefix))) prefix += "X";
  const holder = createScopedElement(doc, "div");
  holder.setAttribute(STATIC_RENDER_ATTR, STATIC_RENDER_ATTR_VALUE);
  const markdown = captions.map((caption, i) => `${prefix}${i}SLOT ${caption.replace(/\r?\n/g, " ")}`).join("\n\n");
  await MarkdownRenderer.render(app, protectCitationKeysForStaticMarkdown(markdown), holder, sourcePath, component);
  flattenPandocCitationElementsForStaticRender(holder);
  const marker = new RegExp(`^${prefix}(\\d+)SLOT `);
  for (const paragraph of Array.from(holder.querySelectorAll("p"))) {
    const first = paragraph.firstChild;
    const match = first?.nodeType === 3 ? marker.exec(first.nodeValue ?? "") : null;
    if (!match || !first) continue;
    first.nodeValue = (first.nodeValue ?? "").slice(match[0].length);
    result.set(Number(match[1]), paragraph);
  }
  return result;
}
