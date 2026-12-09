import test from "node:test";
import assert from "node:assert/strict";
import { Document, Packer, Paragraph, TextRun } from "docx";
import JSZip from "jszip";
import { blockToParagraphs, inlineChildren } from "../src/services/docx-blocks.js";
import { docxMathResult, mathMlToDocx, prepareDocxMath } from "../src/services/docx-math.js";

const ns = "http://www.w3.org/1998/Math/MathML";
const math = (localName, content = [], attrs = {}) => {
  const children = typeof content === "string" ? [] : content;
  const textContent = typeof content === "string" ? content : children.map(child => child.textContent).join("");
  return {
    localName, namespaceURI: ns, children, textContent,
    childNodes: typeof content === "string" ? [{ nodeType: 3, nodeValue: content }] : children,
    attributes: Object.entries(attrs).map(([name, value]) => ({ name, value })),
    getAttribute: name => attrs[name] ?? null,
    querySelector(name) {
      return children.find(child => child.localName === name) ?? children.map(child => child.querySelector(name)).find(Boolean) ?? null;
    },
  };
};
const mi = (value, attrs) => math("mi", value, attrs);
const mn = value => math("mn", value);
const mo = (value, attrs) => math("mo", value, attrs);
const top = (...children) => math("math", children);
const m = (name, ...children) => math(name, children);
const main = "word/document.xml";

async function pack(paragraphs, footnotes) {
  return JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [{ children: paragraphs }], footnotes })));
}
const para = (...children) => new Paragraph({ children });

test("DOCX math serializes fractions, simultaneous scripts, upright text and XML characters", async () => {
  const expression = top(
    m("msubsup", mi("R"), mi("c"), mn("2")),
    m("mfrac", mn("1"), m("mfrac", mi("x"), m("msup", mn("10"), mn("9")))),
    math("mtext", "MSD & <x> "),
    mi("𝕏"),
    mi("A", { mathvariant: "double-struck" }),
  );
  const zip = await pack([para(mathMlToDocx(expression, true)), para(mathMlToDocx(top(m("msup", mn("10"), mn("9"))), false))]);
  const xml = await zip.file(main).async("string");
  assert.match(xml, /xmlns:m="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/math"/u);
  assert.match(xml, /<m:oMathPara><m:oMath><m:sSubSup><m:sSubSupPr\/><m:e>.*<\/m:e><m:sub>.*<\/m:sub><m:sup>.*<\/m:sup><\/m:sSubSup>/u);
  assert.match(xml, /<m:f><m:num>.*?<\/m:num><m:den><m:f>/u);
  assert.match(xml, /<m:nor\/>.*MSD &amp; &lt;x&gt; /u);
  assert.match(xml, /𝕏.*<m:scr m:val="double-struck"\/>/u);
  assert.match(xml, /<m:sSup><m:sSupPr\/><m:e>.*?>10<.*<\/m:e><m:sup>.*?>9<.*<\/m:sup><\/m:sSup>/u);
  assert.doesNotMatch(xml, /undefined|<svg|mjx/iu);
});

test("DOCX math distinguishes accents, limits, n-ary operators, delimiters, and matrices", async () => {
  const expression = top(
    m("munder", mo("∑"), mi("i")),
    m("munder", mi("lim", { mathvariant: "normal" }), mi("x")),
    math("mover", [mi("v"), mo("→")], { accent: "true" }),
    math("mover", [mi("w"), mo("→")], { accent: "false" }),
    math("mrow", [mo("(", { fence: "true", stretchy: "true" }), m("msqrt", mi("y")), mo(")", { fence: "true", stretchy: "true" })]),
    m("mtable", m("mtr", m("mtd", mi("a")), m("mtd", mi("b")))),
    math("mspace", [], { width: "0.167em" }),
  );
  const zip = await pack([para(mathMlToDocx(expression, true))]);
  const xml = await zip.file(main).async("string");
  for (const tag of ["nary", "limLow", "limUpp", "acc", "d", "rad", "m", "mr"]) {
    assert.match(xml, new RegExp(`<m:${tag}>`, "u"));
  }
  assert.match(xml, /<m:chr m:val="⃗"\/>/u);
  assert.match(xml, /<m:limLoc m:val="undOvr"\/>/u);
  assert.match(xml, /xml:space="preserve">\u2009<\/m:t>/u);
});

test("DOCX math falls back atomically for unsupported structure, attributes, and macros", async () => {
  const source = String.raw`\num{5e-5}`;
  const inputs = [
    docxMathResult(top(mi("a"), m("mphantom", mi("x"))), false, "a+unsupported", "missing"),
    docxMathResult(top(mi("a"), math("mtext", String.raw`\num`, { mathcolor: "red" })), false, source, "missing"),
    docxMathResult(top(mi("a"), math("mrow", "unstructured")), false, "original", "missing"),
    docxMathResult(top(mi("a"), m("merror", mi("x"))), true, "  line 1\nline 2  ", "missing"),
    docxMathResult(null, false, undefined, "missing"),
  ];
  assert.ok(inputs.every(result => result.reason));
  const xml = await (await pack(inputs.map(({ run }) => para(run)))).file(main).async("string");
  assert.ok(xml.includes(`$${source}$`));
  assert.match(xml, /\$\$  line 1<\/w:t><w:cr\/><w:t xml:space="preserve">line 2  \$\$/u);
  assert.ok(xml.includes(">$a+unsupported$<") && xml.includes(">$original$<") && xml.includes(">missing<"));
  assert.doesNotMatch(xml, /<m:oMath|<undefined/u);
});

function equation(holder, tree, source = "10^9") {
  return {
    nodeType: 1, tagName: holder === "math-block" ? "DIV" : "SPAN", localName: "span", children: [], childNodes: [],
    classList: { contains: cls => cls === holder },
    matches: () => false, closest: () => null,
    getAttribute: name => name === "data-math" ? source : null,
    querySelector: name => name.includes("math") && !name.includes("[display") ? tree : null,
  };
}

test("DOCX math is emitted once at its inline or block position, including in footnotes", async () => {
  const inline = equation("math-inline", top(m("msup", mn("10"), mn("9"))));
  const block = equation("math-block", top(m("mfrac", mi("a"), mi("b"))));
  const hidden = { ...inline, parentElement: { closest: () => inline } };
  const code = { ...inline, closest: () => ({}) };
  const root = { querySelectorAll: () => [inline, hidden, block, code] };
  assert.equal((await prepareDocxMath([root], "missing")).length, 2);
  const text = value => ({ nodeType: 3, nodeValue: value });
  const prose = { ...inline, classList: { contains: () => false }, childNodes: [text("avant "), inline, text(" après")] };
  const blocks = blockToParagraphs(block, new Map(), {});
  const zip = await pack([para(...inlineChildren(prose, new Map())), ...blocks, para(new TextRun("$code$"))],
    { 1: { children: [para(...inlineChildren(prose, new Map()))] } });
  const xml = await zip.file(main).async("string");
  assert.match(xml, /avant <\/w:t><\/w:r><m:oMath>.*?<\/m:oMath><w:r>.*?> après/u);
  assert.equal((xml.match(/<m:oMath>/gu) ?? []).length, 2);
  assert.equal((xml.match(/<m:oMathPara>/gu) ?? []).length, 1);
  assert.ok(xml.includes("$code$"));
  const notes = await zip.file("word/footnotes.xml").async("string");
  assert.match(notes, /xmlns:m="http:\/\/schemas.openxmlformats.org\/officeDocument\/2006\/math".*<m:oMath>/u);
});

test("DOCX structural part heading with math keeps the 16pt (32 half-pt) text size", async () => {
  const eq = equation("math-inline", top(m("msup", mn("10"), mn("9"))));
  await prepareDocxMath([{ querySelectorAll: () => [eq] }], "missing");
  const text = value => ({ nodeType: 3, nodeValue: value });
  const heading = {
    ...eq, tagName: "H1", classList: { contains: () => false },
    childNodes: [text("Partie "), eq],
  };
  const plain = para(new TextRun({ text: "PARTIE", bold: true, size: 32 }));
  const withMath = para(...inlineChildren(heading, new Map(), new Map(), { bold: true, allCaps: true, size: 32 }));
  const xml = await (await pack([plain, withMath])).file(main).async("string");
  const [plainXml, mathXml] = xml.match(/<w:p>[\s\S]*?<\/w:p>/gu);
  assert.match(plainXml, /<w:sz w:val="32"\/>/u);
  assert.match(mathXml, /<w:sz w:val="32"\/>/u);
  assert.match(mathXml, /<w:caps\/>/u);
  assert.match(mathXml, /<m:oMath>/u);
  assert.doesNotMatch(mathXml, /<w:sz w:val="64"\/>/u);
});
