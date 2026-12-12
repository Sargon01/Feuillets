import {
  Footer, Header, HorizontalPositionAlign, HorizontalPositionRelativeFrom, ImageRun, LineRuleType, Paragraph,
  SectionType, TextWrappingType, VerticalPositionAlign, VerticalPositionRelativeFrom,
  type IContext, type IImageOptions, type ISectionOptions,
} from "docx";
import { t } from "../i18n/index.js";
import { docxPageDimensions } from "./docx-page-layout.js";
import type { CoverImage } from "./full-page-cover.js";

type Crop = { l: number; t: number; r: number; b: number };

function setSourceRectangle(node: unknown, crop: Crop): boolean {
  if (!node || typeof node !== "object") return false;
  const record = node as Record<string, unknown>;
  if ("a:srcRect" in record) {
    record["a:srcRect"] = { _attr: crop };
    return true;
  }
  return Object.values(record).some(child => setSourceRectangle(child, crop));
}

class CroppedCoverRun extends ImageRun {
  constructor(options: IImageOptions, private readonly crop: Crop) {
    super(options);
  }

  prepForXml(context: IContext) {
    const xml = super.prepForXml(context);
    // ImageRun writes an empty DrawingML source rectangle. Populate it on
    // this run so Word can crop the original media and edit the crop later.
    if (!setSourceRectangle(xml, this.crop)) throw new Error("Missing DOCX cover source rectangle");
    return xml;
  }
}

export function docxCoverSection(
  cover: Pick<CoverImage, "width" | "height" | "fit">,
  page: ReturnType<typeof docxPageDimensions>,
  media: { type: "png" | "jpg" | "gif" | "bmp"; data: Uint8Array },
): ISectionOptions {
  // ImageRun takes pixels at 96 dpi. Use the same rounded twips as w:pgSz.
  const width = page.widthTwips / 15;
  const height = page.heightTwips / 15;
  const scale = Math.min(width / cover.width, height / cover.height);
  const fill = cover.fit === "fill";
  const name = t("frontMatter.cover.image");
  const options = {
    ...media,
    transformation: fill ? { width, height } : { width: cover.width * scale, height: cover.height * scale },
    floating: {
      horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, align: HorizontalPositionAlign.CENTER },
      verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, align: VerticalPositionAlign.CENTER },
      wrap: { type: TextWrappingType.NONE },
      allowOverlap: true,
    },
    altText: { name, title: name, description: name },
  };
  // DrawingML uses 1/1000 of a percent. Crop both sides of the extra axis
  // equally, then map just that source rectangle to the page-sized frame.
  const ratio = (width / height) / (cover.width / cover.height);
  const x = Math.min(49999, Math.round(Math.max(0, 1 - ratio) * 50000));
  const y = Math.min(49999, Math.round(Math.max(0, 1 - 1 / ratio) * 50000));
  const image = fill && (x || y)
    ? new CroppedCoverRun(options, { l: x, r: x, t: y, b: y })
    : new ImageRun(options);
  return {
    properties: {
      type: SectionType.NEXT_PAGE,
      page: { size: page.size, margin: { top: 0, bottom: 0, left: 0, right: 0, header: 0, footer: 0, gutter: 0 } },
    },
    headers: { default: new Header({ children: [] }) },
    footers: { default: new Footer({ children: [] }) },
    children: [new Paragraph({ spacing: { before: 0, after: 0, line: 20, lineRule: LineRuleType.EXACT }, children: [image] })],
  };
}
