import test from "node:test";
import assert from "node:assert/strict";
import { Document, Packer, AlignmentType } from "docx";
import JSZip from "jszip";
import { blockToParagraphs, inlineChildren, captionParagraphFor, headingPageBreakBefore } from "../src/services/docx-blocks.js";
import { citationParagraphStyle } from "../src/services/export-docx.js";

/* Faux nœuds DOM : uniquement l'interface réellement consommée par le module. */
const texte = (s) => ({ nodeType: 3, nodeValue: s });
const el = (tagName, props = {}) => ({
  nodeType: 1,
  tagName,
  childNodes: props.childNodes || props.children || [],
  children: props.children || [],
  textContent: props.textContent || "",
  getAttribute: (k) => (props.attrs || {})[k] ?? null,
  classList: { contains: (c) => (props.classes || []).includes(c) },
  querySelector: (sel) =>
    (props.children || []).find((c) => c.tagName && c.tagName.toLowerCase() === sel) || null,
});
const p = (children) => el("P", { childNodes: children, children });

const TPL = { key: "classique", label: "Classique", align: "justify", indent: true };
const noFootnotes = new Map();

test("DOCX: external hyperlinks have relationships in the body and in footnotes", async () => {
  const destination = "https://hyp.is/example?query=one&next=two";
  const link = () => el("A", { attrs: { href: destination }, children: [el("EM", { children: [texte("sur Hypothesis")] })] });
  const body = blockToParagraphs(p([link(), texte(" [@key, "), link(), texte("]"),
    el("A", { attrs: { href: "#fn-1" }, children: [texte("1")] })]), new Map([["1", 1]]), TPL);
  const note = blockToParagraphs(p([texte("Note "), link()]), noFootnotes, TPL);
  const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({
    sections: [{ children: body }],
    footnotes: { 1: { children: note } },
  })));
  for (const [part, count] of [["document", 2], ["footnotes", 1]]) {
    const xml = await zip.file(`word/${part}.xml`).async("string");
    const relationships = await zip.file(`word/_rels/${part}.xml.rels`).async("string");
    const ids = [...xml.matchAll(/<w:hyperlink\b[^>]*\br:id="([^"]+)"[^>]*>[\s\S]*?<\/w:hyperlink>/g)];
    assert.equal(ids.length, count);
    for (const [hyperlink, id] of ids) {
      assert.match(hyperlink, /<w:i\/>.*sur Hypothesis/s);
      const relationship = relationships.match(/<Relationship\b[^>]*\/>/g).find((tag) => tag.includes(`Id="${id}"`));
      assert.ok(relationship?.includes(`Target="${destination.replace("&", "&amp;")}"`));
      assert.ok(relationship.includes('TargetMode="External"'));
    }
  }
  assert.match(await zip.file("word/document.xml").async("string"), /<w:footnoteReference w:id="1"/);
});

test("pedagogy: response lines are printable Word paragraphs after their question", async () => {
  const lines = Array.from({ length: 2 }, () => el("SPAN", { classes: ["feuillets-answer-line"] }));
  const list = el("OL", { children: [el("LI", { childNodes: [texte("Question"), ...lines], children: lines })] });
  const blocks = blockToParagraphs(list, noFootnotes, TPL);
  const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: blocks }] })));
  const xml = await zip.file("word/document.xml").async("string");
  assert.equal((xml.match(/<w:bottom /g) || []).length, 2);
  assert.match(xml, /w:line="372"/);
  assert.ok(xml.indexOf("Question") < xml.indexOf("<w:bottom "));
});

test("pedagogy: list starts, explicit item values and nesting survive DOCX", () => {
  const nested = el("OL", { attrs: { start: "3" }, children: [el("LI", { childNodes: [texte("Nested")] })] });
  const list = el("OL", { attrs: { start: "4" }, children: [
    el("LI", { childNodes: [texte("Four"), nested], children: [nested] }),
    el("LI", { attrs: { value: "8" }, childNodes: [texte("Eight")] }),
    el("LI", { childNodes: [texte("Nine")] }),
  ] });
  const blocks = blockToParagraphs(list, noFootnotes, TPL);
  assert.deepEqual(blocks.map((block) => runTexts(block).join("")), ["4. Four", "3. Nested", "8. Eight", "9. Nine"]);
  assert.deepEqual(blockToParagraphs(el("OL", { children: [el("LI", { childNodes: [texte("Independent")] })] }), noFootnotes, TPL).map((block) => runTexts(block).join("")), ["1. Independent"]);
});

test("pedagogy: legacy inline consumers retain list text inside table cells", () => {
  const cell = el("TD", { childNodes: [el("UL", { childNodes: [el("LI", { childNodes: [texte("Retained cell content")] })] })] });
  assert.equal(inlineChildren(cell, noFootnotes).flatMap(runTexts).join(""), "Retained cell content");
});

test("pedagogy: custom blank response spaces retain physical or line-relative height", async () => {
  const spaces = [el("SPAN", { classes: ["feuillets-answer-space"], attrs: { style: "height: 20mm;" } }), el("SPAN", { classes: ["feuillets-answer-space"], attrs: { style: "height: 3lh;" } })];
  const blocks = spaces.flatMap((space) => blockToParagraphs(space, noFootnotes, { ...TPL, fontSizePt: 12, lineHeight: 1.5 }));
  const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: blocks }] })));
  const xml = await zip.file("word/document.xml").async("string");
  assert.match(xml, /w:line="1134" w:lineRule="atLeast"/);
  assert.match(xml, /w:line="1080" w:lineRule="atLeast"/);
  assert.doesNotMatch(xml, /w:pBdr/);
});

test("DOCX: an ordinary manual page break preserves body alignment, indentation and spacing", () => {
  const [paragraph] = blockToParagraphs(p([texte("Body.")]), noFootnotes,
    { ...TPL, indentPt: 18, paragraphSpacingPt: 6, paragraphSpacingAfterPt: 12 }, {}, new Map(), { manualPageBreak: true });
  const json = JSON.stringify(paragraph);
  assert.match(json, /w:pageBreakBefore/);
  assert.ok(json.includes(`"${AlignmentType.JUSTIFIED}"`));
  assert.match(json, /w:firstLine/);
  assert.match(json, /"key":"w:before","value":120/);
  assert.match(json, /"key":"w:after","value":240/);
  assert.doesNotMatch(json, /"key":"w:lineRule","value"/);
});

test("DOCX: local paragraph properties reach OOXML without altering neighbours or footnotes", async () => {
  const local = el("P", { attrs: { class: "feuillets-paragraph-alignment-center feuillets-paragraph-indent-0 feuillets-paragraph-before-0 feuillets-paragraph-after-12" }, classes: ["feuillets-page-break-before"], childNodes: [texte("Local"), el("A", { attrs: { href: "#fn-1" }, classes: ["footnote-ref"], childNodes: [texte("1")] })] });
  const tpl = { ...TPL, indentPt: 18, paragraphSpacingPt: 6, paragraphSpacingAfterPt: 6 };
  const paragraphs = [...blockToParagraphs(local, new Map([["1", 1]]), tpl), ...blockToParagraphs(p([texte("Neighbour")]), noFootnotes, tpl)];
  const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: paragraphs }], footnotes: { 1: { children: blockToParagraphs(p([texte("Note")]), noFootnotes, tpl) } } })));
  const xml = await zip.file("word/document.xml").async("string");
  const [first, second] = xml.match(/<w:p>[\s\S]*?<\/w:p>/g);
  for (const value of ['w:jc w:val="center"', 'w:firstLine="0"', 'w:before="0"', 'w:after="240"', "w:pageBreakBefore", "w:footnoteReference"]) assert.ok(first.includes(value), value);
  for (const value of ['w:jc w:val="both"', 'w:before="120"', 'w:after="120"', 'w:firstLine="18pt"']) assert.ok(second.includes(value), value);
  assert.doesNotMatch(first, /w:line="240"/);
  assert.match(await zip.file("word/footnotes.xml").async("string"), />Note</);
});
const paragraphSpacingJson = (options = {}) => JSON.stringify(blockToParagraphs(
  p([texte("Texte")]),
  noFootnotes,
  { key: "document", label: "Document", align: "left", indent: false, ...options },
));

test("blockToParagraphs : paragraphSpacingAfterPt 6 devient after 120", () => {
  assert.match(paragraphSpacingJson({ paragraphSpacingAfterPt: 6 }), /"key":"w:after","value":120/);
});

test("blockToParagraphs : before et after explicites sont tous deux conservés", () => {
  const json = paragraphSpacingJson({ paragraphSpacingPt: 8, paragraphSpacingAfterPt: 6 });
  assert.match(json, /"key":"w:before","value":160/);
  assert.match(json, /"key":"w:after","value":120/);
});

test("blockToParagraphs : paragraphSpacing legacy conserve after 200", () => {
  assert.match(paragraphSpacingJson({ paragraphSpacing: true }), /"key":"w:after","value":200/);
});

test("blockToParagraphs : sans espacement ne pose aucune spacing", () => {
  assert.doesNotMatch(paragraphSpacingJson(), /w:before|w:after/);
});

/* `docx` construit un arbre { rootKey, root: [...] } sérialisé ensuite en XML
   OOXML : le texte d'un run vit sous `w:t`, le gras sous `w:b`. On lit cette
   représentation plutôt que le XML final — c'est ce que la bibliothèque expose
   sans passer par un Packer complet. */
function collect(node, key, out = []) {
  if (!node || typeof node !== "object") return out;
  if (Array.isArray(node)) {
    for (const n of node) collect(n, key, out);
    return out;
  }
  if (node.rootKey === key) {
    for (const c of node.root || []) if (typeof c === "string") out.push(c);
  }
  collect(node.root, key, out);
  return out;
}

/** Textes des runs d'un paragraphe docx, dans l'ordre. */
const runTexts = (para) => collect(para, "w:t");
/** Vrai si l'arbre contient au moins un nœud de cette clé OOXML. */
const has = (para, key) => JSON.stringify(para).includes(`"${key}"`);

test("inlineChildren : le texte simple devient un run", () => {
  const runs = inlineChildren(p([texte("Il faisait nuit.")]), noFootnotes);
  assert.equal(runs.length, 1);
  assert.deepEqual(runTexts(runs[0]), ["Il faisait nuit."]);
});

test("inlineChildren : gras et italique s'accumulent en descendant", () => {
  const gras = el("STRONG", { childNodes: [el("EM", { childNodes: [texte("les deux")] })] });
  const runs = inlineChildren(p([texte("avant "), gras]), noFootnotes);
  assert.equal(runs.length, 2);
  assert.ok(has(runs[1], "w:b"), "gras attendu");
  assert.ok(has(runs[1], "w:i"), "italique attendu");
});

test("inlineChildren : <br> devient un saut DANS le paragraphe", () => {
  const runs = inlineChildren(p([texte("a"), el("BR"), texte("b")]), noFootnotes);
  assert.equal(runs.length, 3);
});

test("inlineChildren : aligne les vers de citation après <br> sans toucher aux espaces inline", () => {
  const italic = el("EM", { childNodes: [texte("\n  ligne 2")] });
  const runs = inlineChildren(p([
    texte("ligne 1"), el("BR"), texte("\n"), italic,
    el("BR"), texte("\n  "), texte("\n  ligne 3"),
  ]), noFootnotes, new Map(), {}, true);
  assert.equal(runs.length, 5, "trois contenus et deux retours Word");
  assert.deepEqual(runTexts(runs[0]), ["ligne 1"]);
  assert.ok(has(runs[1], "w:br"));
  assert.deepEqual(runTexts(runs[2]), ["ligne 2"], "le premier texte visible dans <em> perd ses blancs techniques");
  assert.ok(has(runs[2], "w:i"), "la ligne après retour conserve son italique");
  assert.ok(has(runs[3], "w:br"));
  assert.deepEqual(runTexts(runs[4]), ["ligne 3"], "le texte normal perd aussi ses blancs techniques initiaux");

  const inline = inlineChildren(p([
    el("EM", { childNodes: [texte("un")] }), texte(" "), el("STRONG", { childNodes: [texte("mot")] }),
  ]), noFootnotes);
  assert.deepEqual(inline.flatMap(runTexts), ["un", " ", "mot"], "l'espace entre éléments inline reste sémantique");
});

test("inlineChildren : un appel de note devient une référence de note", () => {
  const lien = el("A", { attrs: { href: "#fn-3" }, classes: ["footnote-ref"], childNodes: [texte("3")] });
  const runs = inlineChildren(p([lien]), new Map([["3", 7]]));
  assert.equal(runs.length, 1);
  assert.ok(has(runs[0], "w:footnoteReference"), "référence de note attendue");
});

test("inlineChildren : un lien interne sans signet garde son texte", () => {
  const lien = el("A", { attrs: { href: "autre-feuillet" }, childNodes: [texte("un lien")] });
  const runs = inlineChildren(p([lien]), noFootnotes);
  assert.deepEqual(runTexts(runs[0]), ["un lien"]);
});

test("blockToParagraphs : un <p> reçoit l'alignement du modèle", () => {
  const [para] = blockToParagraphs(p([texte("Texte.")]), noFootnotes, TPL);
  // régression : "justify" renvoyait undefined (AlignmentType.JUSTIFY inexistant)
  assert.ok(has(para, "w:jc"), "un alignement doit être posé");
  assert.ok(JSON.stringify(para).includes(`"${AlignmentType.JUSTIFIED}"`), "justifié attendu");
});

test("DOCX : les paragraphes Citation portent le style Word et ses propriétés locales", async () => {
  const italic = el("EM", { childNodes: [texte("traduction")] });
  const quote = el("BLOCKQUOTE", { children: [p([texte("turc "), italic, el("BR"), texte("suite")]), p([texte("fin")])] });
  const tpl = { ...TPL, blockquote: { fontFamily: "'Futura', Arial, sans-serif", fontSizePt: 13, lineHeight: 1.2, align: "center", firstLineIndentPt: 8, marginTopPt: 10, marginBottomPt: 11, marginLeftPt: 12, marginRightPt: 13, italic: false, colorHex: "#123456" } };
  const paragraphs = blockToParagraphs(quote, noFootnotes, tpl);
  assert.equal(paragraphs.length, 2);
  const normal = blockToParagraphs(p([texte("Corps ordinaire")]), noFootnotes, tpl);
  const doc = new Document({
    styles: { paragraphStyles: [citationParagraphStyle({ blockquote: tpl.blockquote })] },
    sections: [{ children: [...normal, ...paragraphs] }],
  });
  const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
  const documentXml = await zip.file("word/document.xml").async("string");
  const stylesXml = await zip.file("word/styles.xml").async("string");
  for (const marker of [
    'w:ascii="Futura"', 'w:sz w:val="26"', 'w:color w:val="123456"',
    'w:jc w:val="center"', 'w:line="288"', 'w:lineRule="auto"',
    'w:left="240"', 'w:right="260"', 'w:firstLine="160"',
  ]) assert.ok(stylesXml.includes(marker), marker);
  assert.match(stylesXml, /w:styleId="FeuilletsCitation"[\s\S]*w:name w:val="Citation"[\s\S]*w:basedOn w:val="Normal"[\s\S]*w:next w:val="Normal"/);
  assert.equal((documentXml.match(/w:pStyle w:val="FeuilletsCitation"/g) || []).length, 2, "tous les paragraphes du blockquote ont le style Citation");
  const normalXml = (documentXml.match(/<w:p>[\s\S]*?<\/w:p>/g) || []).find((paragraph) => paragraph.includes("Corps ordinaire"));
  assert.ok(normalXml && !normalXml.includes("FeuilletsCitation"), "le corps reste en style Normal");
  assert.equal((documentXml.match(/w:before="200"/g) || []).length, 1, "espace avant sur le premier paragraphe seulement");
  assert.equal((documentXml.match(/w:after="220"/g) || []).length, 1, "espace après sur le dernier paragraphe seulement");
  assert.ok(documentXml.includes("<w:i/>"), "l'italique Markdown reste prioritaire");
  assert.ok(documentXml.includes("<w:br/>"), "les <br> restent des retours Word");
});

test("DOCX : le style Citation sans marge locale ne crée aucun retrait implicite", async () => {
  const quote = el("BLOCKQUOTE", { children: [p([texte("Citation historique")])] });
  const paragraphs = blockToParagraphs(quote, noFootnotes, { ...TPL, blockquote: {} });
  const doc = new Document({
    styles: { paragraphStyles: [citationParagraphStyle({ blockquote: {} })] },
    sections: [{ children: paragraphs }],
  });
  const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
  const stylesXml = await zip.file("word/styles.xml").async("string");
  const citationStyle = stylesXml.match(/<w:style[^>]*w:styleId="FeuilletsCitation"[\s\S]*?<\/w:style>/)?.[0] || "";
  assert.ok(!citationStyle.includes("w:left="), "aucun retrait gauche sans marge Citation explicite");
  assert.ok(!citationStyle.includes("w:lineRule="), "aucun interligne local sans surcharge");
});

test("DOCX : le profil document applique l'alinéa Citation de 18 pt et un cadre continu", async () => {
  const quote = el("BLOCKQUOTE", { children: [p([texte("Premier")]), p([texte("Second")]), p([texte("Source")])] });
  const paragraphs = blockToParagraphs(quote, noFootnotes, { ...TPL, profile: "document", blockquote: {} });
  const doc = new Document({
    styles: { paragraphStyles: [citationParagraphStyle({ profile: "document", blockquote: {} })] },
    sections: [{ children: paragraphs }],
  });
  const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
  const documentXml = await zip.file("word/document.xml").async("string");
  const stylesXml = await zip.file("word/styles.xml").async("string");
  assert.ok(stylesXml.includes('w:firstLine="360"'));
  const citationParagraphs = documentXml.match(/<w:p>[\s\S]*?<\/w:p>/g)?.filter((value) => value.includes("FeuilletsCitation")) || [];
  assert.equal(citationParagraphs.length, 3);
  assert.match(citationParagraphs[0], /w:top/);
  assert.doesNotMatch(citationParagraphs[0], /w:bottom/);
  assert.doesNotMatch(citationParagraphs[1], /w:top|w:bottom/);
  assert.match(citationParagraphs[2], /w:bottom/);
});

test("blockToParagraphs : H1/H2 démarrent une page si le modèle ne configure rien", () => {
  const saut = (tag) => JSON.stringify(blockToParagraphs(el(tag, { childNodes: [texte("T")] }), noFootnotes, TPL));
  assert.ok(saut("H1").includes("w:pageBreakBefore"), "H1 doit démarrer une page");
  assert.ok(saut("H2").includes("w:pageBreakBefore"), "H2 doit démarrer une page");
  assert.ok(!saut("H3").includes("w:pageBreakBefore"), "H3 ne doit pas démarrer une page");
});

test("blockToParagraphs : un modèle qui configure headings décide seul", () => {
  const headings = { h2: { pageBreakBefore: true } };
  const h1 = JSON.stringify(blockToParagraphs(el("H1", { childNodes: [texte("T")] }), noFootnotes, TPL, headings));
  const h2 = JSON.stringify(blockToParagraphs(el("H2", { childNodes: [texte("T")] }), noFootnotes, TPL, headings));
  // h1 non mentionné → PAS de saut de page hérité du repli historique
  assert.ok(!h1.includes("w:pageBreakBefore"), "h1 non configuré ne doit pas hériter du repli");
  assert.ok(h2.includes("w:pageBreakBefore"), "h2 configuré doit démarrer une page");
});

test("headingPageBreakBefore : respecte les headings configurés et le repli historique", () => {
  assert.equal(headingPageBreakBefore("H3", { h3: { pageBreakBefore: false } }), false);
  assert.equal(headingPageBreakBefore("H3", { h3: { pageBreakBefore: true } }), true);
  assert.equal(headingPageBreakBefore("H1", { h3: { pageBreakBefore: false } }), false);
  assert.equal(headingPageBreakBefore("H1", {}), true);
  assert.equal(headingPageBreakBefore("H3", {}), false);
});

test("blockToParagraphs : une liste préfixe ses items", () => {
  const li = (t) => el("LI", { childNodes: [texte(t)] });
  const ul = blockToParagraphs(el("UL", { children: [li("un"), li("deux")] }), noFootnotes, TPL);
  assert.equal(ul.length, 2);
  assert.deepEqual(runTexts(ul[0]), ["• ", "un"]);

  const ol = blockToParagraphs(el("OL", { children: [li("un"), li("deux")] }), noFootnotes, TPL);
  assert.deepEqual(runTexts(ol[0]), ["1. ", "un"]);
  assert.deepEqual(runTexts(ol[1]), ["2. ", "deux"]);
});

test("blockToParagraphs : <hr> utilise le séparateur du modèle", () => {
  const [para] = blockToParagraphs(el("HR"), noFootnotes, { ...TPL, sceneDivider: "≈≈≈" });
  assert.deepEqual(runTexts(para), ["≈≈≈"]);
  const [defaut] = blockToParagraphs(el("HR"), noFootnotes, TPL);
  assert.deepEqual(runTexts(defaut), ["* * *"]);
});

test("blockToParagraphs : un élément inconnu descend dans ses enfants", () => {
  const div = el("DIV", { children: [p([texte("caché")])] });
  const out = blockToParagraphs(div, noFootnotes, TPL);
  assert.equal(out.length, 1);
  assert.deepEqual(runTexts(out[0]), ["caché"]);
});

test("blockToParagraphs : un nœud non-élément ne produit rien", () => {
  assert.deepEqual(blockToParagraphs(texte("nu"), noFootnotes, TPL), []);
  assert.deepEqual(blockToParagraphs(null, noFootnotes, TPL), []);
});

test("captionParagraphFor : légende de l'image, sinon son alt", () => {
  const img = el("IMG", { attrs: { alt: "repli alt" } });
  const para = p([img]);

  const avecLegende = captionParagraphFor(para, new Map([[img, { caption: "Fig. 1" }]]));
  assert.deepEqual(runTexts(avecLegende), ["Fig. 1"]);

  const sansLegende = captionParagraphFor(para, new Map());
  assert.deepEqual(runTexts(sansLegende), ["repli alt"]);
});

test("captionParagraphFor : null sans image ni texte", () => {
  assert.equal(captionParagraphFor(p([texte("x")]), new Map()), null);
  assert.equal(captionParagraphFor(el("DIV"), new Map()), null);
  const nu = el("IMG", { attrs: {} });
  assert.equal(captionParagraphFor(p([nu]), new Map()), null);
});

/* PNG 1×1 valide — de vrais octets, pour que docx puisse réellement empaqueter. */
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64"
);

test("inlineChildren : une image est retrouvée par son NŒUD, pas par son src", async () => {
  const img = el("IMG", { attrs: { src: "data:image/png;base64,..." } });
  const images = new Map([[img, { bytes: PNG, ext: "png", width: 100, height: 80 }]]);

  // régression : images.find(...) sur une Map levait un TypeError et faisait
  // échouer tout export .docx d'un manuscrit contenant une image.
  const runs = inlineChildren(p([img]), noFootnotes, images);
  assert.equal(runs.length, 1);
});

test("une image exportée produit un .docx dont le média porte la bonne extension", async () => {
  const img = el("IMG", { attrs: { src: "x" } });
  const images = new Map([[img, { bytes: PNG, ext: "png", width: 100, height: 80 }]]);
  const paras = blockToParagraphs(p([img]), noFootnotes, TPL, {}, images);

  const doc = new Document({ sections: [{ children: paras }] });
  const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
  const media = Object.keys(zip.files).filter((f) => f.startsWith("word/media/") && !f.endsWith("/"));

  assert.equal(media.length, 1);
  // régression : sans `type`, docx écrivait "<hash>.undefined", que Word n'ouvre pas
  assert.ok(media[0].endsWith(".png"), `extension inattendue : ${media[0]}`);
});

test("inlineChildren : jpeg est normalisé en jpg", async () => {
  const img = el("IMG", { attrs: { src: "x" } });
  const images = new Map([[img, { bytes: PNG, ext: "JPEG", width: 10, height: 10 }]]);
  const paras = blockToParagraphs(p([img]), noFootnotes, TPL, {}, images);

  const doc = new Document({ sections: [{ children: paras }] });
  const zip = await JSZip.loadAsync(await Packer.toBuffer(doc));
  const media = Object.keys(zip.files).filter((f) => f.startsWith("word/media/") && !f.endsWith("/"));
  assert.ok(media[0].endsWith(".jpg"), `extension inattendue : ${media[0]}`);
});

test("inlineChildren : un format non empaquetable est ignoré, sans planter", () => {
  const img = el("IMG", { attrs: { src: "x" } });
  const images = new Map([[img, { bytes: PNG, ext: "webp", width: 10, height: 10 }]]);

  const warns = [];
  const original = console.warn;
  console.warn = (m) => warns.push(String(m));
  try {
    const runs = inlineChildren(p([img]), noFootnotes, images);
    assert.deepEqual(runs, []);
  } finally {
    console.warn = original;
  }
  assert.match(warns.join(" "), /webp/);
});

test("inlineChildren : une image trop large est réduite en gardant ses proportions", () => {
  const img = el("IMG", { attrs: { src: "x" } });
  const images = new Map([[img, { bytes: PNG, ext: "png", width: 1000, height: 800 }]]);
  const runs = inlineChildren(p([img]), noFootnotes, images);

  const s = JSON.stringify(runs[0]);
  // 1000×800 ramené à 500 de large → 400 de haut ; docx exprime en EMU (×9525)
  assert.ok(s.includes(String(500 * 9525)), "largeur ramenée à 500 attendue");
  assert.ok(s.includes(String(400 * 9525)), "hauteur proportionnelle attendue");
});

/* Regression: audit found that export-render.ts wraps a captioned image in
   <figure><img><figcaption>Caption</figcaption></figure> (nested inside the
   original <p>). inlineChildren's generic "unknown element -> recurse into
   children" fallback used to walk INTO <figcaption> too, turning its text
   into an inline TextRun right after the image — in addition to the
   dedicated paragraph captionParagraphFor already builds from the SAME
   caption. Net effect before the fix: the caption text appeared twice. */
function elDeep(tagName, { children = [] } = {}) {
  return {
    nodeType: 1,
    tagName,
    children: children.filter(child => child.nodeType === 1),
    childNodes: children,
    textContent: children.map((c) => c.textContent ?? c.nodeValue ?? "").join(""),
    getAttribute: () => null,
    classList: { contains: () => false },
    querySelector(sel) {
      for (const c of children) {
        if (c.tagName && c.tagName.toLowerCase() === sel) return c;
        const found = c.querySelector?.(sel);
        if (found) return found;
      }
      return null;
    },
  };
}

test("regression: a captioned image inside export-render's <figure>/<figcaption> wrapper produces the caption exactly once, never duplicated", () => {
  const img = elDeep("IMG");
  const figcaption = elDeep("FIGCAPTION", { children: [texte("Ma légende")] });
  const figure = elDeep("FIGURE", { children: [img, figcaption] });
  const paragraph = elDeep("P", { children: [figure] });
  const images = new Map([[img, { caption: "Ma légende", bytes: PNG, ext: "png", width: 400, height: 300 }]]);

  const paragraphs = blockToParagraphs(paragraph, noFootnotes, TPL, {}, images);
  const allTexts = paragraphs.flatMap((para) => runTexts(para));
  const occurrences = allTexts.filter((text) => text === "Ma légende").length;

  assert.equal(occurrences, 1, `caption must appear exactly once, found ${occurrences} times in ${JSON.stringify(allTexts)}`);
  assert.equal(paragraphs.length, 2, "the image's own paragraph plus captionParagraphFor's dedicated paragraph");
});

test("regression: a plain (uncaptioned) image inside a <figure> still produces exactly one ImageRun and no caption paragraph", () => {
  const img = elDeep("IMG");
  const figure = elDeep("FIGURE", { children: [img] });
  const paragraph = elDeep("P", { children: [figure] });
  const images = new Map([[img, { bytes: PNG, ext: "png", width: 400, height: 300 }]]);

  const paragraphs = blockToParagraphs(paragraph, noFootnotes, TPL, {}, images);
  assert.equal(paragraphs.length, 1, "no dedicated caption paragraph when there is no caption");
});

test("DOCX tables retain native structure, cell formatting and surrounding block order", async () => {
  const cell = (tag, content, attrs = {}) => el(tag, { childNodes: content, attrs });
  const row = (cells) => el("TR", { children: cells });
  const table = el("TABLE", { children: [
    el("THEAD", { children: [row([cell("TH", [texte("Résumé")]), cell("TH", [texte("Valeur")], { style: "text-align: right" })])] }),
    el("TBODY", { children: [
      row([cell("TD", [el("STRONG", { childNodes: [texte("Bold") ] }), texte(" et "), el("EM", { childNodes: [texte("italique")] })]), cell("TD", [texte("Tableau 2")], { align: "center" })]),
      row([cell("TD", []), cell("TD", [texte("東京 — 3")])]),
    ] }),
  ] });
  const children = [p([texte("Before table")]), table, p([texte("After table")])].flatMap((node) => blockToParagraphs(node, noFootnotes, TPL));
  const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children }] })));
  const xml = await zip.file("word/document.xml").async("string");
  assert.equal((xml.match(/<w:tbl>/g) || []).length, 1);
  assert.equal((xml.match(/<w:tr>/g) || []).length, 3);
  assert.equal((xml.match(/<w:tc>/g) || []).length, 6);
  const tableXml = xml.match(/<w:tbl>[\s\S]*?<\/w:tbl>/)[0];
  assert.match(tableXml, /<w:tblHeader/);
  for (const text of ["Résumé", "Valeur", "Bold", "italique", "Tableau 2", "東京 — 3"]) assert.ok(tableXml.includes(text), text);
  assert.match(tableXml, /<w:b\/>/); assert.match(tableXml, /<w:i\/>/);
  assert.match(tableXml, /w:jc w:val="right"/); assert.match(tableXml, /w:jc w:val="center"/);
  assert.ok(xml.indexOf("Before table") < xml.indexOf("<w:tbl>"));
  assert.ok(xml.indexOf("After table") > xml.indexOf("</w:tbl>"));
  assert.equal((tableXml.match(/<w:tc>[\s\S]*?<w:p[\s>]/g) || []).length, 6);
});

test("DOCX caption keeps inline formatting and CSL superscript once", () => {
  const img = elDeep("IMG");
  const citation = elDeep("SPAN", { children: [texte("12")] });
  citation.classList.contains = (cls) => cls === "feuillets-csl-valign-sup";
  const rich = elDeep("FIGCAPTION", { children: [
    elDeep("STRONG", { children: [texte("Panel")] }), texte(" "),
    elDeep("CODE", { children: [texte("code")] }), citation,
  ] });
  const image = elDeep("P", { children: [elDeep("FIGURE", { children: [img, rich] })] });
  const paragraph = captionParagraphFor(image, new Map([[img, { caption: "Raw **Panel** [@key]" }]]));
  assert.deepEqual(runTexts(paragraph), ["Panel", " ", "code", "12"]);
  const xml = JSON.stringify(paragraph);
  assert.match(xml, /"rootKey":"w:b"/);
  assert.match(xml, /Courier New/);
  assert.match(xml, /superscript/);
});

test("DOCX: figure paragraphs use local alignment, clear the body indent and keep ordinary captions together", async () => {
  const img = elDeep("IMG");
  const caption = elDeep("FIGCAPTION", { children: [texte("Figure ordinaire")] });
  const figure = elDeep("FIGURE", { children: [img, caption] });
  const paragraph = {
    ...elDeep("P", { children: [figure] }),
    getAttribute: name => name === "class" ? "feuillets-paragraph-alignment-right" : null,
  };
  const natural = { bytes: PNG, ext: "png", width: 752, height: 1211 };
  const layout = { widthTwips: 6130, heightTwips: 6200 };
  const exportFigure = (node) => blockToParagraphs(node, noFootnotes, TPL, {}, new Map([[img, natural]]), null, 0, undefined, layout);
  const long = elDeep("P", { children: [
    elDeep("FIGURE", { children: [img, elDeep("FIGCAPTION", { children: [texte("Explication détaillée. ".repeat(200))] })] }),
  ] });
  const doc = await JSZip.loadAsync(await Packer.toBuffer(new Document({
    sections: [{ children: [...exportFigure(paragraph), ...exportFigure(long)] }],
  })));
  const xml = await doc.file("word/document.xml").async("string");
  const [image, shortCaption, longImage, longCaption] = xml.match(/<w:p>[\s\S]*?<\/w:p>/gu);
  assert.match(image, /<w:keepNext\/>/u);
  assert.match(image, /<w:ind w:firstLine="0"\/>/u);
  assert.match(image, /<w:jc w:val="right"\/>/u);
  assert.match(shortCaption, /<w:keepLines\/>/u);
  assert.doesNotMatch(longImage, /<w:keepNext\b/u);
  assert.match(longCaption, /<w:keepLines w:val="false"\/>/u);
});

test("DOCX: illustrated lists keep each caption, nested order, list markers and footnote calls", async () => {
  const images = new Map();
  const figure = (children) => {
    const img = elDeep("IMG");
    images.set(img, { bytes: PNG, ext: "png", width: 500, height: 600 });
    return elDeep("FIGURE", { children: [img, elDeep("FIGCAPTION", { children })] });
  };
  const note = el("A", { attrs: { href: "#fn-1" }, classes: ["footnote-ref"], childNodes: [texte("1")] });
  const li = elDeep("LI", { children: [
    elDeep("P", { children: [texte("Avant"), note] }),
    elDeep("P", { children: [figure([elDeep("STRONG", { children: [texte("Légende A")] })])] }),
    texte("Entre"),
    elDeep("UL", { children: [elDeep("LI", { children: [texte("Sous-liste"), figure([texte("Légende B")])] })] }),
    elDeep("P", { children: [figure([texte("Légende C")])] }),
    texte("Après"),
  ] });
  const list = elDeep("OL", { children: [li, elDeep("LI", { children: [texte("Suite")] })] });
  const blocks = blockToParagraphs(list, new Map([["1", 1]]), TPL, {}, images, null, 0, undefined,
    { widthTwips: 7500, heightTwips: 6000 });
  const doc = await JSZip.loadAsync(await Packer.toBuffer(new Document({
    sections: [{ children: blocks }],
    footnotes: { 1: { children: [blocks.at(-1)] } },
  })));
  const xml = await doc.file("word/document.xml").async("string");
  const paragraphs = xml.match(/<w:p>[\s\S]*?<\/w:p>/gu);
  assert.deepEqual(paragraphs.map(p => p.includes("<w:drawing>") ? "image" :
    [...p.matchAll(/<w:t[^>]*>([^<]*)<\/w:t>/gu)].map(match => match[1]).join("")), [
    "1. Avant", "image", "Légende A", "Entre", "• Sous-liste", "image", "Légende B", "image", "Légende C", "Après", "2. Suite",
  ]);
  assert.match(paragraphs[0], /<w:footnoteReference w:id="1"\/>/u);
  assert.match(paragraphs[2], /<w:b\/>/u);
  assert.match(paragraphs[6], /<w:ind w:left="720" w:firstLine="0"\/>/u);
  assert.equal((xml.match(/<w:keepNext\/>/gu) ?? []).length, 3);
  assert.equal((xml.match(/<w:keepLines\/>/gu) ?? []).length, 3);
  assert.doesNotMatch(xml, /<w:numPr>/u);
});
