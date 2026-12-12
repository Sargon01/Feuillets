import assert from "node:assert/strict";
import test from "node:test";
import { Document, Footer, Header, Packer, Paragraph } from "docx";
import JSZip from "jszip";
import { TFolder } from "obsidian";
import { remapFeuilletsPathReferences } from "../src/carnet/core/path-reference-maintenance.js";
import { docxCoverSection } from "../src/services/docx-cover.js";
import { docxPageDimensions } from "../src/services/docx-page-layout.js";
import { fullPageCoverFor, setFullPageCover } from "../src/services/full-page-cover.js";
import { resolvePageGeometry } from "../src/services/page-geometry.js";

test("cover settings belong to a project or book and follow vault moves", () => {
  const project = new TFolder("Projet/Manuscrit");
  const book = new TFolder("Projet/Manuscrit/Ouvrage");
  const settings = { projectMeta: { [project.path]: { folderWorkspaces: { Ouvrage: { ouvrage: { version: 1 } } } } } };
  assert.equal(fullPageCoverFor(settings, project), undefined);
  const cover = { path: "Projet/Ressources/cover.png", enabled: true, fit: "fill" };
  setFullPageCover(settings, project, project, cover);
  assert.equal(fullPageCoverFor(settings, project, book), undefined);
  setFullPageCover(settings, project, book, { ...cover, fit: "fit", enabled: false });

  const restored = JSON.parse(JSON.stringify(settings));
  assert.equal(remapFeuilletsPathReferences(restored, "Projet/Ressources", "Images").changed, true);
  assert.deepEqual(fullPageCoverFor(restored, project), { ...cover, path: "Images/cover.png" });
  assert.deepEqual(fullPageCoverFor(restored, project, book), { path: "Images/cover.png", fit: "fit", enabled: false });
  setFullPageCover(restored, project, book);
  assert.equal(fullPageCoverFor(restored, project, book), undefined);
  assert.ok(fullPageCoverFor(restored, project));
});

const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAACklEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=", "base64");

for (const [size, orientation, width, height, fit, croppedAxis] of [
  ["A4", "portrait", 1000, 400, "fill", "l"],
  ["A4", "landscape", 400, 1000, "fill", "t"],
  ["A5", "portrait", 400, 1000, "fit"],
  ["A5", "landscape", 1000, 400, "fit"],
]) {
  test(`DOCX cover ${size} ${orientation} ${fit} has page-relative geometry and preserves manuscript section`, async () => {
    const page = docxPageDimensions(resolvePageGeometry({ pageSize: size, pageOrientation: orientation }, null));
    const cover = docxCoverSection({ width, height, fit }, page, { type: "png", data: png });
    const manuscript = {
      properties: { page: { size: page.size, margin: { left: 1400, top: 1500 } } },
      headers: { default: new Header({ children: [new Paragraph("Running header")] }) },
      footers: { default: new Footer({ children: [new Paragraph("Running footer")] }) },
      children: [new Paragraph("Editable manuscript")],
    };
    const zip = await JSZip.loadAsync(await Packer.toBuffer(new Document({ sections: [cover, manuscript] })));
    const xml = await zip.file("word/document.xml").async("string");
    const [front, body] = [...xml.matchAll(/<w:sectPr>.*?<\/w:sectPr>/gu)].map(match => match[0]);
    assert.match(front, /<w:type w:val="nextPage"\/>/u);
    assert.match(front, /<w:pgMar w:top="0" w:right="0" w:bottom="0" w:left="0"/u);
    assert.match(body, /<w:pgMar w:top="1500" .*?w:left="1400"/u);
    for (const section of [front, body]) {
      assert.ok(section.includes(`<w:pgSz w:w="${page.widthTwips}" w:h="${page.heightTwips}" w:orient="${orientation}"/>`));
    }
    assert.match(xml, /<wp:positionH relativeFrom="page"><wp:align>center<\/wp:align>/u);
    assert.match(xml, /<wp:positionV relativeFrom="page"><wp:align>center<\/wp:align>/u);
    const [, cx, cy] = xml.match(/<wp:extent cx="(\d+)" cy="(\d+)"/u).map(Number);
    if (fit === "fill") {
      assert.deepEqual([cx, cy], [page.widthTwips * 635, page.heightTwips * 635]);
      const [, left, right, top, bottom] = xml.match(/<a:srcRect l="(\d+)" r="(\d+)" t="(\d+)" b="(\d+)"/u).map(Number);
      assert.equal(left, right);
      assert.equal(top, bottom);
      assert.equal(left > 0, croppedAxis === "l");
      assert.equal(top > 0, croppedAxis === "t");
      const croppedRatio = (width * (1 - 2 * left / 100000)) / (height * (1 - 2 * top / 100000));
      assert.ok(Math.abs(cx / cy - croppedRatio) < 0.0001);
    } else {
      assert.ok(Math.abs(cx / cy - width / height) < 0.000001);
      assert.ok(cx === page.widthTwips * 635 || cy === page.heightTwips * 635);
      assert.match(xml, /<a:srcRect\/>/u);
    }
    assert.equal((xml.match(/<wp:anchor /gu) ?? []).length, 1);
    assert.match(xml, /Editable manuscript/u);
    assert.ok(Object.keys(zip.files).includes("word/header2.xml"));
    assert.doesNotMatch(await zip.file("word/header1.xml").async("string"), /Running header/u);
    assert.match(await zip.file("word/header2.xml").async("string"), /Running header/u);
    assert.doesNotMatch(await zip.file("word/footer1.xml").async("string"), /Running footer/u);
    assert.match(await zip.file("word/footer2.xml").async("string"), /Running footer/u);
  });
}
