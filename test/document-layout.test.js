import test from "node:test";
import assert from "node:assert/strict";
import { createSourceAnchor } from "../src/services/source-anchor.js";
import { injectDocumentLayoutMarkers, documentLayoutBlocks } from "../src/services/document-layout.js";
import { resolveLayoutDirectiveContext } from "../src/utils/editor-layout-directives.js";

function anchor(text, value) {
  const start = text.indexOf(value);
  const result = createSourceAnchor(text, start, start + value.length);
  assert.ok(result);
  return result;
}

test("document layout: no override keeps the source byte-identical", () => {
  const markdown = "# Cours\n\nTexte.";
  assert.equal(injectDocumentLayoutMarkers(markdown, []), markdown);
});


test("document layout: questions expose a stable principal question line", () => {
  const markdown = "> [!questions]\n> 1. Pourquoi ?\n>    - Sous-question\n> 2. Quand ?";
  const blocks = documentLayoutBlocks(markdown);
  assert.equal(blocks.length, 1);
  assert.equal(blocks[0].role, "questions");
  assert.equal(markdown.slice(blocks[0].questionLineOffset, blocks[0].questionLineOffset + 15), "> 1. Pourquoi ?");
});

test("document layout: each principal question resolves its own anchor", () => {
  const markdown = "> [!questions]\n> 1. Première ?\n>    Continuation\n> 2. Deuxième ?\n>    - Sous-question\n> 3. Troisième ?";
  const second = resolveLayoutDirectiveContext(markdown, 4);
  const third = resolveLayoutDirectiveContext(markdown, 5);
  assert.equal(markdown.slice(second.question.anchor.startOffset, second.question.anchor.endOffset), "> 2. Deuxième ?");
  assert.equal(markdown.slice(third.question.anchor.startOffset, third.question.anchor.endOffset), "> 3. Troisième ?");
});

test("document layout: page break is a virtual marker before a real block", () => {
  const markdown = "Avant.\n\nAprès.";
  const override = { id: "p", file: "Cours.md", kind: "page-break-before", anchor: anchor(markdown, "Après.") };
  assert.match(injectDocumentLayoutMarkers(markdown, [override]), /FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE\n\nAprès\./);
});


test("document layout: a fenced code block is one complete pagination target", () => {
  const markdown = "```js\nconst answer = 42;\n```\n\nAprès.";
  const [code, paragraph] = documentLayoutBlocks(markdown);
  assert.equal(code.kind, "code");
  assert.equal(markdown.slice(code.startOffset, code.endOffset), "```js\nconst answer = 42;\n```");
  assert.equal(paragraph.kind, "paragraph");
});

test("document layout: response overrides and a page break coexist without touching source bytes", () => {
  const markdown = "---\ntitle: Lesson\n---\n\n> [!questions]\n> 1. Why?\n> 2. When?\n\nText.  \n";
  const before = Buffer.from(markdown);
  const overrides = [
    { id: "answer", file: "Lesson.md", kind: "answer-lines", anchor: anchor(markdown, "> 2. When?"), lines: 4 },
    { id: "break", file: "Lesson.md", kind: "page-break-before", anchor: anchor(markdown, "Text.  ") },
  ];
  const rendered = injectDocumentLayoutMarkers(markdown, overrides);
  assert.match(rendered, /> 2\. When\? FEUILLETS_LAYOUT_ANSWER_LINES_4/);
  assert.match(rendered, /FEUILLETS_LAYOUT_PAGE_BREAK_BEFORE\n\nText\.  /);
  assert.deepEqual(Buffer.from(markdown), before);
});

test("callout ranges follow CommonMark paragraph continuations and interruptions", () => {
  const cases = [
    ["Continuation", "blockquote", true],
    ["![Légende](illustration.png)", "blockquote", true],
    ["2. Numérotation non interruptive", "blockquote", true],
    ["    Continuation indentée", "blockquote", true],
    ["# Titre", "heading", false],
    ["- Liste", "list", false],
    ["1. Liste", "list", false],
    ["---", "hr", false],
    ["\n![Légende](illustration.png)", "image", false],
    ["\n> [!source] Deuxième bloc", "blockquote", false],
  ];
  for (const [tail, kind, continues] of cases) {
    const header = "  > [!source] Premier bloc";
    const source = `---\ntitle: T\n---\n\n${header}\n${tail}`;
    const blocks = documentLayoutBlocks(source);
    assert.deepEqual(blocks.map((block) => block.kind), continues ? [kind] : ["blockquote", kind], tail);
    assert.equal(source.slice(blocks[0].startOffset, blocks[0].endOffset), continues ? `${header}\n${tail}` : header);
  }
  const afterQuotedBlank = documentLayoutBlocks("> [!source] Titre\n>\nImage extérieure");
  assert.deepEqual(afterQuotedBlank.map((block) => block.kind), ["blockquote", "paragraph"]);
});

test("a lazy image is an independent anchor and gains a quote marker in rendered Markdown only", () => {
  const image = "![Légende](illustration.png)";
  const source = `> [!source] Document\n${image}\n\n# Suite`;
  const context = resolveLayoutDirectiveContext(source, 1);
  assert.equal(context.nestedImage.anchor.quote, image);
  assert.equal(context.block.anchor.quote, `> [!source] Document\n${image}`);
  const result = injectDocumentLayoutMarkers(source, [
    { id: "image", file: "Cours.md", kind: "image-layout", anchor: context.nestedImage.anchor, nested: true, widthPct: 50 },
  ]);
  assert.match(result, /> FEUILLETS_LAYOUT_IMAGE_WIDTH_50PCT\n>\n> !\[Légende\]/u);
  const displaced = source.replace("Document\n", "Document\n\n");
  assert.equal(injectDocumentLayoutMarkers(displaced, [
    { id: "image", file: "Cours.md", kind: "image-layout", anchor: context.nestedImage.anchor, nested: true, widthPct: 50 },
  ]), displaced);
});
