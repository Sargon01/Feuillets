import assert from "node:assert/strict";
import test from "node:test";
import { MarkdownView, Menu, TFile, TFolder } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { bibliographyEntries } from "../src/services/bibliography-generator.js";
import {
  resolveAttachmentCandidate,
  resolveCitationCandidates,
} from "../src/services/citation-candidates.js";
import {
  createVaultSourceSheet,
  findVaultAttachmentSourceSheets,
  linkVaultAttachmentToSheet,
  vaultAttachmentSheetContent,
  vaultSourceFoldersForContext,
} from "../src/services/external-research-sheets.js";
import {
  addInternalPdfLinkMenuItem,
  disambiguateSheetLabels,
  extractInternalPdfLinkAtOffset,
  openVaultPdfActiveReading,
} from "../src/views/external-pdf-viewer.js";

function makeTree() {
  const byPath = new Map();
  const folder = (path) => {
    if (byPath.has(path)) return byPath.get(path);
    const f = new TFolder(path);
    f.children = [];
    byPath.set(path, f);
    const slash = path.lastIndexOf("/");
    if (slash > 0) {
      const parent = folder(path.slice(0, slash));
      f.parent = parent;
      if (!parent.children.includes(f)) parent.children.push(f);
    }
    return f;
  };
  const file = (path, content = "", frontmatter = {}) => {
    const f = new TFile(path);
    f.content = content;
    f.frontmatter = frontmatter;
    byPath.set(path, f);
    const slash = path.lastIndexOf("/");
    if (slash > 0) {
      const parent = folder(path.slice(0, slash));
      f.parent = parent;
      parent.children.push(f);
    }
    return f;
  };
  const app = {
    vault: {
      configDir: ".obsidian",
      getAbstractFileByPath: (p) => byPath.get(p) ?? null,
      createFolder: async (p) => folder(p),
      create: async (p, content) => file(p, content),
      process: async (f, fn) => { f.content = fn(f.content); return f.content; },
    },
    metadataCache: {
      getFileCache: (f) => ({ frontmatter: f.frontmatter ?? {} }),
      getFirstLinkpathDest: (linkpath, sourcePath) => {
        if (byPath.has(linkpath)) return byPath.get(linkpath);
        const dir = sourcePath.includes("/") ? sourcePath.slice(0, sourcePath.lastIndexOf("/")) : "";
        if (dir && byPath.has(`${dir}/${linkpath}`)) return byPath.get(`${dir}/${linkpath}`);
        return null;
      },
    },
  };
  return { app, byPath, folder, file };
}

test("homonymous vault PDFs in distinct linked folders never collide and snapshots/backups are excluded", () => {
  const { folder, file } = makeTree();
  const sources = folder("Projet/_Feuillets/Recherche/Sources");
  const snapshots = folder("Projet/_Feuillets/Recherche/Sources/Snapshots");
  const backups = folder("Projet/_Feuillets/Recherche/Sources/Sauvegardes");
  const trash = folder("Projet/_Feuillets/Recherche/Sources/.trash");
  const pdfA = file("BiblioA/Eco.pdf");
  const pdfB = file("BiblioB/Eco.pdf");

  const sheetA = file("Projet/_Feuillets/Recherche/Sources/Eco A.md", "", {
    title: "Eco",
    attachments: ["[[BiblioA/Eco.pdf]]"],
  });
  const sheetB = file("Projet/_Feuillets/Recherche/Sources/Eco B.md", "", {
    title: "Eco",
    attachments: ["[[BiblioB/Eco.pdf]]"],
  });
  // Technical copies claiming pdfA must be strictly ignored.
  file("Projet/_Feuillets/Recherche/Sources/Snapshots/Eco A.md", "", {
    attachments: ["[[BiblioA/Eco.pdf]]"],
  });
  file("Projet/_Feuillets/Recherche/Sources/Sauvegardes/Eco A.md", "", {
    attachments: ["[[BiblioA/Eco.pdf]]"],
  });
  file("Projet/_Feuillets/Recherche/Sources/.trash/Eco A.md", "", {
    attachments: ["[[BiblioA/Eco.pdf]]"],
  });
  assert.ok(snapshots && backups && trash);

  const fmOf = (f) => f.frontmatter ?? {};
  const matchesA = findVaultAttachmentSourceSheets(pdfA, [sources], fmOf);
  const matchesB = findVaultAttachmentSourceSheets(pdfB, [sources], fmOf);
  assert.deepEqual(matchesA.map((f) => f.path), [sheetA.path]);
  assert.deepEqual(matchesB.map((f) => f.path), [sheetB.path]);

  // Citation candidate resolution also recognizes sheet in Sources linked to PDF in distinct linked folder,
  // and ignores snapshots/backups.
  const candidates = resolveCitationCandidates([sources, pdfA.parent], fmOf);
  const resA = resolveAttachmentCandidate(candidates, pdfA);
  assert.equal(resA.kind, "linked");
  assert.equal(resA.sourceFile.path, sheetA.path);

  // Disambiguates multiple homonymous Source sheets by basename / parent folder.
  const labels = disambiguateSheetLabels([sheetA, sheetB], (f) => f.frontmatter.title);
  assert.notEqual(labels.get(sheetA), labels.get(sheetB));
});

test("shared vault library across two projects and isolated workspaces keep Sources properly scoped", () => {
  const { app, folder, file } = makeTree();
  const projectA = folder("ProjetA");
  const projectB = folder("ProjetB");
  const space1 = folder("ProjetA/Espace1");
  folder("ProjetA/Espace2");
  const sourcesA = folder("ProjetA/_Feuillets/Recherche/Sources");
  const sourcesA1 = folder("ProjetA/Espace1/_Recherche/Sources");
  const sourcesA2 = folder("ProjetA/Espace2/_Recherche/Sources");
  const sourcesB = folder("ProjetB/_Feuillets/Recherche/Sources");
  const sharedLib = folder("Bibliothèque");
  const sharedPdf = file("Bibliothèque/Methodologie.pdf");

  const sheetA = file("ProjetA/_Feuillets/Recherche/Sources/Metho A.md", "", {
    attachments: ["[[Bibliothèque/Methodologie.pdf]]"],
  });
  const sheetA1 = file("ProjetA/Espace1/_Recherche/Sources/Metho E1.md", "", {
    attachments: ["[[Bibliothèque/Methodologie.pdf]]"],
  });
  file("ProjetA/Espace2/_Recherche/Sources/Metho E2.md", "", {
    attachments: ["[[Bibliothèque/Methodologie.pdf]]"],
  });
  const sheetB = file("ProjetB/_Feuillets/Recherche/Sources/Metho B.md", "", {
    attachments: ["[[Bibliothèque/Methodologie.pdf]]"],
  });
  assert.ok(sourcesA && sourcesA1 && sourcesA2 && sourcesB);

  const settings = {
    projectFolder: "ProjetA",
    projects: ["ProjetA", "ProjetB"],
    orders: {},
    folderPositions: {},
    projectMeta: {
      ProjetA: {
        researchFolderLinks: {
          ProjetA: "Bibliothèque",
          "ProjetA/Espace1": "ProjetA/Espace1/_Recherche",
          "ProjetA/Espace2": "ProjetA/Espace2/_Recherche",
        },
      },
      ProjetB: {
        researchFolderLinks: { ProjetB: "Bibliothèque" },
      },
    },
  };

  // In ProjetA isolated to Espace1: sees ProjetA Sources + Espace1 Sources, NEVER Espace2 or ProjetB.
  const foldersA1 = vaultSourceFoldersForContext(app, settings, projectA, [{ folder: sharedLib }], space1);
  const foundA1 = findVaultAttachmentSourceSheets(sharedPdf, foldersA1, (f) => f.frontmatter);
  assert.deepEqual(foundA1.map((f) => f.path).sort(), [sheetA1.path, sheetA.path].sort());

  // In ProjetB: sees only ProjetB's Source sheet.
  const foldersB = vaultSourceFoldersForContext(app, settings, projectB, [{ folder: sharedLib }], null);
  const foundB = findVaultAttachmentSourceSheets(sharedPdf, foldersB, (f) => f.frontmatter);
  assert.deepEqual(foundB.map((f) => f.path), [sheetB.path]);
});

test("createVaultSourceSheet writes into contextual Sources (never inside linked folder) with attachments, never external_documents", async () => {
  const { app, folder, file } = makeTree();
  const project = folder("Projet");
  folder("Projet/_Feuillets/Recherche");
  const linked = folder("Bibliothèque");
  const pdf = file("Bibliothèque/Eco.pdf");
  const settings = {
    projectFolder: "Projet",
    projectMeta: { Projet: { researchFolderLinks: { Projet: "Bibliothèque" } } },
  };

  const created = await createVaultSourceSheet(
    app, settings, project, project.path, pdf, "Projet/_Feuillets/Recherche", true,
  );
  assert.equal(created.path, "Projet/_Feuillets/Recherche/Sources/Eco.md");
  assert.equal(linked.children.filter((c) => c.extension === "md").length, 0, "Linked folder must stay untouched");
  assert.match(created.content, /attachments:\n  - "\[\[Bibliothèque\/Eco\.pdf\]\]"/);
  assert.equal(created.content.includes("external_documents"), false, "Must never use external_documents for TFile");
  assert.match(created.content, /\[\[Bibliothèque\/Eco\.pdf\|Eco\.pdf\]\]/);

  // Linking a second attachment to an existing Source sheet preserves custom title & existing attachments.
  const pdf2 = file("Bibliothèque/Annexe.docx");
  const existing = file("Projet/_Feuillets/Recherche/Sources/Ma Fiche.md", [
    "---",
    'title: "Titre personnalisé"',
    "attachments:",
    '  - "[[Bibliothèque/Eco.pdf]]"',
    "---",
    "",
    "Mes notes.",
  ].join("\n"));
  await linkVaultAttachmentToSheet(app, existing, pdf2);
  assert.match(existing.content, /title: "Titre personnalisé"/);
  assert.match(existing.content, /\[\[Bibliothèque\/Eco\.pdf\]\]/);
  assert.match(existing.content, /\[\[Bibliothèque\/Annexe\.docx\]\]/);
  assert.match(existing.content, /\[\[Bibliothèque\/Annexe\.docx\|Annexe\.docx\]\]/);

  // Idempotent body link insertion.
  const once = vaultAttachmentSheetContent(existing.content, "", "Ma Fiche", pdf2);
  assert.equal(once.match(/Annexe\.docx\|Annexe\.docx/g)?.length, 1);
});

test("openVaultPdfActiveReading uses native Obsidian PDF viewer on left, Source sheet on right, and reuses existing panes", async () => {
  const { file } = makeTree();
  const pdf = file("Bibliothèque/Eco.pdf");
  const sheet = file("Projet/_Feuillets/Recherche/Sources/Eco.md");

  const makeLeaf = () => {
    const leaf = {
      view: null,
      opened: [],
      detached: false,
      detach() { this.detached = true; },
      async openFile(f, state) {
        leaf.opened.push({ file: f, state });
        if (f.extension === "pdf") {
          leaf.view = { file: f, getViewType: () => "pdf" };
        } else {
          const mv = new MarkdownView(leaf);
          mv.file = f;
          mv.editor = { focused: false, focus() { this.focused = true; } };
          leaf.view = mv;
        }
      },
    };
    return leaf;
  };

  const leaves = [];
  const splits = [];
  let activeLeaf = null;
  const app = {
    workspace: {
      getLeavesOfType(type) {
        if (type === "pdf") return leaves.filter((l) => l.view?.getViewType?.() === "pdf");
        if (type === "markdown") return leaves.filter((l) => l.view instanceof MarkdownView);
        return [];
      },
      getLeaf() {
        const l = makeLeaf();
        leaves.push(l);
        return l;
      },
      createLeafBySplit(base, direction, before) {
        splits.push({ base, direction, before });
        const l = makeLeaf();
        leaves.push(l);
        return l;
      },
      setActiveLeaf(l) { activeLeaf = l; },
    },
  };

  // Case 1: Neither open -> native PDF on left, Source sheet on right, focus in Source sheet.
  const res1 = await openVaultPdfActiveReading(app, { pdfFile: pdf, sheet, subpath: "#page=12" });
  assert.equal(splits.length, 1);
  assert.equal(splits[0].before, false);
  assert.equal(res1.pdfLeaf.opened[0].file.path, pdf.path);
  assert.deepEqual(res1.pdfLeaf.opened[0].state, { active: false, eState: { subpath: "#page=12" } });
  assert.equal(res1.sheetLeaf.opened[0].file.path, sheet.path);
  assert.equal(activeLeaf, res1.sheetLeaf);
  assert.equal(res1.sheetLeaf.view.editor.focused, true);

  // Case 2: Both already open -> reuses both without extra splits or reopening PDF when no subpath.
  const res2 = await openVaultPdfActiveReading(app, { pdfFile: pdf, sheet });
  assert.equal(splits.length, 1);
  assert.equal(res2.pdfLeaf, res1.pdfLeaf);
  assert.equal(res2.sheetLeaf, res1.sheetLeaf);
  assert.equal(res1.pdfLeaf.opened.length, 1);
});

test("bidirectional internal PDF link parser & non-redundant context menu item work across wikilinks and Markdown links", async () => {
  const { app, file } = makeTree();
  const pdf = file("Bibliothèque/L'été (2025).pdf");
  const docx = file("Bibliothèque/Notes.docx");
  const sheet = file("Projet/_Feuillets/Recherche/Sources/Eco.md");
  assert.ok(docx);

  const wikiLine = "Voir [[Bibliothèque/L'été (2025).pdf#page=9|L'été]] ici.";
  const m1 = extractInternalPdfLinkAtOffset(app, wikiLine, 15, sheet.path);
  assert.equal(m1?.file.path, pdf.path);
  assert.equal(m1?.subpath, "#page=9");

  const mdLine = "Voir [L'été](<Bibliothèque/L'été (2025).pdf#page=4>) là.";
  const m2 = extractInternalPdfLinkAtOffset(app, mdLine, 12, sheet.path);
  assert.equal(m2?.file.path, pdf.path);
  assert.equal(m2?.subpath, "#page=4");

  // External URLs and non-PDFs are rejected.
  assert.equal(extractInternalPdfLinkAtOffset(app, "[Ext](file:///Users/Test/Eco.pdf)", 8, sheet.path), null);
  assert.equal(extractInternalPdfLinkAtOffset(app, "[[Bibliothèque/Notes.docx]]", 8, sheet.path), null);

  // Context menu adds exactly ONE non-redundant item and deduplicates on the same Menu.
  const sheetLeaf = { view: new MarkdownView(), detach() {} };
  sheetLeaf.view.file = sheet;
  sheetLeaf.view.editor = { focused: false, focus() { this.focused = true; } };

  const splits = [];
  let openedPdf = null;
  const wsApp = {
    workspace: {
      getLeavesOfType: () => [],
      createLeafBySplit(base, direction, before) {
        splits.push({ base, direction, before });
        return {
          view: null,
          detach() {},
          async openFile(f, state) { openedPdf = { file: f, state }; },
        };
      },
      setActiveLeaf() {},
    },
  };

  const menu = new Menu();
  menu.addItem((item) => item.setTitle("Native Obsidian item").onClick(() => {}));
  assert.equal(addInternalPdfLinkMenuItem(menu, wsApp, m1, { sheet, sheetLeaf }), true);
  assert.equal(addInternalPdfLinkMenuItem(menu, wsApp, m1, { sheet, sheetLeaf }), false);

  const nonSep = menu.items.filter((i) => !i.separator);
  assert.equal(nonSep.length, 2, "Must add only one non-redundant item beside native items");
  nonSep[1].callback();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(splits.length, 1);
  assert.equal(splits[0].base, sheetLeaf);
  assert.equal(splits[0].before, true, "Internal PDF must open on the left of current Source sheet");
  assert.equal(openedPdf.file.path, pdf.path);
  assert.deepEqual(openedPdf.state, { active: false, eState: { subpath: "#page=9" } });
});

test("linked folder containing a homonymous Sources subfolder never receives newly created Source sheets; citations, bibliography, pre-existing sheets and bidirectional reading all work", async () => {
  const { app, folder, file } = makeTree();
  const project = folder("textes");
  const projectResearch = folder("textes/_Feuillets/Recherche");
  const canonicalSources = folder("textes/_Feuillets/Recherche/Sources");
  const linkedRoot = folder("textes/_Feuillets/Recherche/Recherche Article");
  const linkedSources = folder("textes/_Feuillets/Recherche/Recherche Article/Sources");
  const pdf = file("textes/_Feuillets/Recherche/Recherche Article/Sources/03. guide_technique_ordre_national_du_merite.pdf");
  const oldPdf = file("textes/_Feuillets/Recherche/Recherche Article/Sources/Ancien.pdf");
  const preexistingSheet = file(
    "textes/_Feuillets/Recherche/Recherche Article/Sources/Ancien.md",
    '---\ntitle: "Ancien"\nattachments:\n  - "[[textes/_Feuillets/Recherche/Recherche Article/Sources/Ancien.pdf]]"\n---\n',
    { title: "Ancien", attachments: ["[[textes/_Feuillets/Recherche/Recherche Article/Sources/Ancien.pdf]]"] },
  );
  assert.ok(projectResearch && canonicalSources);

  const settings = {
    projectFolder: "textes",
    projects: ["textes"],
    orders: {},
    folderPositions: {},
    projectMeta: {
      textes: {
        researchFolderLinks: {
          "textes/Article": "textes/_Feuillets/Recherche/Recherche Article",
        },
      },
    },
  };

  // 1. New Source sheet via createVaultSourceSheet (even with fromLinkedSection=false!) MUST go to canonical Sources of textes.
  const created = await createVaultSourceSheet(
    app, settings, project, project.path, pdf, "textes/_Feuillets/Recherche", false,
  );
  assert.equal(
    created.path,
    "textes/_Feuillets/Recherche/Sources/03. guide_technique_ordre_national_du_merite.md",
    "Must create in canonical Sources of textes, never in linked Recherche Article/Sources",
  );
  assert.equal(
    linkedSources.children.some((c) => c.name === "03. guide_technique_ordre_national_du_merite.md"),
    false,
    "Linked Sources folder must remain untouched",
  );
  created.frontmatter = {
    title: "Guide technique ONM",
    author: "Grande Chancellerie",
    date: "2024",
    cite_count: 1,
    attachments: [`[[${pdf.path}]]`],
  };

  // 2. New Source sheet via plugin.createSourceSheetForAttachment() ALSO goes to canonical Sources (with collision suffix).
  const plugin = new FeuilletsPlugin(
    {
      ...app,
      workspace: {
        getActiveFile: () => null,
        getLeaf: () => ({ openFile: async () => {} }),
        setActiveLeaf: () => {},
      },
    },
    { id: "feuillets" },
  );
  plugin.settings = settings;
  await plugin.createSourceSheetForAttachment(pdf);
  const createdViaPlugin = app.vault.getAbstractFileByPath(
    "textes/_Feuillets/Recherche/Sources/03. guide_technique_ordre_national_du_merite 2.md",
  );
  assert.ok(createdViaPlugin instanceof TFile, "createSourceSheetForAttachment must target canonical Sources of textes");
  assert.equal(
    linkedSources.children.filter((c) => c.extension === "md").map((c) => c.path).includes(
      "textes/_Feuillets/Recherche/Recherche Article/Sources/03. guide_technique_ordre_national_du_merite.md",
    ),
    false,
  );

  // 3. Pre-existing sheet inside linked Sources is still found and preserved untouched (no automatic migration).
  const ctxFolders = vaultSourceFoldersForContext(app, settings, project, [{ folder: linkedRoot }], null);
  const oldMatches = findVaultAttachmentSourceSheets(oldPdf, ctxFolders, (f) => f.frontmatter);
  assert.deepEqual(oldMatches.map((f) => f.path), [preexistingSheet.path]);

  // 4. Citation resolution recognizes the sheet in canonical Sources linked to the PDF in linked Sources.
  const candidates = resolveCitationCandidates([canonicalSources, linkedSources], (f) => f.frontmatter);
  const citationRes = resolveAttachmentCandidate(candidates, pdf);
  assert.equal(citationRes.kind, "linked");
  assert.equal(citationRes.sourceFile.path, created.path);

  // 5. Canonical bibliography picks up the cited Source sheet from textes/_Feuillets/Recherche/Sources.
  const bib = bibliographyEntries(app, settings);
  assert.equal(bib.some((entry) => entry.title === "Guide technique ONM" && entry.author === "Grande Chancellerie"), true);

  // 6. Bidirectional Active Reading from the created Source sheet resolves the PDF in linked Sources.
  const bodyLine = created.content.split(/\r?\n/).find((l) => l.includes("guide_technique_ordre_national_du_merite.pdf"));
  assert.ok(bodyLine);
  const linkMatch = extractInternalPdfLinkAtOffset(app, bodyLine, 5, created.path);
  assert.equal(linkMatch?.file.path, pdf.path);
});
