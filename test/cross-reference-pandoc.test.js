import { test } from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { PreviewView } from "../src/views/preview-view.js";
import { createCrossReferenceDetectionSession } from "../src/services/cross-reference-context.js";
import { detectCrossReferenceTargets } from "../src/services/cross-reference-detection.js";
import { createCrossReferenceContext } from "../src/services/cross-reference-context.js";
import { createCrossReferenceLink } from "../src/services/cross-reference-resolution.js";
import { emptyCrossReferenceStore } from "../src/services/cross-reference-model.js";
import {
  PANDOC_XREF_RAW_CLASS,
  maskPandocCrossReferenceContexts,
  hasPandocCrossReferenceSyntax,
  resolvePandocCrossReferences,
  scanPandocCrossReferenceOccurrences,
} from "../src/services/cross-reference-pandoc.js";
import {
  applySourceCrossReferenceReplacements,
  compositionCrossReferencePlan,
} from "../src/services/cross-reference-composition.js";
import { saveCrossReferenceStore } from "../src/services/cross-reference-store.js";
import { formatCrossReference } from "../src/services/cross-reference-format.js";
import { extractIllustrationCaptions, generateTableOfIllustrations } from "../src/services/tables-generator.js";
import { extractManuscriptHeadings, generateSummary, generateTableOfContents } from "../src/services/contents-generator.js";
import { applyNativeCslToStaticRender } from "../src/services/pandoc-citation-static-csl.js";
import { buildNoteAwarePandocCitationDocument } from "../src/services/pandoc-citation-notes.js";
import { parsePandocCitationDocument } from "../src/services/pandoc-citation-parser.js";
import { applyCompileTransforms, normalizePandocNonBreakingSpaces } from "../src/utils/compile-text.js";
import { createFakeVault } from "./helpers/fake-vault.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";

function settingsFor(projectFolder, extra = {}) {
  return { ...DEFAULT_SETTINGS, projectFolder, ...extra };
}

function makeVault(filesByPath) {
  const folderMap = new Map();
  const entries = [];
  const ensureDir = (dirPath) => {
    if (folderMap.has(dirPath)) return folderMap.get(dirPath);
    const folder = new TFolder(dirPath);
    folder.children = [];
    const parentPath = dirPath.includes("/") ? dirPath.slice(0, dirPath.lastIndexOf("/")) : "";
    if (parentPath) {
      const parent = ensureDir(parentPath);
      folder.parent = parent;
      parent.children.push(folder);
    }
    folderMap.set(dirPath, folder);
    entries.push(folder);
    return folder;
  };
  for (const [filePath, content] of Object.entries(filesByPath)) {
    const file = new TFile(filePath, content);
    file.stat = { mtime: 1, size: content.length };
    const parentPath = filePath.includes("/") ? filePath.slice(0, filePath.lastIndexOf("/")) : "";
    if (parentPath) {
      const parent = ensureDir(parentPath);
      file.parent = parent;
      parent.children.push(file);
    }
    entries.push(file);
  }
  const { vault, fileManager } = createFakeVault(entries);
  return { app: { vault, fileManager, metadataCache: { getFileCache: () => null } } };
}

test("cross-reference-detection : détecte {#fig:id} (avec attributs conservés et code inline), {#sec:id} et \\label{sec:id}", () => {
  const md = [
    "# Chapitre {#sec:chap .unnumbered}",
    "",
    "### Modèle de `kt_simul`",
    "\\label{sec:model}",
    "",
    "![Trajectoire de `kt_simul` avec [@Smith2020]](img/a.png){#fig:traj width=50% .wide}",
    "",
    "```markdown",
    "### Ignoré {#sec:code}",
    "\\label{sec:code2}",
    "![Ignoré](img/b.png){#fig:code}",
    "```",
    "",
    "%%",
    "### Commenté",
    "\\label{sec:commented}",
    "%%",
    "",
    "`![Inline](img/c.png){#fig:inline}`",
  ].join("\n");

  const targets = detectCrossReferenceTargets("P/ch1.md", md);
  const secs = targets.filter((t) => t.type === "section");
  const figs = targets.filter((t) => t.type === "figure");

  assert.equal(secs.length, 2);
  assert.equal(secs[0].externalId, "sec:chap");
  assert.equal(secs[0].titleOrCaption, "Chapitre");
  assert.equal(secs[0].externalIdCleanup?.replacement, " {.unnumbered}");

  assert.equal(secs[1].externalId, "sec:model");
  assert.equal(secs[1].titleOrCaption, "Modèle de `kt_simul`");
  assert.equal(secs[1].externalIdCleanup?.replacement, "");

  assert.equal(figs.length, 1);
  assert.equal(figs[0].externalId, "fig:traj");
  assert.equal(figs[0].externalIdCleanup?.replacement, "{width=50% .wide}");
  assert.ok(figs[0].captionRange, "figure must expose exact captionRange");
  assert.equal(md.slice(figs[0].captionRange.start, figs[0].captionRange.end), "Trajectoire de `kt_simul` avec [@Smith2020]");
});

test("scanPandocCrossReferenceOccurrences : respecte toutes les protections et les contextes réels [@cite] (voir @fig:x)", () => {
  const md = [
    "---",
    "note: @fig:fm",
    "---",
    "",
    "Texte [@Wei2005] (voir [@fig:ndc80]A) et [@Gay2012a] (voir @sec:three-state).",
    "Référence (@fig:virchow), nue @fig:proteicdomain., mixte [@fig:ndc80; @Wei2005].",
    "Protégés : `@fig:code`, https://example.org/@fig:url, [lien](path/@fig:dest \"@fig:title\"), [[@fig:wiki]], \\@fig:esc, user@fig:mail.com.",
    "<!-- @fig:html --> %% @fig:obs %%",
    "",
    "    @fig:indented",
  ].join("\n");

  const occs = scanPandocCrossReferenceOccurrences(md);
  assert.deepEqual(
    occs.map((o) => ({ form: o.form, raw: o.raw, ids: o.items.map((i) => i.id) })),
    [
      { form: "brackets", raw: "[@fig:ndc80]", ids: ["fig:ndc80"] },
      { form: "bare", raw: "@sec:three-state", ids: ["sec:three-state"] },
      { form: "parens", raw: "(@fig:virchow)", ids: ["fig:virchow"] },
      { form: "bare", raw: "@fig:proteicdomain", ids: ["fig:proteicdomain"] },
      { form: "mixed-brackets", raw: "[@fig:ndc80; @Wei2005]", ids: ["fig:ndc80"] },
    ],
  );
});

test("resolvePandocCrossReferences : conventions de rendu, anti-doublons, titres numérotés vs intitulés et zéro double préfixe", () => {
  const md = [
    "## 2.1 Dynamique {#sec:num}",
    "",
    "### « Fission yeast » {#sec:quoted}",
    "",
    "### Méthodes avancées",
    "\\label{sec:plain}",
    "",
    "Voir @fig:a, (@fig:a), [@fig:a]A, la figure @fig:a et Fig. @fig:b.",
    "En @sec:num, la section @sec:num, en @sec:quoted, l'annexe @sec:plain, la section @sec:plain.",
    "@sec:plain commence une phrase.",
    "",
    "![Légende avec @sec:quoted et [@Smith2020]](a.png){#fig:a}",
    "",
    "![Figure 2 : Déjà numérotée](b.png){#fig:b}",
  ].join("\n");

  const detected = detectCrossReferenceTargets("P/ch1.md", md);
  const ctx = createCrossReferenceContext({ type: "project", projectRoot: "P" }, detected);
  const res = resolvePandocCrossReferences(ctx, [{ path: "P/ch1.md", content: md, bibliography: { status: "none" } }], "fr");
  const out = applySourceCrossReferenceReplacements(md, "P/ch1.md", res.replacements);

  assert.match(out, /Voir Figure 1, \(Figure 1\), Figure 1A, la figure 1 et Fig\. 2\./);
  assert.match(out, /En Section 2\.1, la section 2\.1, en section « Fission yeast », l'annexe «\u00a0Méthodes avancées\u00a0», la section «\u00a0Méthodes avancées\u00a0»\./);
  assert.match(out, /Section «\u00a0Méthodes avancées\u00a0» commence une phrase\./);
  assert.match(out, /!\[Figure 1 — Légende avec section « Fission yeast » et \[@Smith2020\]\]\(a\.png\)/);
  assert.match(out, /!\[Figure 2 : Déjà numérotée\]\(b\.png\)/, "must not double-prefix manually numbered caption");
  assert.doesNotMatch(out, /\{#(?:fig|sec):|\\label\{sec:/);
  assert.doesNotMatch(out, /figure Figure|section Section|section section/i);

  const segs = [{ path: "P/ch1.md", text: out, frontType: null }];
  const toc = generateTableOfContents(segs, "fr");
  const summary = generateSummary(segs, "fr");
  assert.doesNotMatch(toc, /\{#sec:|\\label\{sec:/);
  assert.doesNotMatch(summary, /\{#sec:|\\label\{sec:/);
});

test("coexistence CSL : clés BibTeX fig:/sec: préservées, collisions / biblio indisponible / doublons / out-of-scope / mixtes protégés contre CSL", async () => {
  const md = [
    "Bib seule : [@fig:bibonly] et @sec:bibonly.",
    "Collision : [@fig:collide].",
    "Doublon : @fig:dup.",
    "Hors portée : @sec:other.",
    "Mixte : [@fig:ok; @Smith2020].",
    "Valide : (@fig:ok).",
    "",
    "![OK](ok.png){#fig:ok}",
    "![Col](c.png){#fig:collide}",
    "![Dup1](d1.png){#fig:dup}",
    "![Dup2](d2.png){#fig:dup}",
  ].join("\n");
  const otherMd = "## Annexe distante {#sec:other}\n";

  const detected = detectCrossReferenceTargets("P/ch1.md", md);
  const projectDetected = [...detected, ...detectCrossReferenceTargets("P/ch2.md", otherMd, { fileOrder: 1 })];
  const ctx = createCrossReferenceContext({ type: "selection", projectRoot: "P", paths: ["P/ch1.md"] }, detected);

  // 1. Available bibliography with fig:bibonly, sec:bibonly, fig:collide, Smith2020
  const bibAvailable = { status: "available", keys: new Set(["fig:bibonly", "sec:bibonly", "fig:collide", "Smith2020"]) };
  const res = resolvePandocCrossReferences(
    ctx,
    [{ path: "P/ch1.md", content: md, bibliography: bibAvailable }],
    "fr",
    projectDetected,
  );
  const out = applySourceCrossReferenceReplacements(md, "P/ch1.md", res.replacements);

  assert.match(out, /Bib seule : \[@fig:bibonly\] et @sec:bibonly\./, "pure BibTeX fig:/sec: keys stay untouched for CSL");
  assert.match(out, /Collision : <span class="feuillets-xref-raw" data-feuillets-xref-status="collision">\[@fig:collide\]<\/span>\./);
  assert.match(out, /Doublon : <span class="feuillets-xref-raw" data-feuillets-xref-status="duplicate">@fig:dup<\/span>\./);
  assert.match(out, /Hors portée : <span class="feuillets-xref-raw" data-feuillets-xref-status="out-of-scope">@sec:other<\/span>\./);
  assert.match(out, /Mixte : <span class="feuillets-xref-raw" data-feuillets-xref-status="mixed-cluster">\[@fig:ok\]<\/span>; \[@Smith2020\]\./);
  assert.match(out, /Valide : \(Figure 1\)\./);
  assert.deepEqual(
    res.diagnostics.map((d) => d.status),
    ["collision", "duplicate", "out-of-scope", "mixed-cluster"],
  );

  // 2. Unavailable bibliography must NEVER be treated as empty
  const resUnavail = resolvePandocCrossReferences(
    ctx,
    [{ path: "P/ch1.md", content: md, bibliography: { status: "unavailable", reason: "missing_file" } }],
    "fr",
    projectDetected,
  );
  const outUnavail = applySourceCrossReferenceReplacements(md, "P/ch1.md", resUnavail.replacements);
  assert.match(outUnavail, /Valide : <span class="feuillets-xref-raw" data-feuillets-xref-status="bibliography-unavailable">\(@fig:ok\)<\/span>\./);

  // 3. Static CSL renderer must NEVER transmit `.feuillets-xref-raw` spans to the CSL host
  const sentKeys = [];
  const makeNode = (tagName, cls, text, children = []) => {
    const node = {
      nodeType: tagName ? 1 : 3,
      tagName,
      nodeValue: tagName ? null : text,
      classList: { contains: (c) => (cls || "").split(/\s+/).includes(c) },
      attributes: [],
      childNodes: [],
      parentNode: null,
      ownerDocument: {
        createTextNode: (t) => makeNode(null, null, t),
        createElement: (t) => makeNode(t.toUpperCase(), "", ""),
      },
      querySelectorAll: () => [],
    };
    for (const child of children) {
      child.parentNode = node;
      node.childNodes.push(child);
    }
    return node;
  };
  const container = makeNode("DIV", "", "", [
    makeNode("P", "", "", [
      makeNode(null, null, "OK "),
      makeNode("SPAN", PANDOC_XREF_RAW_CLASS, "", [makeNode(null, null, "[@fig:collide]")]),
      makeNode(null, null, " et "),
      makeNode(null, null, "[@Smith2020]"),
    ]),
  ]);
  const vault = makeVault({
    "P/Work/ch1.md": "OK [@Smith2020]",
    "P/Recherche/refs.bib": "@article{Smith2020, author={Smith}, year={2020}, title={T}}\n@article{fig:collide, author={Col}, year={2020}, title={C}}",
    "P/Recherche/style.csl": "<style/>",
  });
  const settings = settingsFor("P", {
    projectMeta: {
      P: {
        pandocCitationPreviewStyle: "csl",
        researchFolderLinks: { "P/Work": "P/Recherche" },
        folderWorkspaces: {
          Work: { version: 1, citekeyBibliographyPath: "refs.bib", citekeyCslPath: "style.csl" },
        },
      },
    },
  });
  const host = {
    async renderPreparedDocument(_id, prepared) {
      sentKeys.push(...prepared.clusters.flatMap((c) => c.items.map((i) => i.id)));
      return { status: "error", reason: "probe-stop" };
    },
    disposeDocument() {},
  };
  await applyNativeCslToStaticRender({
    app: vault.app,
    settings,
    host,
    projectRoot: vault.app.vault.getAbstractFileByPath("P"),
    container,
    sources: [{ path: "P/Work/ch1.md", text: "OK [@Smith2020]" }],
    documentId: "test:csl-protection",
  });
  assert.deepEqual(sentKeys, ["Smith2020"], "ambiguous .feuillets-xref-raw occurrence must never be sent to CSL");

  // 4. End-to-end compositionCrossReferencePlan with a configured-but-missing .bib file
  const missingBibSettings = settingsFor("P", {
    projectMeta: {
      P: {
        researchFolderLinks: { "P/Work": "P/Recherche" },
        folderWorkspaces: {
          Work: { version: 1, citekeyBibliographyPath: "missing.bib", citekeyCslPath: "style.csl" },
        },
      },
    },
  });
  const unavailPlan = await compositionCrossReferencePlan(
    vault.app,
    missingBibSettings,
    { type: "project", projectRoot: "P" },
    [{ path: "P/Work/ch1.md", content: "Voir (@fig:x).\n\n![Cap](x.png){#fig:x}\n" }],
    "fr",
  );
  assert.equal(unavailPlan.diagnostics.length, 1);
  assert.equal(unavailPlan.diagnostics[0].status, "bibliography-unavailable", "missing configured .bib must fail closed, never be treated as empty");
});

test("composition unifiée : coexistence natif + Pandoc, réordonnancement de feuillets, légendes identiques et non-régression sans Pandoc", async () => {
  const ch1 = "# Un\n\nRéf native : [ici], Pandoc : (@fig:a).\n\n![Vue commune](a.png){#fig:a}\n";
  const ch2 = "# Deux\n\nRéf inter : (@fig:a) et (@fig:b).\n\n![Vue commune](b.png){#fig:b}\n";
  const vault = makeVault({ "P/ch1.md": ch1, "P/ch2.md": ch2 });
  const settings = settingsFor("P");

  // Create a native cross-reference pointing to the EXACT SAME figure {#fig:a}
  const figA = detectCrossReferenceTargets("P/ch1.md", ch1).find((t) => t.type === "figure");
  assert.ok(figA);
  const start = ch1.indexOf("[ici]");
  const linked = createCrossReferenceLink(emptyCrossReferenceStore(), figA, ch1, "P/ch1.md", ch1, start, start + 5, "number");
  await saveCrossReferenceStore(vault.app, settings, linked.store);

  // Order A: [ch1, ch2] => fig:a = 1, fig:b = 2
  const planA = await compositionCrossReferencePlan(
    vault.app, settings, { type: "project", projectRoot: "P" },
    [{ path: "P/ch1.md", content: ch1 }, { path: "P/ch2.md", content: ch2 }],
    "fr",
  );
  const outA1 = applySourceCrossReferenceReplacements(ch1, "P/ch1.md", planA.replacements);
  const outA2 = applySourceCrossReferenceReplacements(ch2, "P/ch2.md", planA.replacements);
  assert.match(outA1, /Réf native : 1, Pandoc : \(Figure 1\)\./, "native and Pandoc refs must share number 1 without double counting");
  assert.match(outA2, /Réf inter : \(Figure 1\) et \(Figure 2\)\./);
  assert.equal(planA.hasNumberedFigures, true);

  // Table of illustrations preserves TWO distinct entries for identical captions
  const toiCaptions = extractIllustrationCaptions(
    [{ path: "P/ch1.md", text: outA1, frontType: null }, { path: "P/ch2.md", text: outA2, frontType: null }],
    { preserveDuplicates: planA.hasNumberedFigures },
  );
  assert.deepEqual(toiCaptions, ["Figure 1 — Vue commune", "Figure 2 — Vue commune"]);
  const toiMd = generateTableOfIllustrations(
    [{ path: "P/ch1.md", text: outA1, frontType: null }, { path: "P/ch2.md", text: outA2, frontType: null }],
    "fr",
    { preserveDuplicates: planA.hasNumberedFigures },
  );
  assert.match(toiMd, /- Figure 1 — Vue commune\n- Figure 2 — Vue commune/);

  // Order B: swap [ch2, ch1] => fig:b = 1, fig:a = 2 everywhere!
  const planB = await compositionCrossReferencePlan(
    vault.app, settings, { type: "project", projectRoot: "P" },
    [{ path: "P/ch2.md", content: ch2 }, { path: "P/ch1.md", content: ch1 }],
    "fr",
  );
  const outB1 = applySourceCrossReferenceReplacements(ch1, "P/ch1.md", planB.replacements);
  const outB2 = applySourceCrossReferenceReplacements(ch2, "P/ch2.md", planB.replacements);
  assert.match(outB1, /Réf native : 2, Pandoc : \(Figure 2\)\./, "swapping sheets renumbers native and Pandoc together");
  assert.match(outB2, /Réf inter : \(Figure 2\) et \(Figure 1\)\./);
  assert.match(outB1, /!\[Figure 2 — Vue commune\]\(a\.png\)/);
  assert.match(outB2, /!\[Figure 1 — Vue commune\]\(b\.png\)/);

  // Non-Pandoc document: strict zero-change fast path
  const plain = "# Roman\n\n![Illustration ordinaire](x.png)\n";
  const plainVault = makeVault({ "R/c1.md": plain });
  assert.equal(hasPandocCrossReferenceSyntax(plain), false);
  const plainPlan = await compositionCrossReferencePlan(
    plainVault.app, settingsFor("R"), { type: "project", projectRoot: "R" },
    [{ path: "R/c1.md", content: plain }],
    "fr",
  );
  assert.deepEqual(plainPlan, { replacements: [], diagnostics: [], hasNumberedFigures: false });
});

test("Aperçu local vs export partiel : contexte projet, numérotation globale, légendes, renommage/déplacement, isolation, collisions CSL et cache", async () => {
  const ch1 = "## « Fission yeast » {#sec:article}\n\n![Première figure](a.png){#fig:first}\n";
  const ch2 = [
    "### Méthode locale",
    "\\label{sec:local}",
    "",
    "Étude en @sec:article, figure distante (@fig:first), locale (@fig:second) et @sec:local.",
    "",
    "![Légende citant @sec:article et [@Smith2020]](b.png){#fig:second}",
  ].join("\n");
  const vault = makeVault({
    "P/Chap1/1.md": ch1,
    "P/Chap2/2.md": ch2,
    "P/Recherche/refs.bib": "@article{Smith2020, author={Smith}, year={2020}, title={T}}\n@article{fig:collide, author={Col}, year={2020}, title={C}}",
    "P/Recherche/style.csl": "<style/>",
  });
  const root = vault.app.vault.getAbstractFileByPath("P");
  const file1 = vault.app.vault.getAbstractFileByPath("P/Chap1/1.md");
  const file2 = vault.app.vault.getAbstractFileByPath("P/Chap2/2.md");
  const chap2Folder = vault.app.vault.getAbstractFileByPath("P/Chap2");
  const settings = settingsFor("P", {
    previewMode: "scene",
    orders: { P: ["Chap1", "Chap2"] },
    projectMeta: {
      P: {
        researchFolderLinks: { "P/Chap2": "P/Recherche" },
        folderWorkspaces: {
          Chap2: { version: 1, citekeyBibliographyPath: "refs.bib", citekeyCslPath: "style.csl" },
        },
      },
    },
  });

  // 1. Local Preview of 2.md resolves inter-sheet @sec:article & @fig:first with global project numbering (Figure 2 for local fig:second)
  vault.app.workspace = { getActiveFile: () => file2, getLeavesOfType: () => [], getActiveViewOfType: () => null };
  let isolation = null;
  const view = new PreviewView(
    { app: vault.app },
    { settings, getProjectFolder: () => root, getWorkspaceFolder: () => isolation },
  );
  view.readFileForPreview = (file) => vault.app.vault.read(file);

  const localPreview = await view.collectSource(0);
  assert.match(localPreview.markdown, /Étude en section « Fission yeast »/, "inter-sheet @sec:article resolves in local Preview");
  assert.match(localPreview.markdown, /figure distante \(Figure 1\)/, "inter-sheet @fig:first resolves with project number 1");
  assert.match(localPreview.markdown, /locale \(Figure 2\)/, "local @fig:second keeps global project number 2");
  assert.match(localPreview.markdown, /section «\u00a0Méthode locale\u00a0»/);
  assert.match(localPreview.markdown, /!\[Figure 2 — Légende citant section « Fission yeast » et \[@Smith2020\]\]\(b\.png\)/, "caption ref and global figure number align");
  assert.doesNotMatch(localPreview.markdown, /@sec:article|@fig:first|\{#fig:|\\label\{sec:/);

  // 2. Partial export of 2.md alone (targetScope omitted) keeps local numbering (Figure 1) and flags external targets out-of-scope
  const partialPlan = await compositionCrossReferencePlan(
    vault.app, settings, { type: "selection", projectRoot: "P", paths: [file2.path] },
    [{ path: file2.path, content: ch2 }],
    "fr",
  );
  const partialOut = applySourceCrossReferenceReplacements(ch2, file2.path, partialPlan.replacements);
  assert.match(partialOut, /data-feuillets-xref-status="out-of-scope">@sec:article<\/span>/, "partial export flags external section out-of-scope");
  assert.match(partialOut, /data-feuillets-xref-status="out-of-scope">\(@fig:first\)<\/span>/, "partial export flags external figure out-of-scope");
  assert.match(partialOut, /locale \(Figure 1\)/, "partial export numbers its own figure locally as Figure 1");
  assert.match(partialOut, /!\[Figure 1 — Légende citant/);

  // 3. Target edit + Binder reorder + file rename immediately propagate into local Preview
  file1.content = "## « Updated yeast title » {#sec:article}\n\n![Première figure](a.png){#fig:first}\n";
  settings.orders.P = ["Chap2", "Chap1"];
  await vault.app.fileManager.renameFile(file1, "P/Chap1/1-renamed.md");
  const afterEditAndMove = await view.collectSource(0);
  assert.match(afterEditAndMove.markdown, /Étude en section « Updated yeast title »/);
  assert.match(afterEditAndMove.markdown, /figure distante \(Figure 2\), locale \(Figure 1\)/, "reordering swaps global numbers cleanly");

  // 4. Folder isolation boundary (getWorkspaceFolder = Chap2) isolates 2.md from Chap1
  isolation = chap2Folder;
  const isolatedPreview = await view.collectSource(0);
  assert.match(isolatedPreview.markdown, /data-feuillets-xref-status="out-of-scope">@sec:article<\/span>/, "folder isolation keeps targets outside boundary out-of-scope");
  assert.match(isolatedPreview.markdown, /data-feuillets-xref-status="out-of-scope">\(@fig:first\)<\/span>/);
  isolation = null;

  // 5. Persistent detection session avoids re-parsing unchanged sibling files on keystroke refresh
  let parseCount = 0;
  const countingSession = createCrossReferenceDetectionSession((p, c, opts) => {
    parseCount++;
    return detectCrossReferenceTargets(p, c, opts);
  });
  await compositionCrossReferencePlan(
    vault.app, settings, { type: "selection", projectRoot: "P", paths: [file2.path] },
    [{ path: file2.path, content: ch2 }],
    "fr",
    (f) => vault.app.vault.read(f),
    { targetScope: { type: "project", projectRoot: "P" }, detect: countingSession },
  );
  assert.equal(parseCount, 2, "initial pass parses both project files once");
  await compositionCrossReferencePlan(
    vault.app, settings, { type: "selection", projectRoot: "P", paths: [file2.path] },
    [{ path: file2.path, content: `${ch2}\nFrappe live.` }],
    "fr",
    (f) => vault.app.vault.read(f),
    { targetScope: { type: "project", projectRoot: "P" }, detect: countingSession },
  );
  assert.equal(parseCount, 3, "keystroke in 2.md re-parses ONLY 2.md (sibling file hits session cache)");

  // 6. Fast-path: project without native or Pandoc cross-references reads ZERO sibling files
  const plainVault = makeVault({ "Plain/a.md": "# A\n\nTexte.", "Plain/b.md": "# B\n\nTexte." });
  let siblingReads = 0;
  const plainPlan = await compositionCrossReferencePlan(
    plainVault.app, settingsFor("Plain"),
    { type: "selection", projectRoot: "Plain", paths: ["Plain/a.md"] },
    [{ path: "Plain/a.md", content: "# A\n\nTexte." }],
    "fr",
    async (f) => { siblingReads++; return plainVault.app.vault.read(f); },
    { targetScope: { type: "project", projectRoot: "Plain" } },
  );
  assert.equal(siblingReads, 0, "non-xref project never reads sibling files");
  assert.deepEqual(plainPlan, { replacements: [], diagnostics: [], hasNumberedFigures: false });
});

test("Pandoc NBSP in injected section titles, captions, summary, and TOC (thesis regression)", async () => {
  const thesisHeading = "## «\\ Fission yeast kinesin-8 controls chromosome congression independently of oscillations\\ » {#sec:article}";
  const expectedCleanTitle = "«\u00a0Fission yeast kinesin-8 controls chromosome congression independently of oscillations\u00a0»";
  const ch1 = `${thesisHeading}\n\nTexte de l'article.\n`;
  const ch2 = [
    "Cette stratégie d'analyse a été appliquée dans l'étude présentée en @sec:article.",
    "",
    "![Illustration de l'étude présentée en @sec:article à 20\\ °C.](fig.png){#fig:demo}",
  ].join("\n");

  const vault = makeVault({
    "P/Chap1/1.md": ch1,
    "P/Chap2/2.md": ch2,
  });
  const settings = settingsFor("P", { previewMode: "scene", orders: { P: ["Chap1", "Chap2"] } });
  const root = vault.app.vault.getAbstractFileByPath("P");
  const file1 = vault.app.vault.getAbstractFileByPath("P/Chap1/1.md");
  const file2 = vault.app.vault.getAbstractFileByPath("P/Chap2/2.md");

  // 1. Local Preview (mode: "scene", which does NOT go through compile()/applyCompileTransforms())
  vault.app.workspace = { getActiveFile: () => file2, getLeavesOfType: () => [], getActiveViewOfType: () => null };
  const view = new PreviewView(
    { containerEl: { children: [null, {}] }, app: vault.app },
    {
      app: vault.app,
      settings,
      getProjectFolder: () => root,
      getWorkspaceFolder: () => null,
      compileScopeForFile: (f) => ({ type: "file", projectRoot: "P", path: f.path }),
      getActiveSheetFile: () => file2,
    },
  );
  view.activeScope = null;
  view.readFileForPreview = (file) => vault.app.vault.read(file);

  const localScene = await view.collectSource(0);
  assert.ok(
    localScene.markdown.includes(`présentée en section ${expectedCleanTitle}.`),
    "prose reference converts Pandoc NBSP to U+00A0 in local preview",
  );
  assert.ok(
    localScene.markdown.includes(`![Figure 1 — Illustration de l'étude présentée en section ${expectedCleanTitle} à 20\\ °C.](fig.png)`),
    "caption reference injects clean title without Pandoc backslash leaks",
  );
  assert.ok(
    !localScene.markdown.includes("«\\ ") && !localScene.markdown.includes("\\ »"),
    "no raw Pandoc NBSP backslash escapes leak in injected thesis title",
  );

  // 2. Native cross-reference "title" display mode
  const context = createCrossReferenceContext(
    { type: "project", projectRoot: "P" },
    detectCrossReferenceTargets(file1.path, ch1),
  );
  const sectionTarget = context.targets.find((t) => t.detectedTarget.externalId === "sec:article");
  assert.ok(sectionTarget);
  assert.equal(formatCrossReference(sectionTarget, "title", "fr"), expectedCleanTitle);

  // 3. Summary, TOC, extractManuscriptHeadings, and Table of Illustrations
  const cleanHeadingOnly = thesisHeading.replace(" {#sec:article}", "");
  const segments = [
    { path: file1.path, text: cleanHeadingOnly, frontType: null },
    { path: file2.path, text: localScene.markdown, frontType: null },
  ];
  const summary = generateSummary(segments, "fr");
  const toc = generateTableOfContents(segments, "fr");
  const headings = extractManuscriptHeadings(segments);
  const illustrations = generateTableOfIllustrations(segments, "fr", { preserveDuplicates: true });

  assert.ok(summary.includes(`- ${expectedCleanTitle}`), "summary normalizes Pandoc NBSP and preserves U+00A0");
  assert.ok(toc.includes(`  - ${expectedCleanTitle}`), "TOC normalizes Pandoc NBSP and preserves U+00A0");
  assert.deepEqual(headings, [{ level: 2, title: expectedCleanTitle }]);
  assert.ok(
    illustrations?.includes(`- Figure 1 — Illustration de l'étude présentée en section ${expectedCleanTitle} à 20\u00a0°C.`),
    "table of illustrations normalizes Pandoc NBSP in extracted captions",
  );
  assert.ok(!summary.includes("\\ ") && !toc.includes("\\ ") && !illustrations?.includes("\\ "));
});

test("Pandoc NBSP normalization preserves escapes, inline Markdown, code, math, paths, and LaTeX", () => {
  const md = [
    "## L'étude «\\ _S. pombe_ et **kinésine-8**\\ » avec `kt_simul` {#sec:styled}",
    "## Cas \\*étoile\\* et \\_sous\\_ puis \\\\ barre et \\\\ espace {#sec:escapes}",
    "## Protégés `a\\ b`, $x\\ y$, \\(u\\ v\\), /tmp/my\\ dir, C:\\Mon\\ dossier\\note.md et \\alpha + \\label{sec:a\\ b} {#sec:tech}",
    "## 2.1\\ Analyse numérique {#sec:num}",
    "## Chapitre\\ 3 : Bilan {#sec:chap}",
    "",
    "Voir @sec:styled, @sec:escapes, @sec:tech, @sec:num et @sec:chap.",
  ].join("\n");

  const targets = detectCrossReferenceTargets("P/doc.md", md);
  const ctx = createCrossReferenceContext({ type: "project", projectRoot: "P" }, targets);
  const result = resolvePandocCrossReferences(
    ctx,
    [{ path: "P/doc.md", content: md, bibliography: { status: "none" } }],
    "fr",
  );
  const out = applySourceCrossReferenceReplacements(md, "P/doc.md", result.replacements);

  // Apostrophes, guillemets, Pandoc NBSP, inline Markdown
  assert.ok(
    out.includes("section «\u00a0L'étude «\u00a0_S. pombe_ et **kinésine-8**\u00a0» avec `kt_simul`\u00a0»"),
    "preserves apostrophes, guillemets, and inline Markdown while converting Pandoc NBSP",
  );
  // Legitimate escapes and escaped backslashes
  assert.ok(
    out.includes("section «\u00a0Cas \\*étoile\\* et \\_sous\\_ puis \\\\ barre et \\\\ espace\u00a0»"),
    "never strips legitimate escapes or escaped backslashes",
  );
  // Protected technical spans (code, math, paths, LaTeX commands)
  assert.ok(
    out.includes("section «\u00a0Protégés `a\\ b`, $x\\ y$, \\(u\\ v\\), /tmp/my\\ dir, C:\\Mon\\ dossier\\note.md et \\alpha + \\label{sec:a\\ b}\u00a0»"),
    "preserves backslashes inside code, math, paths, and LaTeX commands",
  );
  // Numbered headings with Pandoc NBSP between number and title
  assert.ok(out.includes("Section 2.1"), "recognizes bare numbered heading with Pandoc NBSP");
  assert.ok(out.includes("Chapitre 3"), "recognizes typed numbered heading with Pandoc NBSP");

  // Direct unit check on normalizePandocNonBreakingSpaces
  assert.equal(
    normalizePandocNonBreakingSpaces("«\\ A\\ » `x\\ y` $a\\ b$ /usr/my\\ dir \\*ok\\* \\\\ fin \\alpha"),
    "«\u00a0A\u00a0» `x\\ y` $a\\ b$ /usr/my\\ dir \\*ok\\* \\\\ fin \\alpha",
  );
});


test("Le plan Crossref garde les plages protégées et ne compose pas des edits qui se chevauchent", () => {
  const path = "P/a.md";
  const content = [
    '![Vue](a.png){#fig:x data-note="@fig:x"}',
    "",
    "$@fig:x$ ; $$@fig:x$$ ; \\label{tag:@fig:x} ; [`@fig:x`] ; \\@fig:x ; \\[@fig:x]",
    "",
    "[lien][@fig:x] et [@fig:x].",
    "",
    "[@fig:x]: /a",
    "",
    "Voir [@fig:x; @known].",
  ].join("\n");
  const ctx = createCrossReferenceContext({ type: "project", projectRoot: "P" }, detectCrossReferenceTargets(path, content));
  assert.deepEqual(scanPandocCrossReferenceOccurrences(content).map((occ) => occ.raw), ["[@fig:x; @known]"]);
  const plan = resolvePandocCrossReferences(ctx, [{ path, content, bibliography: { status: "available", keys: new Set(["known"]) } }], "fr");
  const result = applySourceCrossReferenceReplacements(content, path, plan.replacements);
  assert.ok(result.startsWith(content.replace("![Vue]", "![Figure 1 — Vue]").replace("#fig:x ", "").split("Voir")[0]));
  assert.match(result, /<\/span>; \[@known\]\./);
  assert.equal(applySourceCrossReferenceReplacements(content, path, [
    { sourceFile: path, from: 6, to: 11, text: "" },
    { sourceFile: path, from: 10, to: 13, text: "Figure" },
  ]), content);
});

test("Bibliographies composites, ordre CSL et export partiel", async () => {
  const a = "P/A/a.md", b = "P/B/b.md";
  const settings = settingsFor("P", {
    projectMeta: { P: {
      researchFolderLinks: { "P/A": "P/R", "P/B": "P/R" },
      folderWorkspaces: {
        A: { version: 1, citekeyBibliographyPath: "a.bib", citekeyCslPath: "style.csl" },
        B: { version: 1, citekeyBibliographyPath: "b.bib", citekeyCslPath: "style.csl" },
      },
    } },
  });
  const aText = "![Vue](a.png){#fig:x}\n\nVoir @fig:x et [@first; @fig:x; @last, p. 3].";
  const bText = "[@second]";
  const sources = [{ path: a, content: aText }, { path: b, content: bText }];
  const entries = {
    [a]: aText,
    [b]: bText,
    "P/R/a.bib": "@article{first,title={First}}\n@article{last,title={Last}}",
    "P/R/b.bib": "@article{second,title={Second}}\n@article{fig:x,title={Collision}}",
    "P/R/style.csl": "<style/>",
  };
  const full = { type: "project", projectRoot: "P" };
  const { app } = makeVault(entries);
  const plan = await compositionCrossReferencePlan(app, settings, full, sources, "fr");
  assert.deepEqual(plan.diagnostics.map(({ status }) => status), ["collision", "mixed-cluster"]);
  const resolved = applySourceCrossReferenceReplacements(aText, a, plan.replacements);
  assert.match(resolved, /data-feuillets-xref-status="collision"/);
  assert.match(resolved, /\[@first; @fig:x; @last, p\. 3\]/);
  assert.deepEqual(parsePandocCitationDocument(resolved.replace(/<span[^>]*>[^<]*<\/span>/g, "")).clusters
    .flatMap(({ items }) => items.map(({ id }) => id)), ["first", "fig:x", "last"]);

  const partial = await compositionCrossReferencePlan(app, settings, { type: "file", projectRoot: "P", path: a }, sources.slice(0, 1), "fr");
  const output = applySourceCrossReferenceReplacements(aText, a, partial.replacements);
  assert.match(output, /Voir Figure 1 et \[@first\]; .*\[@fig:x\]<\/span>; \[@last, p\. 3\]/);
  assert.deepEqual(partial.diagnostics.map(({ status }) => status), ["mixed-cluster"]);

  const { ["P/R/b.bib"]: _removed, ...unavailable } = entries;
  const missing = await compositionCrossReferencePlan(makeVault(unavailable).app, settings, full, sources, "fr");
  assert.deepEqual(missing.diagnostics.map(({ status }) => status), ["bibliography-unavailable", "bibliography-unavailable"]);
  assert.match(applySourceCrossReferenceReplacements(aText, a, missing.replacements), /\[@last, p\. 3\]/);
});

test("Aperçu d’une figure sans identifiant et légende numérotée manuellement", async () => {
  const a = "P/a.md", b = "P/b.md";
  const aText = "![Locale](a.png)";
  const bText = "![Figure 9 — Vue](b.png){#fig:x}\n\nVoir @fig:x.";
  const { app } = makeVault({ [a]: aText, [b]: bText });
  const settings = settingsFor("P", { orders: { P: ["a.md", "b.md"] } });
  const project = { type: "project", projectRoot: "P" };
  const sources = [{ path: a, content: aText }, { path: b, content: bText }];
  const local = await compositionCrossReferencePlan(app, settings, { type: "file", projectRoot: "P", path: a }, sources.slice(0, 1), "fr", undefined, { targetScope: project });
  const full = await compositionCrossReferencePlan(app, settings, project, sources, "fr");
  const localOut = applySourceCrossReferenceReplacements(aText, a, local.replacements);
  assert.equal(localOut, "![Figure 1 — Locale](a.png)");
  assert.equal(applySourceCrossReferenceReplacements(aText, a, full.replacements), localOut);
  const bOut = applySourceCrossReferenceReplacements(bText, b, full.replacements);
  assert.equal(bOut, "![Figure 2 — Vue](b.png)\n\nVoir Figure 2.");
  assert.deepEqual(extractIllustrationCaptions([{ text: localOut }, { text: bOut }]), ["Figure 1 — Locale", "Figure 2 — Vue"]);
  assert.deepEqual((await compositionCrossReferencePlan(app, settings, { type: "file", projectRoot: "P", path: a }, sources.slice(0, 1), "fr")).replacements, []);
});

test("Table et référence native distinguent l’espace Pandoc de l’antislash échappé", () => {
  const path = "P/a.md";
  for (const [image, caption] of [
    [String.raw`![Un \\ espace](a.png)`, String.raw`Un \ espace`],
    [String.raw`![Un \ espace](a.png)`, "Un \u00a0espace"],
  ]) {
    assert.deepEqual(extractIllustrationCaptions([{ text: image }]), [caption]);
    const [target] = detectCrossReferenceTargets(path, image);
    assert.equal(formatCrossReference({ status: "resolved", detectedTarget: target, number: 1 }, "title", "fr"), caption);
  }
  const text = String.raw`![Un \\ espace, $@fig:x$, \label{tag:@fig:x} et [@known]](a.png)`;
  const table = generateTableOfIllustrations([{ text }], "fr");
  assert.ok(table.includes(String.raw`Un \ espace, $@fig:x$, \label{tag:@fig:x}`));
  assert.doesNotMatch(table, /@known/);
  const distinct = generateTableOfIllustrations([{
    text: "![Vue [@first]](a.png)\n\n![Vue [@second]](b.png)",
  }], "fr");
  assert.deepEqual(distinct.split("\n").filter((line) => line.startsWith("- ")), ["- Vue", "- Vue"]);
});

test("La typographie préserve le balisage Crossref transmis par le texte alternatif", () => {
  const path = "P/a.md";
  const content = "![Vue [@fig:x; @known]](a.png){#fig:x}";
  const context = createCrossReferenceContext({ type: "project", projectRoot: "P" }, detectCrossReferenceTargets(path, content));
  const { replacements } = resolvePandocCrossReferences(context, [{ path, content, bibliography: {
    status: "available", keys: new Set(["known"]),
  } }], "fr");
  const composed = applySourceCrossReferenceReplacements(content, path, replacements);
  const compiled = applyCompileTransforms(composed, "a", true);
  assert.match(compiled, /&lt;span class="feuillets-xref-raw" data-feuillets-xref-status="mixed-cluster"&gt;\[@fig:x\]&lt;\/span&gt;; \[@known\]/);
});

test("Crossref garde les groupes suivis d’une parenthèse de prose", () => {
  const pure = "Voir [@fig:x] (note explicative).";
  const mixed = "Voir [@fig:x; @Smith2020] (note explicative).";
  assert.deepEqual(scanPandocCrossReferenceOccurrences(pure).map(({ form, raw }) => [form, raw]), [
    ["brackets", "[@fig:x]"],
  ]);
  assert.deepEqual(scanPandocCrossReferenceOccurrences(mixed).map(({ form, raw }) => [form, raw]), [
    ["mixed-brackets", "[@fig:x; @Smith2020]"],
  ]);
  assert.deepEqual(scanPandocCrossReferenceOccurrences("[@fig:x](url \"@fig:hidden\")").map(({ form, raw }) => [form, raw]), [
    ["bare", "@fig:x"],
  ]);
});

test("Crossref traverse les échappements et le code des groupes sans les relire", () => {
  const path = "P/a.md";
  const groups = [
    String.raw`[@fig:x; @Smith2020, p. 12 \& 14]`,
    "[@fig:x; @Smith2020, voir `code`]",
    "[@fig:x; `@fig:x`]",
  ];
  const content = ["![Vue](a.png){#fig:x}", ...groups].join("\n\n");
  const occurrences = scanPandocCrossReferenceOccurrences(content);
  assert.deepEqual(occurrences.map(({ form, raw, items }) => [form, raw, items.map(({ id }) => id)]),
    groups.map((group) => ["mixed-brackets", group, ["fig:x"]]));
  const context = createCrossReferenceContext({ type: "project", projectRoot: "P" }, detectCrossReferenceTargets(path, content));
  const result = resolvePandocCrossReferences(context, [{ path, content, bibliography: {
    status: "available", keys: new Set(["Smith2020"]),
  } }], "fr");
  const compiled = applySourceCrossReferenceReplacements(content, path, result.replacements);
  assert.ok(compiled.includes(String.raw`[@Smith2020, p. 12 \& 14]`));
  assert.ok(compiled.includes("[@Smith2020, voir `code`]"));
  assert.ok(compiled.includes("[@fig:x; `@fig:x`]</span>"));
  assert.equal(result.diagnostics.length, 3);
});

test("Les balises citées dans du code ne masquent ni la prose ni les sources CSL", () => {
  const source = "Le tag `<code>` puis @fig:x puis `</code>`.";
  assert.deepEqual(scanPandocCrossReferenceOccurrences(source).map(({ raw }) => raw), ["@fig:x"]);
  const csl = source.replace("@fig:x", "@Smith2020");
  assert.deepEqual(parsePandocCitationDocument(csl, maskPandocCrossReferenceContexts(csl))
    .clusters.flatMap(({ items }) => items.map(({ id }) => id)), ["Smith2020"]);
  assert.deepEqual(scanPandocCrossReferenceOccurrences("<code>@fig:hidden</code> puis @fig:x.").map(({ raw }) => raw), ["@fig:x"]);
  assert.deepEqual(scanPandocCrossReferenceOccurrences('# Vue {data-note="@fig:x"}\n\n@fig:y').map(({ raw }) => raw), ["@fig:y"]);
});

test("C2 shares C1 classification and projects mixed citations onto original note and caption offsets", () => {
  const path = "P/ch.md";
  const content = [
    "# Modèle",
    String.raw`\label{sec:model}`,
    "",
    "Voir [@fig:one; @sec:model] et @fig:collision. Source [@fig:book].",
    "",
    "![*Analyse* (@sec:model), [@fig:one; voir -@Smith, p. 31; @fig:collision]](img.png){#fig:one .wide}",
    "",
    "![](img2.png){#fig:collision}",
    "",
    "![Figure 8 — comparaison](img3.png)",
    "",
    "Le texte renvoie à la note[^a].",
    "",
    "[^a]: [@sec:model; @Smith, p. 9]",
  ].join("\n");
  const scope = { type: "project", projectRoot: "P" };
  const context = createCrossReferenceContext(scope, detectCrossReferenceTargets(path, content));
  const sources = [{ path, content, bibliography: { status: "available", keys: new Set(["fig:book", "fig:collision", "Smith"]) } }];
  const composition = resolvePandocCrossReferences(context, sources, "fr");
  const interactive = resolvePandocCrossReferences(context, sources, "fr", [], [], "interactive");
  assert.deepEqual(interactive.replacements, []);
  assert.deepEqual(interactive.diagnostics, composition.diagnostics);
  const { edits, claims } = interactive.interactive;
  const text = ({ from, to }) => content.slice(from, to);
  const label = edits.find((edit) => edit.kind === "anchor" && text(edit).includes("label"));
  assert.equal(text(label), String.raw`\label{sec:model}`);
  const figure = edits.find((edit) => edit.kind === "anchor" && text(edit).includes(".wide"));
  assert.equal(figure.text, "{.wide}");
  assert.deepEqual(edits.filter((e) => e.kind === "caption-prefix").map((e) => [text(e), e.text]),
    [["", "Figure 1 — "], ["", "Figure 2"], ["8", "3"]]);
  assert.deepEqual(edits.filter((e) => e.kind === "reference").map((e) => e.targets.map((t) => t.number)), [[1, 1], [1]]);
  assert.ok(edits.every((e) => !e.text.includes(PANDOC_XREF_RAW_CLASS)));

  const { document } = buildNoteAwarePandocCitationDocument(content, claims);
  assert.deepEqual(document.clusters.map((c) => c.items.map((i) => i.id)),
    [["fig:book"], ["Smith", "fig:collision"], ["Smith"]]);
  assert.equal(document.clusters[1].items[0].mode, "suppress-author");
  assert.equal(document.clusters[1].items[0].locator, "31");
  assert.equal(document.clusters[2].items[0].locator, "9");
  assert.equal(document.clusters[2].noteIndex, 1);
  assert.equal(text(document.occurrences[1]), "voir -@Smith, p. 31; @fig:collision");
  const unavailable = resolvePandocCrossReferences(context, [{ path, content, bibliography: { status: "unavailable" } }],
    "fr", [], [], "interactive");
  assert.ok(unavailable.diagnostics.every((entry) => entry.status === "bibliography-unavailable"));
  assert.deepEqual(buildNoteAwarePandocCitationDocument(content, unavailable.interactive.claims).document.clusters
    .map((c) => c.items.map((i) => i.id)), [["fig:book"], ["Smith"], ["Smith"]]);
});
