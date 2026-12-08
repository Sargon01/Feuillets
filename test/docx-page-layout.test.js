import test from "node:test";
import assert from "node:assert/strict";
import { Document, Packer, Paragraph } from "docx";
import JSZip from "jszip";
import { resolvePageGeometry } from "../src/services/page-geometry.js";
import { docxFrontImageLayout, docxImageLayout, docxPageDimensions, fitDocxImage, isLongDocxCaption } from "../src/services/docx-page-layout.js";

test("DOCX: front illustrations reserve the section-break paragraph and only the header and footer overflow", () => {
  const page = { widthTwips: 11906, heightTwips: 8391 };
  // Two 24-twip intrusions into 2 cm margins and three invisible paragraphs
  // (300 + 450 + 450 twips). At 2.5 cm the margins already contain the lines.
  assert.deepEqual(docxFrontImageLayout(page, margins(2), 12, 1.5, 450), {
    widthTwips: 9638, heightTwips: 4875,
  });
  assert.deepEqual(docxFrontImageLayout(page, margins(2.5), 12, 1.5, 450), {
    widthTwips: 9072, heightTwips: 4357,
  });
});

const margins = (cm) => ({ top: cm, bottom: cm, left: cm, right: cm });

test("DOCX: resolved sizes survive OOXML serialization in both orientations", async () => {
  const cases = [
    ["A4", 11906, 16838],
    ["A5", 8391, 11906],
    ["Letter", 12246, 15817],
  ].flatMap(([format, width, height]) => [
    { format, orientation: "portrait", width, height },
    { format, orientation: "landscape", width: height, height: width },
  ]);
  const sections = cases.map(({ format, orientation }) => {
    const geometry = resolvePageGeometry({ pageSize: format, pageOrientation: orientation }, { pdfPageSize: "A4" });
    return { properties: { page: { size: docxPageDimensions(geometry).size } }, children: [new Paragraph(format)] };
  });
  const doc = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections })));
  const xml = await doc.file("word/document.xml").async("string");
  const sizes = [...xml.matchAll(/<w:pgSz w:w="(\d+)" w:h="(\d+)" w:orient="(\w+)"\/>/gu)]
    .map(([, width, height, orientation]) => [Number(width), Number(height), orientation]);
  assert.deepEqual(sizes, cases.map(({ width, height, orientation }) => [width, height, orientation]));
});

test("DOCX: image bounds account for gutters, indents, caption allowances and header overflow", () => {
  const { widthTwips, heightTwips } = docxPageDimensions(resolvePageGeometry(null, { pdfPageSize: "A5", pdfOrientation: "landscape" }));
  const page = { widthTwips, heightTwips };
  const full = docxImageLayout(page, margins(2), 1, 0);
  const twoColumns = docxImageLayout(page, margins(2), 2, 18, 360, 360);
  assert.equal(twoColumns.heightTwips, full.heightTwips);
  assert.equal(twoColumns.widthTwips, Math.floor((full.widthTwips - 360) / 2));
  assert.ok(docxImageLayout(page, margins(1), 1, 0, 360, 360).heightTwips
    < docxImageLayout(page, margins(1), 1, 0).heightTwips);
  const placement = { layout: twoColumns, indentTwips: 720, spacingTwips: 0, lineMultiple: 1.5, bodyFontPt: 12 };
  const tall = { width: 500, height: 1600 };
  const short = fitDocxImage(tall, placement, "Short caption.");
  const ordinaryCaption = "A sufficiently long ordinary caption. ".repeat(4).trim();
  const ordinary = fitDocxImage(tall, placement, ordinaryCaption);
  assert.ok(short.width * 15 <= twoColumns.widthTwips - 720);
  assert.ok(ordinary.height < short.height);
  assert.ok(Math.abs(ordinary.width - ordinary.height * 500 / 1600) < 1);
  assert.equal(isLongDocxCaption(ordinaryCaption, placement), false);
  assert.equal(isLongDocxCaption(ordinaryCaption.repeat(10), placement), true);
  assert.deepEqual(fitDocxImage({ width: 72, height: 63 }, placement), { width: 72, height: 63 });
  assert.deepEqual(fitDocxImage({ width: 2000, height: 1 }), { width: 500, height: 0.25 });
});
