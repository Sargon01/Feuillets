/**
 * Adaptateur temporaire des gabarits historiques vers le modèle V2.
 * Aucun exporteur ne le consomme encore : cette couche pure prépare la
 * migration sans modifier les comportements actuels.
 */

const DEFAULT_MARGINS: Margins = { top: 2.5, bottom: 2.5, left: 2.5, right: 2.5 };

function cloneMargins(margins: Margins): Margins {
  return { top: margins.top, bottom: margins.bottom, left: margins.left, right: margins.right };
}

function legacyMargins(tpl: ExportTemplate): Margins {
  if (tpl.marginsCm) return cloneMargins(tpl.marginsCm);
  if (typeof tpl.marginCm === "number") {
    return { top: tpl.marginCm, bottom: tpl.marginCm, left: tpl.marginCm, right: tpl.marginCm };
  }
  return cloneMargins(DEFAULT_MARGINS);
}

function profileFor(key: string): ExportTemplateV2["profile"] {
  if (key === "classique") return "manuscript";
  if (key === "apa" || key === "these") return "academic";
  return "document";
}

/** Les documents V2 commencent directement par leur contenu, sauf lorsqu'une
 * vraie page de titre a déjà été écrite par l'autrice. */
export function shouldGenerateGenericTitlePage(profile: TemplateProfile | undefined, hasAuthoredTitlePage: boolean): boolean {
  if (hasAuthoredTitlePage) return false;
  return profile !== "document";
}

function normalizedPageSize(value: string | undefined): TemplatePageSize {
  if (value === "A4" || value === "A5" || value === "Letter" || value === "letter") return value;
  return "A4";
}

function normalizedAlign(value: string | undefined): TemplateAlign {
  if (value === "left" || value === "center" || value === "right" || value === "justify") return value;
  return "left";
}

function normalizedOutputLayout(value: string | undefined): PdfOutputLayout {
  return value === "two-up-successive" || value === "two-up-duplicate" ? value : "single";
}

/** Absent ou valeur inconnue = "legacy" (compatibilité absolue — §6 du lot
 * "rôle document / repères sémantiques") : un ancien gabarit sans ce champ
 * garde son rendu Preview/PDF historique tant que l'autrice ne choisit pas
 * explicitement "Afficher"/"Masquer". */
function normalizedSemanticRoleMarkers(value: string | undefined): "legacy" | "show" | "hide" {
  return value === "show" || value === "hide" ? value : "legacy";
}

function normalizedSemanticRoleFrames(value: unknown): ExportTemplateV2["semanticRoleFrames"] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const out: Partial<Record<string, "border" | "tinted">> = {};
  for (const [key, mode] of Object.entries(value as Record<string, unknown>)) {
    const k = key.trim().toLowerCase();
    if (/^[a-z][a-z0-9-]*$/u.test(k) && (mode === "border" || mode === "tinted")) out[k] = mode;
  }
  return Object.keys(out).length ? out : undefined;
}

const HEADING_LEVELS = ["h1", "h2", "h3", "h4", "h5", "h6"] as const;

export function normalizeDropCap(value: Partial<TemplateDropCap> = {}): TemplateDropCap {
  const fontFamily = typeof value.fontFamily === "string" ? value.fontFamily.trim() : "";
  const color = typeof value.colorHex === "string" ? value.colorHex.trim() : "";
  const colorHex = /^#[\da-f]{6}$/iu.test(color) ? color
    : /^#[\da-f]{3}$/iu.test(color) ? "#" + [...color.slice(1)].map((digit) => digit.repeat(2)).join("") : "";
  return {
    enabled: value.enabled === true,
    afterH1: value.afterH1 !== false,
    afterH2: value.afterH2 !== false,
    lines: Number.isFinite(value.lines) ? Math.max(2, Math.min(5, Math.round(value.lines!))) : 3,
    spacingPt: Number.isFinite(value.spacingPt) ? Math.max(0, Math.min(36, value.spacingPt!)) : 4,
    kind: value.kind === "raised" ? "raised" : "drop",
    shortParagraphs: value.shortParagraphs === "raised" || value.shortParagraphs === "small-caps" || value.shortParagraphs === "none"
      ? value.shortParagraphs : "auto",
    dialogue: value.dialogue === "none" ? "none" : "small-caps",
    ...(/^(?:[\p{L}\p{M}\p{N}_ -]+|"[^"\\;{}<>\r\n]+"|'[^'\\;{}<>\r\n]+')(?: *, *(?:[\p{L}\p{M}\p{N}_ -]+|"[^"\\;{}<>\r\n]+"|'[^'\\;{}<>\r\n]+'))*$/u.test(fontFamily) ? { fontFamily } : {}),
    ...(colorHex ? { colorHex: colorHex.toLowerCase() } : {}),
  };
}

function cloneStyle(style: HeadingStyle | HeadingStyleV2 | undefined): HeadingStyleV2 {
  if (!style) return {};
  const { align, ...rest } = style;
  return align === undefined ? rest : { ...rest, align: normalizedAlign(align) };
}

function applyGeneralHeadingFont(style: HeadingStyleV2, generalHeadingFont: string | undefined): HeadingStyleV2 {
  if (!generalHeadingFont) return style;
  if (typeof style.fontFamily === "string" && style.fontFamily.trim()) return style;
  return { ...style, fontFamily: generalHeadingFont };
}

function trimmedHeadingFont(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function normalizedHeadings(tpl: ExportTemplate): ExportTemplateV2["headings"] {
  const source = tpl.headings || (tpl.chapterTitle ? { h1: tpl.chapterTitle } : null);
  const defaults = source ? {} : { h1: { pageBreakBefore: true }, h2: { pageBreakBefore: true } };
  const generalHeadingFont = trimmedHeadingFont(tpl.headingFontFamily);
  return Object.fromEntries(HEADING_LEVELS.map((level) => [
    level,
    applyGeneralHeadingFont(cloneStyle(source?.[level as keyof typeof source] || defaults[level as keyof typeof defaults]), generalHeadingFont),
  ])) as ExportTemplateV2["headings"];
}

function cloneTitlePage(titlePage: ExportTemplate["titlePage"] | ExportTemplateV2["titlePage"] | undefined): ExportTemplateV2["titlePage"] {
  return { styles: Object.fromEntries(Object.entries(titlePage?.styles ?? {}).map(([role, style]) => [role, { ...style }])) };
}

/** Rend un V2 existant complet, même s'il provient d'une première version
 * partielle du format. Cette normalisation est pure et ne relit jamais un
 * gabarit intégré. */
export function normalizeV2Template(tpl: ExportTemplateV2): ExportTemplateV2 {
  const page = tpl.page || {} as ExportTemplateV2["page"];
  const body = tpl.body || {} as ExportTemplateV2["body"];
  const suppliedHeadings = tpl.headings || {};
  const legacyHeadingFont = trimmedHeadingFont((tpl as { headingFontFamily?: unknown }).headingFontFamily);
  const outputLayout = page.outputLayout ? normalizedOutputLayout(page.outputLayout) : undefined;
  return {
    version: 2,
    profile: tpl.profile || "document",
    page: {
      size: normalizedPageSize(page.size),
      orientation: page.orientation === "landscape" ? "landscape" : "portrait",
      marginsCm: cloneMargins(page.marginsCm || DEFAULT_MARGINS),
      mirrorMargins: !!page.mirrorMargins,
      ...(outputLayout && outputLayout !== "single" ? { outputLayout } : {}),
      columns: { count: page.columns?.count ?? 1, gutterPt: page.columns?.gutterPt ?? 0 },
    },
    body: {
      fontFamily: body.fontFamily || "'Times New Roman', Times, serif",
      fontSizePt: body.fontSizePt ?? 12,
      lineHeight: body.lineHeight ?? 1.5,
      align: normalizedAlign(body.align),
      firstLineIndentPt: body.firstLineIndentPt ?? 0,
      paragraphSpacingBeforePt: body.paragraphSpacingBeforePt ?? 0,
      paragraphSpacingAfterPt: body.paragraphSpacingAfterPt ?? 0,
      hyphenation: !!body.hyphenation,
      ...(body.colorHex ? { colorHex: body.colorHex } : {}),
      ...(body.dropCap && typeof body.dropCap === "object" && !Array.isArray(body.dropCap) ? { dropCap: normalizeDropCap(body.dropCap) } : {}),
    },
    headings: Object.fromEntries(HEADING_LEVELS.map((level) => [level, applyGeneralHeadingFont(cloneStyle(suppliedHeadings[level]), legacyHeadingFont)])) as ExportTemplateV2["headings"],
    blockquote: tpl.blockquote ? { ...tpl.blockquote } : {},
    sceneDivider: tpl.sceneDivider ?? "",
    header: {
      enabled: tpl.header?.enabled !== false, left: tpl.header?.left ?? "{title}", center: tpl.header?.center ?? "", right: tpl.header?.right ?? "{author}",
      distanceCm: tpl.header?.distanceCm ?? 0.75, bodyGapPt: tpl.header?.bodyGapPt ?? 3, differentOddEven: !!tpl.header?.differentOddEven,
    },
    footer: {
      enabled: tpl.footer?.enabled !== false, left: tpl.footer?.left ?? "", center: tpl.footer?.center ?? "", right: tpl.footer?.right ?? "Page {page} sur {pages}",
      distanceCm: tpl.footer?.distanceCm ?? 0.75, bodyGapPt: tpl.footer?.bodyGapPt ?? 3,
    },
    firstPage: { hideHeader: tpl.firstPage?.hideHeader !== false, pageNumberPosition: tpl.firstPage?.pageNumberPosition ?? "right" },
    titlePage: cloneTitlePage(tpl.titlePage),
    semanticRoleMarkers: normalizedSemanticRoleMarkers(tpl.semanticRoleMarkers),
    ...(normalizedSemanticRoleFrames(tpl.semanticRoleFrames) ? { semanticRoleFrames: normalizedSemanticRoleFrames(tpl.semanticRoleFrames) } : {}),
  };
}

/** Gabarit V2 neuf, neutre et complet pour la création utilisateur.
 * Cette fabrique ne lit ni n'écrit aucun réglage : l'UI la transmet telle
 * quelle au chemin canonique createCustomTemplateFromV2(). */
export function createDefaultExportTemplateV2(): ExportTemplateV2 {
  return normalizeV2Template({
    version: 2,
    profile: "document",
    page: {
      size: "A4",
      orientation: "portrait",
      marginsCm: cloneMargins(DEFAULT_MARGINS),
      mirrorMargins: false,
      columns: { count: 1, gutterPt: 0 },
    },
    body: {
      fontFamily: "'Times New Roman', Times, serif",
      fontSizePt: 12,
      lineHeight: 1.5,
      align: "left",
      firstLineIndentPt: 0,
      paragraphSpacingBeforePt: 0,
      paragraphSpacingAfterPt: 0,
      hyphenation: false,
    },
    headings: { h1: {}, h2: {}, h3: {}, h4: {}, h5: {}, h6: {} },
    blockquote: {},
    sceneDivider: "",
    header: { enabled: true, left: "{title}", center: "", right: "{author}", distanceCm: 0.75, bodyGapPt: 3, differentOddEven: false },
    footer: { enabled: true, left: "", center: "", right: "Page {page} sur {pages}", distanceCm: 0.75, bodyGapPt: 3 },
    firstPage: { hideHeader: true, pageNumberPosition: "right" },
    titlePage: { styles: {} },
    semanticRoleMarkers: "legacy",
  });
}

/** Transforme une définition legacy et, facultativement, ses réglages PDF
 * en V2. Les deux entrées sont seulement lues ; tous les objets retournés
 * sont des copies indépendantes. */
export function normalizeLegacyTemplate(
  tpl: ExportTemplate,
  legacySettings: Partial<FeuilletsSettings> = {}
): ExportTemplateV2 {
  const fontSizePt = tpl.fontSizePt ?? 12;
  const settingsMargins = legacySettings.pdfMarginTop !== undefined
    || legacySettings.pdfMarginBottom !== undefined
    || legacySettings.pdfMarginLeft !== undefined
    || legacySettings.pdfMarginRight !== undefined;
  const baseMargins = legacyMargins(tpl);
  const marginsCm: Margins = settingsMargins
    ? {
      top: legacySettings.pdfMarginTop ?? baseMargins.top,
      bottom: legacySettings.pdfMarginBottom ?? baseMargins.bottom,
      left: legacySettings.pdfMarginLeft ?? baseMargins.left,
      right: legacySettings.pdfMarginRight ?? baseMargins.right,
    }
    : baseMargins;

  return normalizeV2Template({
    version: 2,
    profile: tpl.profile ?? profileFor(tpl.key),
    page: {
      size: normalizedPageSize(legacySettings.pdfPageSize),
      orientation: legacySettings.pdfOrientation ?? (tpl.pageOrientation === "landscape" ? "landscape" : "portrait"),
      marginsCm,
      mirrorMargins: legacySettings.pdfMirrorMargins ?? false,
      columns: tpl.columns ? { ...tpl.columns } : { count: 1, gutterPt: 0 },
    },
    body: {
      fontFamily: tpl.fontFamily ?? "'Times New Roman', Times, serif",
      fontSizePt,
      lineHeight: tpl.lineHeight ?? 1.5,
      align: normalizedAlign(tpl.align),
      firstLineIndentPt: tpl.indent ? (tpl.indentPt ?? fontSizePt * 1.5) : 0,
      paragraphSpacingBeforePt: tpl.paragraphSpacingPt ?? 0,
      paragraphSpacingAfterPt: tpl.paragraphSpacingAfterPt ?? (tpl.paragraphSpacing ? fontSizePt : 0),
      hyphenation: !!tpl.hyphenation,
      ...(tpl.colorHex ? { colorHex: tpl.colorHex } : {}),
      ...(tpl.dropCap ? { dropCap: tpl.dropCap } : {}),
    },
    headings: normalizedHeadings(tpl),
    blockquote: tpl.blockquote ? { ...tpl.blockquote } : {},
    sceneDivider: tpl.sceneDivider ?? "",
    header: {
      enabled: tpl.header?.enabled ?? legacySettings.pdfEnableHeaders !== false, left: tpl.header?.left ?? legacySettings.pdfHeaderLeft ?? "{title}", center: tpl.header?.center ?? legacySettings.pdfHeaderCenter ?? "", right: tpl.header?.right ?? legacySettings.pdfHeaderRight ?? "{author}",
      distanceCm: tpl.header?.distanceCm ?? legacySettings.pdfHeaderDistanceCm ?? 0.75, bodyGapPt: tpl.header?.bodyGapPt ?? legacySettings.pdfHeaderBodyGapPt ?? 3, differentOddEven: tpl.header?.differentOddEven ?? !!legacySettings.pdfDiffHeaders,
    },
    footer: {
      enabled: tpl.footer?.enabled ?? legacySettings.pdfEnableFooters !== false, left: tpl.footer?.left ?? legacySettings.pdfFooterLeft ?? "", center: tpl.footer?.center ?? legacySettings.pdfFooterCenter ?? "", right: tpl.footer?.right ?? legacySettings.pdfFooterRight ?? "Page {page} sur {pages}",
      distanceCm: tpl.footer?.distanceCm ?? legacySettings.pdfFooterDistanceCm ?? 0.75, bodyGapPt: tpl.footer?.bodyGapPt ?? legacySettings.pdfFooterBodyGapPt ?? 3,
    },
    firstPage: { hideHeader: tpl.firstPage?.hideHeader ?? legacySettings.pdfHideFirstPageHeader !== false, pageNumberPosition: tpl.firstPage?.pageNumberPosition ?? legacySettings.pdfPageNumberPosition ?? "right" },
    titlePage: cloneTitlePage(tpl.titlePage),
    semanticRoleMarkers: normalizedSemanticRoleMarkers(tpl.semanticRoleMarkers),
    ...(normalizedSemanticRoleFrames(tpl.semanticRoleFrames) ? { semanticRoleFrames: normalizedSemanticRoleFrames(tpl.semanticRoleFrames) } : {}),
  });
}
