import { sectionMarginDefaults } from "docx";
import type { PageGeometry } from "./page-geometry.js";

/** ImageRun uses CSS pixels at 96 dpi. Word page dimensions use twips. */
const TWIPS_PER_PX = 15;
const MAX_IMAGE_WIDTH_PX = 500;
export const DOCX_CAPTION_FONT_PT = 9;
export const DOCX_CAPTION_SPACING = { before: 80, after: 200 };

type MarginsCm = { top: number; bottom: number; left: number; right: number };

export interface DocxImageLayout {
  widthTwips: number;
  heightTwips: number;
}

export interface DocxImagePlacement {
  layout: DocxImageLayout;
  indentTwips: number;
  spacingTwips: number;
  lineMultiple: number;
  bodyFontPt: number;
}

export interface DocxImageSize {
  width: number;
  height: number;
}

function twipsFromMm(mm: number): number {
  return Math.round(mm * 1440 / 25.4);
}

export function docxPageDimensions(geometry: PageGeometry) {
  const widthTwips = twipsFromMm(geometry.widthMm);
  const heightTwips = twipsFromMm(geometry.heightMm);
  // docx swaps the sides when it writes a landscape section.
  const landscape = geometry.orientation === "landscape";
  return {
    widthTwips,
    heightTwips,
    size: {
      width: landscape ? heightTwips : widthTwips,
      height: landscape ? widthTwips : heightTwips,
      orientation: geometry.orientation,
    },
  };
}

export function docxImageLayout(
  page: DocxImageLayout,
  margins: MarginsCm,
  columns: number,
  gutterPt: number,
  headerLineTwips = 0,
  footerLineTwips = 0,
): DocxImageLayout {
  const left = twipsFromMm(margins.left * 10);
  const right = twipsFromMm(margins.right * 10);
  // The header and footer normally fit inside the margins. Only account for
  // their intrusion into the body when the corresponding margin is too small.
  const top = Math.max(twipsFromMm(margins.top * 10), headerLineTwips ? sectionMarginDefaults.HEADER + headerLineTwips : 0);
  const bottom = Math.max(twipsFromMm(margins.bottom * 10), footerLineTwips ? sectionMarginDefaults.FOOTER + footerLineTwips : 0);
  return {
    widthTwips: Math.floor((page.widthTwips - left - right - (columns - 1) * Math.round(gutterPt * 20)) / columns),
    heightTwips: page.heightTwips - top - bottom,
  };
}

export function docxFrontImageLayout(
  page: DocxImageLayout,
  margins: MarginsCm,
  bodyFontPt: number,
  lineMultiple: number,
  headerFooterLineTwips: number,
): DocxImageLayout {
  const layout = docxImageLayout(page, margins, 1, 0, headerFooterLineTwips, headerFooterLineTwips);
  // Word lays out the single-spaced opening bookmark, the closing bookmark,
  // and docx's section break paragraph even when all three are invisible.
  const paragraphReserve = Math.ceil((1 + 2 * lineMultiple) * bodyFontPt * 20 * 1.25);
  return { ...layout, heightTwips: layout.heightTwips - paragraphReserve };
}

function captionLineTwips(placement: DocxImagePlacement): number {
  return DOCX_CAPTION_FONT_PT * 20 * 1.25 * Math.max(1, placement.lineMultiple);
}

/** A conservative allowance for the italic caption in the paragraph's column. */
function captionHeightTwips(text: string, placement: DocxImagePlacement): number {
  if (!text) return 0;
  const usableWidth = Math.max(1, placement.layout.widthTwips - placement.indentTwips);
  const charactersPerLine = Math.max(1, Math.floor(usableWidth / (DOCX_CAPTION_FONT_PT * 20 * 0.6)));
  const lines = text.split("\n").reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charactersPerLine)), 0);
  return (lines + 1) * captionLineTwips(placement) + DOCX_CAPTION_SPACING.before + DOCX_CAPTION_SPACING.after;
}

export function isLongDocxCaption(text: string, placement: DocxImagePlacement | undefined): boolean {
  if (!placement) return text.length > 2000;
  return captionHeightTwips(text, placement) > placement.layout.heightTwips * 0.4;
}

function roundedFittedAxis(scaled: number, original: number, limit: number): number {
  const rounded = scaled < 1 ? scaled : Math.round(scaled);
  return Math.min(original, Math.floor(limit), rounded);
}

export function fitDocxImage(
  { width, height }: DocxImageSize,
  placement?: DocxImagePlacement,
  caption = "",
  widthPct?: number,
): DocxImageSize {
  let maxWidth = widthPct !== undefined ? Number.POSITIVE_INFINITY : MAX_IMAGE_WIDTH_PX;
  let maxHeight = Number.POSITIVE_INFINITY;
  if (placement) {
    const { layout, indentTwips, spacingTwips, bodyFontPt } = placement;
    const captionReserve = isLongDocxCaption(caption, placement)
      ? 2 * captionLineTwips(placement) + DOCX_CAPTION_SPACING.before
      : captionHeightTwips(caption, placement);
    const lineDescent = bodyFontPt * 20 * 0.3;
    const availableWidth = Math.max(1, (layout.widthTwips - indentTwips) / TWIPS_PER_PX);
    maxWidth = widthPct !== undefined ? availableWidth : Math.min(maxWidth, availableWidth);
    maxHeight = Math.max(1, (layout.heightTwips - spacingTwips - captionReserve - lineDescent) / TWIPS_PER_PX);
  }
  if (widthPct !== undefined) {
    const baseWidth = Number.isFinite(maxWidth) ? maxWidth : MAX_IMAGE_WIDTH_PX;
    const targetWidth = Math.max(1, Math.round(baseWidth * (widthPct / 100)));
    const safeW = Math.max(1, width);
    const targetHeight = Math.max(1, Math.round(targetWidth * (height / safeW)));
    if (targetWidth <= maxWidth && targetHeight <= maxHeight) return { width: targetWidth, height: targetHeight };
    const scale = Math.min(maxWidth / targetWidth, maxHeight / targetHeight);
    return {
      width: Math.max(1, Math.floor(targetWidth * scale)),
      height: Math.max(1, Math.floor(targetHeight * scale)),
    };
  }
  if (width <= maxWidth && height <= maxHeight) return { width, height };

  // Keep the historical whole-pixel sizing on downscale. Both axes stay
  // inside the available box, including when a bound is fractional.
  if (maxWidth / width <= maxHeight / height) {
    const fittedWidth = Math.floor(maxWidth);
    return { width: fittedWidth, height: roundedFittedAxis(height * fittedWidth / width, height, maxHeight) };
  }
  const fittedHeight = Math.floor(maxHeight);
  return { width: roundedFittedAxis(width * fittedHeight / height, width, maxWidth), height: fittedHeight };
}
