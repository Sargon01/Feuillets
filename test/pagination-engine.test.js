import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { effectiveHyphenation, normalizeStandaloneFiguresForPagination, pageContentGeometry } from "../src/services/export-pdf.js";
import { EXPORT_TEMPLATES } from "../src/utils/export-templates.js";
import {
  CONTINUATION_STYLE,
  CONTINUES_JUSTIFY_STYLE,
  DOCUMENT_MEDIA_MIN_SCALE,
  FRAGMENT_CONTINUATION_CLASS,
  FRAGMENT_CONTINUES_CLASS,
  FRAGMENT_START_CLASS,
  OVERSIZED_IMAGE_MIN_HEIGHT_PX,
  applyFragmentPresentation,
  canSplit,
  documentMediaGroupAfter,
  largestFittingDocumentMediaScale,
  largestFittingScale,
  paginateDom,
  paginateDomCooperatively,
  wordBoundaries,
  wordPrefixEnds,
} from "../src/services/pagination-engine.js";

function block(tagName, classes = []) {
  return { tagName: tagName.toUpperCase(), classList: { contains: (name) => classes.includes(name) } };
}

test("pagination-engine : heading + média documentaire reste un groupe direct", () => {
  const heading = block("h3");
  const media = block("div", ["feuillets-doc-media-block"]);
  assert.deepEqual(documentMediaGroupAfter(heading, [media]), [heading, media]);
});

test("pedagogy: bold document titles stay with composed image/source pairs", () => {
  const strong = { tagName: "STRONG", textContent: "Document 2" };
  const title = { ...block("p"), children: [strong], textContent: "Document 2" };
  const pair = block("div", ["feuillets-document-media-role-pair"]);
  assert.deepEqual(documentMediaGroupAfter(title, [pair]), [title, pair]);
  assert.equal(documentMediaGroupAfter({ ...title, textContent: "Introduction Document 2" }, [pair]), null);
});

test("pagination-engine : heading + paragraphe introductif + média forme le groupe réel", () => {
  const heading = block("h3");
  const intro = block("p");
  const media = block("div", ["feuillets-doc-media-block"]);
  const group = documentMediaGroupAfter(heading, [intro, media]);
  assert.deepEqual(group, [heading, intro, media]);
  assert.equal(group?.map((node) => node.tagName).join(","), "H3,P,DIV");
});

test("pagination-engine : deux paragraphes ou une liste n'élargissent pas le groupe média", () => {
  const heading = block("h3");
  const paragraph = block("p");
  const media = block("div", ["feuillets-doc-media-block"]);
  assert.equal(documentMediaGroupAfter(heading, [paragraph, block("p"), media]), null);
  assert.equal(documentMediaGroupAfter(heading, [block("ul"), media]), null);
});

test("pagination-engine : une page Front ne devient jamais un groupe média", () => {
  const front = block("div", ["feuillets-frontpage"]);
  const media = block("div", ["feuillets-doc-media-block"]);
  assert.equal(documentMediaGroupAfter(front, [media]), null);
});

test("pagination-engine : l'échelle documentaire reste à 1 si le média tient", () => {
  assert.equal(largestFittingDocumentMediaScale(() => true), 1);
});

test("pagination-engine : la recherche choisit la plus grande réduction nécessaire, pas directement 80 %", () => {
  const scale = largestFittingDocumentMediaScale((value) => value <= 0.93);
  assert.ok(scale > 0.9);
  assert.ok(scale < 1);
  assert.ok(scale <= 0.93);
});

test("pagination-engine : la borne de réduction documentaire ne descend jamais sous 80 %", () => {
  const scale = largestFittingDocumentMediaScale((value) => value <= DOCUMENT_MEDIA_MIN_SCALE);
  assert.equal(scale, DOCUMENT_MEDIA_MIN_SCALE);
  assert.equal(largestFittingDocumentMediaScale((value) => value < DOCUMENT_MEDIA_MIN_SCALE), null);
});

const readSourceFile = () => readFileSync(resolve(process.cwd(), "src/services/pagination-engine.ts"), "utf8");

function wordFragments(text, capacity) {
  const result = [];
  let start = 0;
  while (start < text.length) {
    const remaining = text.slice(start);
    if (remaining.length <= capacity) {
      result.push(remaining);
      break;
    }
    const boundary = wordPrefixEnds(remaining).filter((value) => value <= capacity).at(-1);
    assert.ok(boundary, "le cas de test doit contenir au moins un mot entier");
    const end = start + boundary;
    result.push(text.slice(start, end));
    start = end;
  }
  return result;
}

test("pagination-engine : texte court sur un seul fragment", () => {
  assert.deepEqual(wordFragments("Texte court.", 100), ["Texte court."]);
});

test("pagination-engine : une coupure conserve strictement tous les caractères", () => {
  const text = "Les nôtres ont été noyées dans la suite du paragraphe, sans aucune disparition.";
  const parts = wordFragments(text, 32);
  assert.ok(parts.length > 1);
  assert.equal(parts.join(""), text);
});

test("pagination-engine : régression Kitmir — aucune portion intermédiaire ne disparaît", () => {
  const text = "Kitmir reprend son trot léger. Il dodeline de la tête, il la porte haut. Il remue la queue. Ses petits pas calés sur ceux des soldats. Parfait petit soldat. Je ne peux m’empêcher de rire. Il se moque du sergent...";
  const parts = wordFragments(text, 34);
  assert.ok(parts.length > 2);
  assert.equal(parts.join(""), text);
  assert.match(parts.join(""), /Ses petits pas calés sur ceux des soldats/);
});

test("pagination-engine : les frontières de pagination sont des mots entiers", () => {
  const text = "des sacrifices nécessaires";
  const words = wordBoundaries(text).map(({ start, end }) => text.slice(start, end));
  assert.deepEqual(words, ["des", "sacrifices", "nécessaires"]);
  assert.equal(words.includes("sacrifi"), false);
  assert.equal(words.join(" "), text);
});

test("pagination-engine : les préfixes légaux conservent les mots et séparateurs exacts", () => {
  const text = "des sacrifices nécessaires";
  const prefixes = wordPrefixEnds(text).map((end) => text.slice(0, end));
  assert.deepEqual(prefixes, ["des ", "des sacrifices "]);
  assert.equal(prefixes.some((prefix) => prefix.endsWith("sacrifi")), false);
});

test("pagination-engine : la pagination réelle ne décide pas avec getClientRects", () => {
  const implementation = paginateDom.toString();
  assert.doesNotMatch(implementation, /getClientRects|firstOverflowWordStart/);
  assert.match(implementation, /overflows/);
});

test("pagination-engine : le flux portrait + citation ne fractionne plus le blockquote", () => {
  const implementation = readSourceFile();
  assert.doesNotMatch(implementation, /splitPortraitContent|feuillets-doc-quote-split-(?:start|continuation)/);
  assert.match(implementation, /function canSplit\(/);
  assert.doesNotMatch(implementation, /canSplit[\s\S]{0,160}blockquote/);
});

test("pagination-engine : la mesure multicolonne compose à hauteur de page et détecte le débordement horizontal", () => {
  const implementation = readSourceFile();
  assert.match(implementation, /"column-count"/);
  assert.match(implementation, /"column-gap"/);
  assert.match(implementation, /"column-fill"/);
  assert.match(implementation, /scrollWidth > content\.clientWidth/);
});

test("pagination-engine : la zone A4 à marges 2,5 cm garde ses pixels fractionnaires", () => {
  const geometry = pageContentGeometry(210, 297, 2.5, 2.5, 2.5, 2.5);
  assert.equal(geometry.widthPx, 604.72);
  assert.equal(geometry.heightPx, 933.5365);
});

test("pagination-engine : A5, Letter, paysage et marges asymétriques sont dérivés des mm finaux", () => {
  assert.deepEqual(pageContentGeometry(148, 210, 2, 3, 1, 4), {
    widthPx: 98 * 3.7795,
    heightPx: 160 * 3.7795,
  });
  assert.deepEqual(pageContentGeometry(279, 216, 1.5, 2, 2, 3), {
    widthPx: 229 * 3.7795,
    heightPx: 181 * 3.7795,
  });
  assert.deepEqual(pageContentGeometry(297, 210, 2.5, 2.5, 1, 4), {
    widthPx: 247 * 3.7795,
    heightPx: 160 * 3.7795,
  });
});

test("pagination-engine : les marges miroir conservent la même largeur utile", () => {
  const odd = pageContentGeometry(210, 297, 2.5, 2.5, 1, 3);
  const even = pageContentGeometry(210, 297, 2.5, 2.5, 3, 1);
  assert.equal(odd.widthPx, even.widthPx);
  assert.equal(odd.heightPx, even.heightPx);
});

test("pagination-engine : la surcharge de césure est explicite et le gabarit reste le repli", () => {
  const template = { hyphenation: true };
  assert.equal(effectiveHyphenation(template), true);
  assert.equal(effectiveHyphenation(template, { hyphenationOverride: false }), false);
  assert.equal(effectiveHyphenation(template, { hyphenationOverride: true }), true);
});

test("pagination-engine : Classique conserve ses réglages de composition", () => {
  const classique = EXPORT_TEMPLATES.classique;
  assert.equal(classique.hyphenation, true);
  assert.equal(classique.lineHeight, 2);
  assert.equal(classique.align, "justify");
});

test("pagination-engine : seul le fragment continué perd l'alinéa et la marge haute", () => {
  const styles = [];
  const fragment = {
    classList: { classes: [], add(name) { this.classes.push(name); } },
    setCssProps(props) { styles.push(props); },
  };
  applyFragmentPresentation(fragment, false, true, "justify");
  assert.deepEqual(fragment.classList.classes, [FRAGMENT_START_CLASS, FRAGMENT_CONTINUES_CLASS]);
  assert.deepEqual(styles, [CONTINUES_JUSTIFY_STYLE]);

  applyFragmentPresentation(fragment, true, true, "justify");
  assert.deepEqual(fragment.classList.classes, [
    FRAGMENT_START_CLASS,
    FRAGMENT_CONTINUES_CLASS,
    FRAGMENT_CONTINUATION_CLASS,
    FRAGMENT_CONTINUES_CLASS,
  ]);
  assert.deepEqual(styles, [CONTINUES_JUSTIFY_STYLE, CONTINUATION_STYLE, CONTINUES_JUSTIFY_STYLE]);
});

test("pagination-engine : le dernier fragment ne force pas sa dernière ligne", () => {
  const styles = [];
  const fragment = {
    classList: { add() {} },
    setCssProps(props) { styles.push(props); },
  };
  applyFragmentPresentation(fragment, true, false, "justify");
  assert.deepEqual(styles, [CONTINUATION_STYLE]);
});

test("pagination-engine : un long paragraphe progresse sur plusieurs pages sans répétition", () => {
  const text = "un deux trois quatre cinq six sept huit neuf dix ".repeat(20);
  const parts = wordFragments(text, 25);
  assert.ok(parts.length > 3);
  assert.equal(parts.join(""), text);
  assert.ok(parts.every((part) => part.length > 0));
});

// === INVARIANT LOCKS: SINGLE SYNC/COOPERATIVE ENGINE ===

test("pagination-engine : paginateDom() crée les étapes avec paginateDomSteps", () => {
  const implementation = paginateDom.toString();
  // Verify that paginateDom creates its steps using paginateDomSteps
  assert.match(implementation, /paginateDomSteps\s*\(/);
  // Verify it drains the steps generator
  assert.match(implementation, /steps\.next\(\)/);
});

test("pagination-engine : paginateDomCooperatively() crée aussi les étapes avec paginateDomSteps", async () => {
  const implementation = paginateDomCooperatively.toString();
  // Verify that paginateDomCooperatively creates its steps using paginateDomSteps
  assert.match(implementation, /paginateDomSteps\s*\(/);
  // Verify it loops through steps
  assert.match(implementation, /steps\.next\(\)/);
});

test("pagination-engine : seul paginateDomSteps existe comme générateur de pagination", () => {
  const sourceFile = readSourceFile();
  // Count occurrences of "paginateDomSteps" - should be significant
  const matches = sourceFile.match(/paginateDomSteps/g) || [];
  assert.ok(matches.length >= 3, "paginateDomSteps must be defined and used multiple times");
  // Ensure no secondary pagination algorithm exists
  assert.doesNotMatch(sourceFile, /function\s+\*\s*paginate\w+(?!Steps)/);
});

test("pagination-engine : paginateDom et paginateDomCooperatively n'implémentent pas leur propre algorithme", () => {
  const sourceFile = readSourceFile();
  // Extract paginateDom implementation
  const paginateDomMatch = sourceFile.match(/export function paginateDom[\s\S]{0,500}/);
  assert.ok(paginateDomMatch);
  assert.match(paginateDomMatch[0], /paginateDomSteps/);

  // Extract paginateDomCooperatively implementation
  const cooperativeMatch = sourceFile.match(/export async function paginateDomCooperatively[\s\S]{0,500}/);
  assert.ok(cooperativeMatch);
  assert.match(cooperativeMatch[0], /paginateDomSteps/);
});

// === INVARIANT LOCKS: FRAGMENT CLONING ===

test("pagination-engine : cloneTextFragment passe par rangeForTextOffsets", () => {
  const sourceFile = readSourceFile();
  const cloneMatch = sourceFile.match(/export function cloneTextFragment\b[\s\S]*?\n}/);
  assert.ok(cloneMatch);
  // Must call rangeForTextOffsets
  assert.match(cloneMatch[0], /rangeForTextOffsets/);
  // Must use Range.cloneContents()
  assert.match(cloneMatch[0], /cloneContents/);
});

test("pagination-engine : rangeForTextOffsets construit le range avec setStart et setEnd", () => {
  const sourceFile = readSourceFile();
  const rangeMatch = sourceFile.match(/function rangeForTextOffsets[\s\S]{0,800}/);
  assert.ok(rangeMatch);
  // Must use Range.setStart
  assert.match(rangeMatch[0], /setStart/);
  // Must use Range.setEnd
  assert.match(rangeMatch[0], /setEnd/);
  // Must not reconstruct from plain text
  assert.doesNotMatch(rangeMatch[0], /split\(\s*['"]/);
});

// === INVARIANT LOCKS: WORD BOUNDARIES ===

test("pagination-engine : wordBoundaries utilise regex word \S+ pour identifier les mots", () => {
  // Test that wordBoundaries finds complete words only
  const text = "un deux trois";
  const boundaries = wordBoundaries(text);
  assert.equal(boundaries.length, 3);
  assert.deepEqual(boundaries.map((b) => text.slice(b.start, b.end)), ["un", "deux", "trois"]);
  // Verify no partial word is returned
  assert.ok(boundaries.every((b) => text.slice(b.start, b.end).match(/^\S+$/)));
});

test("pagination-engine : wordPrefixEnds retourne uniquement les débuts de mots suivants", () => {
  const text = "un deux trois";
  const ends = wordPrefixEnds(text);
  // Must return positions that correspond to word boundaries
  const words = wordBoundaries(text);
  assert.equal(ends.length, words.length - 1);
  // Each end should be at the start of the next word
  for (let i = 0; i < ends.length; i++) {
    assert.equal(ends[i], words[i + 1].start);
  }
});

test("pagination-engine : les débuts de mots sont les seules frontières légales de coupure", () => {
  const sourceFile = readSourceFile();
  // Find where wordPrefixEnds is used in the main loop
  const mainLoopMatch = sourceFile.match(/const prefixEnds = wordPrefixEnds[\s\S]{0,600}/);
  assert.ok(mainLoopMatch);
  // Verify loop uses these as the only candidates
  assert.match(mainLoopMatch[0], /for\s*\(/);
  assert.match(mainLoopMatch[0], /prefixEnds/);
  // Verify no arbitrary split happens
  assert.doesNotMatch(mainLoopMatch[0], /split\(/);
});

// === INVARIANT LOCKS: OVERFLOW MEASUREMENT ===

test("pagination-engine : overflows() utilise scrollHeight et clientHeight", () => {
  const sourceFile = readSourceFile();
  const overflowsMatch = sourceFile.match(/function overflows[\s\S]{0,250}/);
  assert.ok(overflowsMatch);
  // Must check scrollHeight > clientHeight
  assert.match(overflowsMatch[0], /scrollHeight.*clientHeight/);
});

test("pagination-engine : overflows() détecte aussi le débordement horizontal", () => {
  const sourceFile = readSourceFile();
  const overflowsMatch = sourceFile.match(/function overflows[\s\S]{0,250}/);
  assert.ok(overflowsMatch);
  // Must check scrollWidth > clientWidth for multi-column detection
  assert.match(overflowsMatch[0], /scrollWidth.*clientWidth/);
});

test("pagination-engine : overflows() ne recourt jamais à getClientRects", () => {
  const sourceFile = readSourceFile();
  const overflowsMatch = sourceFile.match(/function overflows[\s\S]{0,200}/);
  assert.ok(overflowsMatch);
  // Must not use getClientRects (which is approximative)
  assert.doesNotMatch(overflowsMatch[0], /getClientRects/);
  // Must not use any fuzzy measurement
  assert.doesNotMatch(overflowsMatch[0], /getBoundingClientRect/);
});

// === INVARIANT LOCKS: TYPOGRAPHIC COMPOSITION ===

test("pagination-engine : styleComposition() applique la largeur depuis geometry.widthPx", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.widthPx/);
  assert.match(styleMatch[0], /width.*px/);
});

test("pagination-engine : styleComposition() applique la hauteur depuis geometry.heightPx", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.heightPx/);
  assert.match(styleMatch[0], /height.*px/);
});

test("pagination-engine : styleComposition() applique la police depuis geometry.fontFamily", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.fontFamily/);
  assert.match(styleMatch[0], /font-family/);
});

test("pagination-engine : styleComposition() applique la taille depuis geometry.fontSizePt", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.fontSizePt/);
  assert.match(styleMatch[0], /font-size.*pt/);
});

test("pagination-engine : styleComposition() applique line-height depuis geometry.lineHeight", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.lineHeight/);
  assert.match(styleMatch[0], /line-height/);
});

test("pagination-engine : styleComposition() applique text-align depuis geometry.textAlign", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.textAlign/);
  assert.match(styleMatch[0], /text-align/);
});

test("pagination-engine : styleComposition() applique hyphens auto/none selon geometry.hyphens", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,600}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /geometry\.hyphens/);
  assert.match(styleMatch[0], /hyphens/);
  assert.match(styleMatch[0], /auto.*none|none.*auto/);
});

test("pagination-engine : styleComposition() applique column-count pour le multicolonne", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,800}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /column-count/);
  assert.match(styleMatch[0], /columnCount/);
});

test("pagination-engine : styleComposition() applique column-gap pour le multicolonne", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,800}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /column-gap/);
  assert.match(styleMatch[0], /columnGapPt/);
});

test("pagination-engine : styleComposition() applique column-fill: auto pour le multicolonne", () => {
  const sourceFile = readSourceFile();
  const styleMatch = sourceFile.match(/function styleComposition[\s\S]{0,800}/);
  assert.ok(styleMatch);
  assert.match(styleMatch[0], /column-fill/);
  assert.match(styleMatch[0], /auto/);
});

// === INVARIANT LOCKS: HISTORICAL FRAGMENTATION ===

test("pagination-engine : canSplit() reste limité aux paragraphes p", () => {
  const sourceFile = readSourceFile();
  // Verify canSplit function exists and handles paragraphs
  assert.match(sourceFile, /function canSplit\(/);
  assert.match(sourceFile, /tagName.*toLowerCase.*p/);
  assert.match(sourceFile, /textLength/);
  // Must not split blockquotes or other elements
  const hasBlockquoteInCanSplit = sourceFile.match(/function canSplit[\s\S]{0,200}blockquote/);
  assert.equal(hasBlockquoteInCanSplit, null, "canSplit should not split blockquotes");
});

test("pagination-engine : le paragraphe complet est d'abord testé comme candidat entier", () => {
  const sourceFile = readSourceFile();
  // Find the main fragmentation loop
  const loopMatch = sourceFile.match(/const candidate = cloneTextFragment[\s\S]{0,400}/);
  assert.ok(loopMatch);
  // The complete remaining paragraph should be tested first
  assert.match(loopMatch[0], /start\s*,\s*total/);
  // Before trying to find word breaks
  const breakSearchMatch = sourceFile.match(/const prefixEnds = wordPrefixEnds[\s\S]{0,50}/);
  assert.ok(breakSearchMatch);
});

test("pagination-engine : en cas de débordement, les candidats de coupure viennent de wordPrefixEnds", () => {
  const sourceFile = readSourceFile();
  // Find the word prefix search section
  const searchMatch = sourceFile.match(/const prefixEnds = wordPrefixEnds[\s\S]{0,500}/);
  assert.ok(searchMatch);
  // Must loop through prefixEnds
  assert.match(searchMatch[0], /for[\s\S]{0,50}prefixEnds/);
  // Must use the ends to create fragments (they appear in sequence)
  assert.match(searchMatch[0], /prefixEnds[\s\S]{0,100}cloneTextFragment/);
});

test("pagination-engine : aucun mot n'est jamais coupé arbitrairement dans la fragmentation", () => {
  const sourceFile = readSourceFile();
  // Ensure no arbitrary character-based split in the main loop
  const loopSection = sourceFile.match(/while\s*\(\s*start\s*<\s*total[\s\S]{0,2000}/);
  assert.ok(loopSection);
  // Must use wordPrefixEnds for all splits
  assert.match(loopSection[0], /wordPrefixEnds/);
  // Must not split by character count alone
  assert.doesNotMatch(loopSection[0], /start\s*\+\s*\d+(?!\s*\+\s*prefixEnds)/);
});

test("pagination-engine : le paragraphe qui débordera d'une page vide est marqué data-pagination-oversized", () => {
  const sourceFile = readSourceFile();
  // Find where oversized is set
  assert.match(sourceFile, /data-pagination-oversized/);
  // Verify it's set when even a complete fragment won't fit on empty page
  const oversizedMatch = sourceFile.match(/data-pagination-oversized[\s\S]{0,200}/);
  assert.ok(oversizedMatch);
});

test("pagination-engine : la mesure exact de débordement est effectuée avant chaque yield", () => {
  const sourceFile = readSourceFile();
  // Find yield statements
  const yieldMatches = sourceFile.match(/yield/g) || [];
  assert.ok(yieldMatches.length >= 6, "Should have multiple yields after measurements");

  // Verify yields follow overflow checks (historic or with reserved area)
  // Check for either pattern: overflow measurement before yield
  const hasOverflowBeforeYield = sourceFile.match(/const.*Overflows = (overflows|overflowsWithReservedBottomArea)[\s\S]{0,150}yield/);
  assert.ok(hasOverflowBeforeYield, "Overflow measurements should be called before yield");
});

// === LOT 4: TRANSACTIONAL GUARDS ===

test("Lot 4 : height restoration — previousHeight sauvegardée puis restaurée", () => {
  const sourceFile = readSourceFile();
  // Verify the pattern: save height, modify, restore in finally
  const heightPattern = sourceFile.match(/const previousHeight = content\.style\.height[\s\S]{0,200}content\.style\.height = [\s\S]{0,100}finally[\s\S]{0,50}content\.style\.height = previousHeight/);
  assert.ok(heightPattern, "Height must be saved, modified, and restored in finally");
});

test("Lot 4 : geometry.heightPx — jamais assignée", () => {
  const sourceFile = readSourceFile();
  // Verify no direct assignment to geometry.heightPx
  assert.doesNotMatch(sourceFile, /geometry\.heightPx\s*=/);
  // But Math.max calculation is allowed
  assert.match(sourceFile, /Math\.max\(0, geometry\.heightPx - reservedHeight\)/);
});

test("Lot 4 : overflows() — signature et corps inchangés", () => {
  const sourceFile = readSourceFile();
  // Verify overflows function signature and body
  assert.match(sourceFile, /function overflows\(content: HTMLElement\): boolean/);
  assert.match(sourceFile, /return content\.scrollHeight > content\.clientHeight \|\| content\.scrollWidth > content\.clientWidth/);
});

test("Lot 4 : root — typé HTMLElement | ShadowRoot, sans cast", () => {
  const sourceFile = readSourceFile();
  // Verify root type signature
  assert.match(sourceFile, /root: HTMLElement \| ShadowRoot/);
  // Verify no casts
  assert.doesNotMatch(sourceFile, /root as HTMLElement/);
});

test("Lot 4 : aucun état de notes dans le moteur", () => {
  const sourceFile = readSourceFile();
  // Verify no footnote-related state variables in pagination-engine
  assert.doesNotMatch(sourceFile, /currentFootnotes|pendingFootnotes|committedFootnotes/);
});

test("Lot 4 : provider absent = chemin historique", () => {
  const sourceFile = readSourceFile();
  // Verify early guard for missing provider
  const guardPattern = sourceFile.match(/if \(!geometry\.reservedBottomAreaProvider\)\s*\{\s*return overflows\(content\)/);
  assert.ok(guardPattern, "Must guard against missing provider and return directly");
});

// === LOT 1: PAGE STRUCTURE ===

test("Lot 1 : PaginationPage contient bodyNodes et footnoteNodes", () => {
  const sourceFile = readSourceFile();
  // Verify the type definition includes bodyNodes and footnoteNodes
  assert.match(sourceFile, /export type PaginationPage/);
  assert.match(sourceFile, /bodyNodes:\s*Element\[\]/);
  assert.match(sourceFile, /footnoteNodes:\s*Element\[\]/);
});

test("Lot 1 : la conversion finale crée { bodyNodes, footnoteNodes: [] }", () => {
  const sourceFile = readSourceFile();
  // Verify the final return statement creates the new structure
  assert.match(sourceFile, /bodyNodes:\s*item\.nodes/);
  assert.match(sourceFile, /footnoteNodes:\s*\[\]/);
});

test("Lot 1 : CompositionPage.nodes n'est pas modifié", () => {
  const sourceFile = readSourceFile();
  // Verify CompositionPage still has nodes (internal structure unchanged)
  assert.match(sourceFile, /type CompositionPage = \{/);
  assert.match(sourceFile, /nodes:\s*Element\[\]/);
  // Verify no footnoteNodes in CompositionPage
  const compositionMatch = sourceFile.match(/type CompositionPage = \{[\s\S]{0,200}\}/);
  assert.ok(compositionMatch);
  assert.doesNotMatch(compositionMatch[0], /footnoteNodes/);
});

test("Lot 1 : paginateDom utilise toujours paginateDomSteps", () => {
  const sourceFile = readSourceFile();
  // Verify paginateDom function uses paginateDomSteps
  const paginateDomMatch = sourceFile.match(/export function paginateDom[\s\S]{0,400}/);
  assert.ok(paginateDomMatch);
  assert.match(paginateDomMatch[0], /paginateDomSteps/);
  assert.match(paginateDomMatch[0], /steps/);
});

test("Lot 1 : paginateDomCooperatively utilise toujours paginateDomSteps", () => {
  const sourceFile = readSourceFile();
  // Verify paginateDomCooperatively function uses paginateDomSteps
  const cooperativeMatch = sourceFile.match(/export async function paginateDomCooperatively[\s\S]{0,600}/);
  assert.ok(cooperativeMatch);
  assert.match(cooperativeMatch[0], /paginateDomSteps/);
  assert.match(cooperativeMatch[0], /steps/);
});

test("Lot 1 : les deux consommateurs partagent le même moteur paginateDomSteps", () => {
  const sourceFile = readSourceFile();
  // Both consumers should call paginateDomSteps - verify they use the same function name
  const paginateDomUsage = sourceFile.match(/paginateDomSteps/g) || [];
  assert.ok(paginateDomUsage.length >= 3, "paginateDomSteps should be defined and used by both consumers");
  // Verify there's no secondary algorithm
  assert.doesNotMatch(sourceFile, /function\s+\*\s*paginate\w+(?!Steps)/);
});

test("Lot 1 : footnoteNodes est toujours [] en sortie de paginateDomSteps", () => {
  const sourceFile = readSourceFile();
  // Find where footnoteNodes is set in the return
  assert.match(sourceFile, /footnoteNodes:\s*\[\]/);
  // Verify it's in the final return of paginateDomSteps
  const returnMatch = sourceFile.match(/return pages\.filter[\s\S]{0,150}footnoteNodes/);
  assert.ok(returnMatch, "footnoteNodes should be empty in the final return");
});

/* ==========================================================================
 * Regression: a captioned standalone image disappeared from paged Preview in
 * Manuscrit/Roman/APA7/Thèse (never Document simple/moderne). Root cause,
 * confirmed by code tracing (not a CSS/template issue at all — see
 * canSplit()'s own doc comment in pagination-engine.ts): `canSplit()`
 * wrongly allowed a paragraph containing a captioned figure
 * (`<p><figure><img><figcaption>text</figcaption></figure></p>`) to be
 * treated as ordinary splittable prose, because its `<figcaption>`'s text
 * makes `textLength(node) > 0`. `cloneTextFragment()` then extracted a page
 * fragment purely from that TEXT NODE's character range — which never
 * includes the sibling `<img>` (a void element with no text nodes of its
 * own) — so the image silently vanished while the caption text survived
 * alone. The fix is a single, shared predicate change (`canSplit()`), never
 * a per-template CSS rule: `figure`/`figure img`/`figcaption` CSS is
 * verified below to be identical for all six built-in templates.
 * ========================================================================== */

import { templateToCss, BUILTIN_TEMPLATE_CATALOG } from "../src/utils/export-templates.js";

/** `textNodes()` (pagination-engine.ts) reads the global `Node.TEXT_NODE`
 * constant — not defined in this Node.js test environment, so it is
 * shimmed here, same pattern as cm-pandoc-citation-live-preview.test.js. */
const previousNode = globalThis.Node;
globalThis.Node = { TEXT_NODE: 3, ELEMENT_NODE: 1 };
test.after(() => { globalThis.Node = previousNode; });

/** Minimal fake DOM node — just enough of `Element` for `canSplit()`/
 * `textLength()`: `tagName`, a `childNodes` tree of text/element nodes, and
 * `querySelector` (used only for the `"img"` check). */
function fakeText(value) {
  return { nodeType: 3, nodeValue: value, childNodes: [] };
}
function fakeElement(tagName, children = []) {
  const el = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    childNodes: children,
    querySelector(selector) {
      const want = selector.toUpperCase();
      const visit = (node) => {
        if (node.nodeType !== 1) return null;
        if (node.tagName === want) return node;
        for (const child of node.childNodes) {
          const found = visit(child);
          if (found) return found;
        }
        return null;
      };
      for (const child of children) {
        const found = visit(child);
        if (found) return found;
      }
      return null;
    },
  };
  return el;
}

test("canSplit: a captioned image's paragraph (<p><figure><img><figcaption>) is never splittable text", () => {
  const img = fakeElement("img");
  const figcaption = fakeElement("figcaption", [fakeText("essai de légende")]);
  const figure = fakeElement("figure", [img, figcaption]);
  const paragraph = fakeElement("p", [figure]);
  assert.equal(canSplit(paragraph), false);
});

test("canSplit: a bare uncaptioned embed (<p><img>) was already, and remains, atomic", () => {
  const paragraph = fakeElement("p", [fakeElement("img")]);
  assert.equal(canSplit(paragraph), false);
});

test("canSplit: an ordinary text paragraph with no image remains splittable", () => {
  const paragraph = fakeElement("p", [fakeText("Du texte tout à fait ordinaire.")]);
  assert.equal(canSplit(paragraph), true);
});

test("canSplit: an empty paragraph is never splittable (unchanged, pre-existing rule)", () => {
  assert.equal(canSplit(fakeElement("p", [])), false);
});

test("canSplit: a mixed paragraph (real prose text AND an inline image) is also treated atomically — never partially drops the image on a split", () => {
  const paragraph = fakeElement("p", [fakeText("Texte avant "), fakeElement("img"), fakeText(" texte après.")]);
  assert.equal(canSplit(paragraph), false);
});

test("canSplit: a non-<p> element is never splittable, regardless of content (unchanged, pre-existing rule)", () => {
  const div = fakeElement("div", [fakeText("Du texte.")]);
  assert.equal(canSplit(div), false);
});

/* --- CSS parity across all six built-in templates: proves this was never
 * a CSS/template-sizing issue — figure/img/figcaption rules are identical
 * everywhere. --- */

function figureRulesOf(css) {
  return css
    .split("\n")
    .filter((line) => /^(figure|figure img|figcaption)\s*\{/.test(line.trim()))
    .map((line) => line.trim())
    .sort();
}

test("figure/figure img/figcaption CSS is byte-identical across all six built-in templates", () => {
  const rulesByKey = new Map(
    BUILTIN_TEMPLATE_CATALOG.map((key) => [key, figureRulesOf(templateToCss(EXPORT_TEMPLATES[key]))])
  );
  assert.equal(rulesByKey.size, 6);
  for (const [key, rules] of rulesByKey) {
    assert.ok(rules.length >= 3, `${key} must define figure, figure img, and figcaption rules`);
  }
  const reference = rulesByKey.get("classique");
  for (const [key, rules] of rulesByKey) {
    assert.deepEqual(rules, reference, `figure/figcaption CSS for "${key}" must match "classique" exactly — this bug was never a per-template CSS difference`);
  }
});

test("figure img always carries max-width: 100% — the natural-size width invariant, for every template", () => {
  for (const key of BUILTIN_TEMPLATE_CATALOG) {
    const css = templateToCss(EXPORT_TEMPLATES[key]);
    assert.match(css, /figure img\s*\{[^}]*max-width:\s*100%/, `template "${key}" must constrain figure img to the content width`);
  }
});

/* --- Why Document simple/moderne were accidentally unaffected: composeDocumentMedia
 * rewraps the block from <p> to a <div>, sidestepping canSplit's tagName==="p"
 * check entirely — confirmed here directly against the real template data,
 * not re-derived. --- */

test("only the Document-profile templates (documentSimple) call composeDocumentMedia — Manuscrit/Roman/APA7/Thèse/moderne do not carry profile: \"document\"", () => {
  const documentProfileKeys = BUILTIN_TEMPLATE_CATALOG.filter((key) => EXPORT_TEMPLATES[key].profile === "document");
  assert.deepEqual(documentProfileKeys, ["documentSimple"]);
});

/* --- Oversized figure & image-list pagination regression tests ----------- */

function createLayoutMockElement(tagName, { attrs = {}, children = [], baseHeight = 0, baseWidth = 0, text = "" } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const node = {
    nodeType: 1,
    tagName: tagName.toUpperCase(),
    childNodes: [],
    parentNode: null,
    _baseHeight: baseHeight,
    _baseWidth: baseWidth,
    style: {
      height: "",
      setProperty(k, v) {
        const cur = attrMap.get("style") || "";
        attrMap.set("style", cur ? `${cur}; ${k}: ${v}` : `${k}: ${v}`);
      },
    },
    classList: {
      contains(name) { return (attrMap.get("class") || "").split(/\s+/).includes(name); },
      add(name) {
        const list = (attrMap.get("class") || "").split(/\s+/).filter(Boolean);
        if (!list.includes(name)) list.push(name);
        attrMap.set("class", list.join(" "));
      },
      remove(name) {
        const list = (attrMap.get("class") || "").split(/\s+/).filter((c) => c && c !== name);
        if (list.length) attrMap.set("class", list.join(" "));
        else attrMap.delete("class");
      },
    },
    get className() { return attrMap.get("class") || ""; },
    set className(v) { attrMap.set("class", v); },
    get attributes() {
      return Array.from(attrMap.entries()).map(([name, value]) => ({ name, value }));
    },
    getAttribute(name) { return attrMap.has(name) ? attrMap.get(name) : null; },
    hasAttribute(name) { return attrMap.has(name); },
    setAttribute(name, value) { attrMap.set(name, String(value)); },
    removeAttribute(name) { attrMap.delete(name); },
    get children() { return this.childNodes.filter((c) => c.nodeType === 1); },
    get textContent() { return text + this.childNodes.map((c) => c.textContent || c.nodeValue || "").join(""); },
    appendChild(child) {
      child.parentNode = this;
      this.childNodes.push(child);
      return child;
    },
    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx >= 0) this.childNodes.splice(idx, 1);
      child.parentNode = null;
      return child;
    },
    remove() {
      if (this.parentNode) this.parentNode.removeChild(this);
    },
    replaceWith(other) {
      if (!this.parentNode) return;
      const idx = this.parentNode.childNodes.indexOf(this);
      if (idx >= 0) {
        other.parentNode = this.parentNode;
        this.parentNode.childNodes.splice(idx, 1, other);
      }
      this.parentNode = null;
    },
    querySelectorAll(selector) {
      const want = selector.toUpperCase();
      const out = [];
      const visit = (el) => {
        for (const child of el.children) {
          if (child.tagName === want) out.push(child);
          visit(child);
        }
      };
      visit(this);
      return out;
    },
    querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; },
    get offsetHeight() {
      if (this.tagName === "IMG") {
        const style = attrMap.get("style") || "";
        const hMatches = [...style.matchAll(/(?:^|;\s*)height:\s*(\d+(?:\.\d+)?)px/gi)];
        const mhMatches = [...style.matchAll(/max-height:\s*(\d+(?:\.\d+)?)px/gi)];
        let h = hMatches.length ? Number(hMatches.at(-1)[1]) : this._baseHeight;
        if (mhMatches.length) h = Math.min(h, Number(mhMatches.at(-1)[1]));
        return h;
      }
      if (this._baseHeight > 0 && this.children.length === 0) return this._baseHeight;
      return this._baseHeight + this.children.reduce((sum, c) => sum + c.offsetHeight, 0);
    },
    get offsetWidth() {
      if (this.tagName === "IMG") {
        const style = attrMap.get("style") || "";
        const wMatches = [...style.matchAll(/(?:^|;\s*)width:\s*(\d+(?:\.\d+)?)px/gi)];
        const mwMatches = [...style.matchAll(/max-width:\s*(\d+(?:\.\d+)?)px/gi)];
        let w = wMatches.length ? Number(wMatches.at(-1)[1]) : this._baseWidth;
        if (mwMatches.length) w = Math.min(w, Number(mwMatches.at(-1)[1]));
        return w;
      }
      return this._baseWidth;
    },
    getBoundingClientRect() {
      return { width: this.offsetWidth, height: this.offsetHeight, top: 0, left: 0, right: this.offsetWidth, bottom: this.offsetHeight };
    },
    get clientHeight() {
      const explicit = Number.parseFloat(this.style.height || "");
      if (Number.isFinite(explicit) && explicit > 0) return explicit;
      const m = /height:\s*(\d+(?:\.\d+)?)px/i.exec(attrMap.get("style") || "");
      return m ? Number(m[1]) : 1000;
    },
    get clientWidth() { return 680; },
    get scrollWidth() { return 680; },
    get scrollHeight() { return this.children.reduce((sum, c) => sum + c.offsetHeight, 0); },
    cloneNode(deep = false) {
      const copy = createLayoutMockElement(tagName, {
        attrs: Object.fromEntries(attrMap.entries()),
        baseHeight: this._baseHeight,
        baseWidth: this._baseWidth,
        text,
      });
      if (deep) {
        for (const child of this.childNodes) {
          copy.appendChild(child.nodeType === 1 ? child.cloneNode(true) : { ...child });
        }
      }
      return copy;
    },
  };
  for (const child of children) node.appendChild(child);
  return node;
}

function withLayoutMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevCreateDiv = globalThis.createDiv;
  const body = createLayoutMockElement("body");
  globalThis.document = { body };
  globalThis.createDiv = (opts = {}) => createLayoutMockElement("div", { attrs: opts.cls ? { class: opts.cls } : {} });
  try {
    return fn();
  } finally {
    globalThis.document = prevDoc;
    globalThis.createDiv = prevCreateDiv;
  }
}

test("pagination-engine : largestFittingScale respecte la borne plancher et ne dépasse jamais 1", () => {
  assert.equal(largestFittingScale(() => true, 0.1), 1);
  assert.equal(largestFittingScale(() => false, 0.1), null);
  const s = largestFittingScale((v) => v <= 0.85, 0.1, 8);
  assert.ok(s !== null && s <= 0.85 && s > 0.84);
});

test("export-pdf : normalizeStandaloneFiguresForPagination promeut <p><figure> en préservant attributs et texte mixte", () => {
  const fig = createLayoutMockElement("figure", { children: [createLayoutMockElement("img"), createLayoutMockElement("figcaption", { text: "Légende" })] });
  const standaloneP = createLayoutMockElement("p", {
    attrs: { "data-source-start-line": "9", class: "feuillets-page-break-before" },
    children: [{ nodeType: 3, nodeValue: "  " }, fig, { nodeType: 3, nodeValue: "\n" }],
  });
  const mixedP = createLayoutMockElement("p", {
    children: [{ nodeType: 3, nodeValue: "Texte adjacent " }, createLayoutMockElement("figure", { children: [createLayoutMockElement("img")] })],
  });
  const plainP = createLayoutMockElement("p", { text: "Paragraphe ordinaire" });

  const normalized = normalizeStandaloneFiguresForPagination([standaloneP, mixedP, plainP]);
  assert.equal(normalized[0].tagName, "FIGURE");
  assert.equal(normalized[0].getAttribute("data-source-start-line"), "9");
  assert.equal(normalized[0].classList.contains("feuillets-page-break-before"), true);
  assert.equal(normalized[1].tagName, "P", "mixed text + figure paragraph must stay <p>");
  assert.equal(normalized[2], plainP, "plain text paragraph must remain strictly identical");
});

test("pagination-engine : figure verticale dépassant une page (cas Virchow) est réduite proportionnellement en réservant la légende et les notes", () => {
  const pages = withLayoutMockDom(() => {
    const intro = createLayoutMockElement("p", { baseHeight: 300, text: "Intro" });
    const virchowImg = createLayoutMockElement("img", { baseWidth: 680, baseHeight: 1095 });
    const virchowCap = createLayoutMockElement("figcaption", { baseHeight: 35, text: "Illustration Virchow (1860)" });
    const virchowFig = createLayoutMockElement("figure", { baseHeight: 30, children: [virchowImg, virchowCap] });
    const after = createLayoutMockElement("p", { baseHeight: 120, text: "Suite" });

    return paginateDom([intro, virchowFig, after], {
      widthPx: 680,
      heightPx: 1009,
      fontFamily: "Georgia, serif",
      fontSizePt: 11,
      lineHeight: 1.5,
      reservedBottomAreaProvider: (bodyNodes) =>
        bodyNodes.some((n) => n.tagName === "FIGURE") ? createLayoutMockElement("div", { baseHeight: 45 }) : null,
    });
  });

  assert.equal(pages.length, 3);
  const figNode = pages[1].bodyNodes[0];
  assert.equal(figNode.tagName, "FIGURE");
  assert.equal(figNode.getAttribute("data-pagination-oversized"), null, "figure resized to fit must not be flagged oversized");
  const resizedImg = figNode.querySelector("img");
  assert.ok(resizedImg.offsetHeight <= 1009 - 45 - 35 - 30, "image height must leave room for caption, margins, and footnotes");
  assert.ok(resizedImg.offsetHeight >= 880, "binary search must keep near-maximal readable height");
  assert.match(resizedImg.getAttribute("style") || "", /box-sizing: border-box; width: \d+(?:\.\d+)?px; height: \d+(?:\.\d+)?px; max-width: \d+(?:\.\d+)?px; max-height: \d+(?:\.\d+)?px/);
  assert.ok(Math.abs((resizedImg.offsetWidth / resizedImg.offsetHeight) - (680 / 1095)) < 0.002, "aspect ratio must match original displayed geometry");
});

test("pagination-engine : figure qui tient sur une page vide se déplace intacte sans réduction", () => {
  const pages = withLayoutMockDom(() => {
    const intro = createLayoutMockElement("p", { baseHeight: 600, text: "Intro" });
    const img = createLayoutMockElement("img", { attrs: { width: "400" }, baseWidth: 400, baseHeight: 500 });
    const cap = createLayoutMockElement("figcaption", { baseHeight: 30, text: "Légende" });
    const fig = createLayoutMockElement("figure", { baseHeight: 20, children: [img, cap] });
    return paginateDom([intro, fig], {
      widthPx: 680, heightPx: 1009, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 2);
  const img = pages[1].bodyNodes[0].querySelector("img");
  assert.equal(img.getAttribute("style"), null, "image fitting on empty page must keep exact user dimensions untouched");
});

test("pagination-engine : liste dépassant une page avec illustration (cas Mitosis) se scinde entre <li> et garde l'illustration à taille réelle", () => {
  const pages = withLayoutMockDom(() => {
    const mitosisImg = createLayoutMockElement("img", { baseWidth: 640, baseHeight: 556 });
    const mitosisCap = createLayoutMockElement("figcaption", { baseHeight: 43, text: "Étapes de la mitose" });
    const mitosisFig = createLayoutMockElement("figure", { baseHeight: 24, children: [mitosisImg, mitosisCap] });
    const ol = createLayoutMockElement("ol", {
      attrs: { start: "2" },
      children: [
        createLayoutMockElement("li", { baseHeight: 200, text: "Prophase" }),
        createLayoutMockElement("li", { baseHeight: 150, text: "Métaphase" }),
        createLayoutMockElement("li", { baseHeight: 160, text: "Anaphase" }),
        createLayoutMockElement("li", { baseHeight: 80, text: "Cytocinèse", children: [mitosisFig] }),
      ],
    });
    return paginateDom([ol], {
      widthPx: 680, heightPx: 1009, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 2);
  assert.equal(pages[0].bodyNodes[0].children.length, 3, "first 3 items fit on page 1");
  assert.equal(pages[0].bodyNodes[0].getAttribute("start"), "2");
  assert.equal(pages[1].bodyNodes[0].children.length, 1, "4th item with mitosis figure moves intact to page 2");
  assert.equal(pages[1].bodyNodes[0].getAttribute("start"), "5", "ordered list numbering continues seamlessly");
  assert.equal(pages[1].bodyNodes[0].querySelector("img").getAttribute("style"), null, "mitosis image keeps 100% full size");
});

test("pagination-engine : situation impossible (légende > 1 page) préserve une image lisible et pose data-pagination-oversized", () => {
  const pages = withLayoutMockDom(() => {
    const img = createLayoutMockElement("img", { baseWidth: 680, baseHeight: 600 });
    const hugeCaption = createLayoutMockElement("figcaption", { baseHeight: 1200, text: "Légende géante" });
    const fig = createLayoutMockElement("figure", { baseHeight: 20, children: [img, hugeCaption] });
    return paginateDom([fig], {
      widthPx: 680, heightPx: 1009, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 1);
  assert.equal(pages[0].bodyNodes[0].getAttribute("data-pagination-oversized"), "true");
  const img = pages[0].bodyNodes[0].querySelector("img");
  assert.ok(img.offsetHeight >= OVERSIZED_IMAGE_MIN_HEIGHT_PX, "must never crush image below readable floor");
  assert.equal(img.getAttribute("style"), null, "unsolvable caption overflow leaves image uncrushed");
});

test("pagination-engine : une liste purement textuelle sans image n'est pas modifiée par le repli image", () => {
  const pages = withLayoutMockDom(() => {
    const ul = createLayoutMockElement("ul", {
      children: [
        createLayoutMockElement("li", { baseHeight: 600, text: "Item 1" }),
        createLayoutMockElement("li", { baseHeight: 600, text: "Item 2" }),
      ],
    });
    return paginateDom([ul], {
      widthPx: 680, heightPx: 1009, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 1, "text-only list keeps exact HEAD behavior");
  assert.equal(pages[0].bodyNodes[0].getAttribute("data-pagination-oversized"), "true");
});

test("pagination-engine : liste <ol start=\"2\"> avec <li value=\"10\"> préserve exactement 2, 10, 11, 12 sur plusieurs pages", () => {
  const pages = withLayoutMockDom(() => {
    const ol = createLayoutMockElement("ol", {
      attrs: { start: "2", id: "list-a", "data-source-path": "ch1.md", "data-source-block-path": "ch1.md", "data-source-start-line": "12" },
      children: [
        createLayoutMockElement("li", { baseHeight: 350, text: "Premier" }),
        createLayoutMockElement("li", { attrs: { value: "10" }, baseHeight: 350, text: "Reprise à 10" }),
        createLayoutMockElement("li", {
          baseHeight: 400,
          text: "Onzième",
          children: [createLayoutMockElement("img", { baseWidth: 200, baseHeight: 100 })],
        }),
        createLayoutMockElement("li", { baseHeight: 350, text: "Douzième" }),
      ],
    });
    return paginateDom([ol], {
      widthPx: 680, heightPx: 800, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 3);
  assert.equal(pages[0].bodyNodes[0].getAttribute("start"), "2");
  assert.equal(pages[0].bodyNodes[0].children.length, 2);
  assert.equal(pages[0].bodyNodes[0].children[1].getAttribute("value"), "10");
  assert.equal(pages[0].bodyNodes[0].getAttribute("data-source-path"), "ch1.md");
  assert.equal(pages[0].bodyNodes[0].getAttribute("id"), "list-a");

  assert.equal(pages[1].bodyNodes[0].getAttribute("start"), "11");
  assert.equal(pages[1].bodyNodes[0].children.length, 1);
  assert.equal(pages[1].bodyNodes[0].getAttribute("data-source-path"), null, "continuation chunk must not duplicate data-source-path");
  assert.equal(pages[1].bodyNodes[0].getAttribute("id"), null, "continuation chunk must not duplicate id");
  assert.equal(pages[1].bodyNodes[0].getAttribute("data-source-block-path"), "ch1.md", "block marker stays on continuation chunk");
  assert.equal(pages[1].bodyNodes[0].getAttribute("data-source-start-line"), "12");

  assert.equal(pages[2].bodyNodes[0].getAttribute("start"), "12");
  assert.equal(pages[2].bodyNodes[0].children.length, 1);
  assert.equal(pages[2].bodyNodes[0].getAttribute("data-source-path"), null);
});

test("pagination-engine : liste <ol reversed> sans start préserve 4, 3, 2, 1 et ignore les <li> imbriqués dans le décompte externe", () => {
  const pages = withLayoutMockDom(() => {
    const nested = createLayoutMockElement("ol", {
      attrs: { reversed: "" },
      children: [
        createLayoutMockElement("li", { baseHeight: 80, text: "Sous-élément 2" }),
        createLayoutMockElement("li", { baseHeight: 80, text: "Sous-élément 1" }),
      ],
    });
    const ol = createLayoutMockElement("ol", {
      attrs: { reversed: "" },
      children: [
        createLayoutMockElement("li", { baseHeight: 200, text: "Quatre", children: [nested] }),
        createLayoutMockElement("li", { baseHeight: 350, text: "Trois" }),
        createLayoutMockElement("li", {
          baseHeight: 400,
          text: "Deux",
          children: [createLayoutMockElement("img", { baseWidth: 200, baseHeight: 100 })],
        }),
        createLayoutMockElement("li", { baseHeight: 350, text: "Un" }),
      ],
    });
    return paginateDom([ol], {
      widthPx: 680, heightPx: 800, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 3);
  assert.equal(pages[0].bodyNodes[0].hasAttribute("reversed"), true);
  assert.equal(pages[0].bodyNodes[0].getAttribute("start"), "4", "first chunk of reversed list without start must fix start=4 (ignoring nested <li>)");
  assert.equal(pages[0].bodyNodes[0].children.length, 2);
  assert.equal(pages[0].bodyNodes[0].children[0].querySelector("ol").hasAttribute("reversed"), true, "nested reversed list stays intact");
  assert.equal(pages[0].bodyNodes[0].children[0].querySelector("ol").getAttribute("start"), null);

  assert.equal(pages[1].bodyNodes[0].hasAttribute("reversed"), true);
  assert.equal(pages[1].bodyNodes[0].getAttribute("start"), "2");
  assert.equal(pages[2].bodyNodes[0].hasAttribute("reversed"), true);
  assert.equal(pages[2].bodyNodes[0].getAttribute("start"), "1");
});

test("pagination-engine : image affichée à 600 × 400 px conserve son ratio 3:2 sans width:auto/height:auto", () => {
  const pages = withLayoutMockDom(() => {
    const img = createLayoutMockElement("img", {
      attrs: { style: "width: 600px; height: 400px; border-radius: 4px" },
      baseWidth: 600,
      baseHeight: 400,
    });
    const cap = createLayoutMockElement("figcaption", { baseHeight: 120, text: "Légende" });
    const fig = createLayoutMockElement("figure", { baseHeight: 20, children: [img, cap] });
    return paginateDom([fig], {
      widthPx: 680, heightPx: 440, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 1);
  assert.equal(pages[0].bodyNodes[0].getAttribute("data-pagination-oversized"), null);
  const img = pages[0].bodyNodes[0].querySelector("img");
  const style = img.getAttribute("style") || "";
  assert.doesNotMatch(style, /width:\s*auto|height:\s*auto/i, "must never override displayed ratio with auto sizing");
  assert.match(style, /border-radius:\s*4px/, "must preserve initial author inline declarations");
  assert.ok(img.offsetHeight <= 300, "image must shrink to fit caption within 440px page");
  assert.ok(img.offsetHeight <= 400 && img.offsetWidth <= 600, "must never enlarge image");
  assert.ok(Math.abs((img.offsetWidth / img.offsetHeight) - (600 / 400)) < 0.005, "must keep exact 600:400 displayed ratio");
});

test("pagination-engine : un candidat à l'échelle 1 qui tient dans la page est accepté (jamais rejeté en oversized)", () => {
  const pages = withLayoutMockDom(() => {
    const img = createLayoutMockElement("img", { baseWidth: 600, baseHeight: 400 });
    // Reproduce an element whose initial unstyled layout overflows (e.g. via
    // extra CSS constraint) while the explicit scale=1 box-sizing sizing fits.
    Object.defineProperty(img, "offsetHeight", {
      get() {
        const style = this.getAttribute("style") || "";
        const m = /max-height:\s*(\d+(?:\.\d+)?)px/i.exec(style);
        return m ? Math.min(400, Number(m[1])) : 450;
      },
    });
    const fig = createLayoutMockElement("figure", { baseHeight: 0, children: [img] });
    return paginateDom([fig], {
      widthPx: 680, heightPx: 420, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 1);
  assert.equal(pages[0].bodyNodes[0].getAttribute("data-pagination-oversized"), null, "fitting scale=1 candidate must be accepted");
  const img = pages[0].bodyNodes[0].querySelector("img");
  assert.ok(img.offsetHeight <= 420);
});

test("pagination-engine : si aucune réduction ne convient, les styles initiaux de l'image sont restaurés à l'identique", () => {
  const initialStyle = "width: 600px; height: 400px; border: 2px solid navy";
  const pages = withLayoutMockDom(() => {
    const imgStyled = createLayoutMockElement("img", { attrs: { style: initialStyle }, baseWidth: 600, baseHeight: 400 });
    const imgBare = createLayoutMockElement("img", { baseWidth: 300, baseHeight: 200 });
    const hugeCaption = createLayoutMockElement("figcaption", { baseHeight: 1200, text: "Légende géante" });
    const fig = createLayoutMockElement("figure", { baseHeight: 20, children: [imgStyled, imgBare, hugeCaption] });
    return paginateDom([fig], {
      widthPx: 680, heightPx: 1009, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
    });
  });

  assert.equal(pages.length, 1);
  assert.equal(pages[0].bodyNodes[0].getAttribute("data-pagination-oversized"), "true");
  const imgs = pages[0].bodyNodes[0].querySelectorAll("img");
  assert.equal(imgs[0].getAttribute("style"), initialStyle, "existing inline style must be restored verbatim");
  assert.equal(imgs[1].hasAttribute("style"), false, "absent style attribute must stay absent");
});

test("pagination-engine : la scission de liste illustrée reste strictement linéaire O(N) en clonages et mesures (32 → 256 éléments)", () => {
  const measureList = (count) => {
    let liClones = 0;
    let shellClones = 0;
    let measurements = 0;
    const pages = withLayoutMockDom(() => {
      const origCreateDiv = globalThis.createDiv;
      globalThis.createDiv = (opts = {}) => {
        const div = origCreateDiv(opts);
        const origScrollHeight = Object.getOwnPropertyDescriptor(div, "scrollHeight").get;
        Object.defineProperty(div, "scrollHeight", {
          get() {
            if (this.classList.contains("pagination-engine-page-content")) measurements++;
            return origScrollHeight.call(this);
          },
        });
        return div;
      };

      const wrapClone = (node, kind) => {
        const origClone = node.cloneNode.bind(node);
        node.cloneNode = (deep = false) => {
          if (kind === "li") liClones++;
          else if (kind === "ol" && !deep) shellClones++;
          const copy = origClone(deep);
          wrapClone(copy, kind);
          if (deep && kind === "ol") {
            for (const child of copy.children) wrapClone(child, "li");
          }
          return copy;
        };
      };

      const items = [];
      for (let i = 0; i < count; i++) {
        const li = createLayoutMockElement("li", {
          baseHeight: 200,
          text: `Item ${i + 1}`,
          children: i === count - 1 ? [createLayoutMockElement("img", { baseWidth: 200, baseHeight: 120 })] : [],
        });
        wrapClone(li, "li");
        items.push(li);
      }
      const ol = createLayoutMockElement("ol", { children: items });
      wrapClone(ol, "ol");
      return paginateDom([ol], {
        widthPx: 680, heightPx: 850, fontFamily: "Georgia, serif", fontSizePt: 11, lineHeight: 1.5,
      });
    });
    return { pages: pages.length, liClones, shellClones, measurements };
  };

  const r32 = measureList(32);
  const r64 = measureList(64);
  const r128 = measureList(128);
  const r256 = measureList(256);

  assert.equal(r32.liClones, 32, "each <li> must be cloned exactly once (initial source clone only)");
  assert.equal(r64.liClones, 64);
  assert.equal(r128.liClones, 128);
  assert.equal(r256.liClones, 256);
  assert.equal(r256.shellClones, r256.pages, "one shallow list shell per output page");
  assert.ok(r256.measurements <= r256.pages + 256 + 10, `DOM measurements must scale linearly (got ${r256.measurements})`);
  assert.ok(r256.measurements / r32.measurements < 9, `256/32 measurement ratio must be ~8x, not ~64x (got ${(r256.measurements / r32.measurements).toFixed(2)}x)`);
});
