import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import { createFakeVault } from "./helpers/fake-vault.js";
import { getCourrierApi, listCourrierProjectSubmissions, buildSubmissionData, detectEditorialDocuments, applySubmissionChoice, prepareSubmission } from "../src/services/courrier-integration.js";

function projectFixture() {
  const volume = new TFolder("Roman1");
  const manuscrit = new TFolder("Roman1/Manuscrit");
  const scene = new TFile("Roman1/Manuscrit/Scène 1.md", "Du texte ici, plusieurs mots.");
  volume.children = [manuscrit];
  manuscrit.parent = volume;
  manuscrit.children = [scene];
  scene.parent = manuscrit;
  return { volume, manuscrit, scene };
}

function createHost({ pluginsManager, projectMeta = {}, wordCount = 0, files = [] } = {}) {
  const { vault } = createFakeVault(files);
  const app = { vault, plugins: pluginsManager };
  const settings = { projectFolder: "Roman1/Manuscrit", projectMeta };
  return {
    app,
    settings,
    async wordCountOfFolder() {
      return wordCount;
    },
    projectDisplayName(path) {
      return (projectMeta[path] || {}).name || path.split("/").slice(-1)[0];
    },
  };
}

// --- getCourrierApi : absent / désactivé / actif ---

test("getCourrierApi : Courrier absent — renvoie null sans lever", () => {
  const app = { plugins: { enabledPlugins: new Set(), plugins: {} } };
  assert.equal(getCourrierApi(app), null);
});

test("getCourrierApi : Courrier installé mais désactivé — renvoie null", () => {
  const app = {
    plugins: {
      enabledPlugins: new Set(),
      plugins: { courrier: { api: { createSubmissionDraft: () => ({ success: true }) } } },
    },
  };
  assert.equal(getCourrierApi(app), null);
});

test("getCourrierApi : aucun gestionnaire de plugins (environnement de test) — renvoie null, ne lève jamais", () => {
  const app = {};
  assert.doesNotThrow(() => getCourrierApi(app));
  assert.equal(getCourrierApi(app), null);
});

test("getCourrierApi : activé mais sans createSubmissionDraft — renvoie null (version incompatible)", () => {
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api: {} } },
    },
  };
  assert.equal(getCourrierApi(app), null);
});

test("getCourrierApi : Courrier actif avec l'API attendue — renvoyée telle quelle", () => {
  const api = { createSubmissionDraft: () => ({ success: true }) };
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api } },
    },
  };
  assert.equal(getCourrierApi(app), api);
});

test("getCourrierApi : ancienne API sans listProjectSubmissions — reste compatible", () => {
  const api = { createSubmissionDraft: () => ({ success: true }) };
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api } },
    },
  };

  assert.equal(getCourrierApi(app), api);
});

test("getCourrierApi : nouvelle API avec listProjectSubmissions — reconnue", () => {
  const api = {
    createSubmissionDraft: () => ({ success: true }),
    async listProjectSubmissions() {
      return [];
    },
  };
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api } },
    },
  };

  assert.equal(getCourrierApi(app), api);
  assert.equal(typeof getCourrierApi(app)?.listProjectSubmissions, "function");
});

test("listCourrierProjectSubmissions : Courrier absent — renvoie null sans lever", async () => {
  const app = { plugins: { enabledPlugins: new Set(), plugins: {} } };

  await assert.doesNotReject(async () => {
    assert.equal(await listCourrierProjectSubmissions(app, "Roman1/Edition"), null);
  });
});

test("listCourrierProjectSubmissions : méthode absente — renvoie null sans fallback Vault", async () => {
  const app = {
    vault: {
      getAbstractFile() {
        throw new Error("Vault fallback interdit");
      },
    },
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api: { createSubmissionDraft: () => ({ success: true }) } } },
    },
  };

  assert.equal(await listCourrierProjectSubmissions(app, "Roman1/Edition"), null);
});

test("listCourrierProjectSubmissions : transmet exactement le chemin Édition", async () => {
  const calls = [];
  const api = {
    createSubmissionDraft: () => ({ success: true }),
    async listProjectSubmissions(path) {
      calls.push(path);
      return [];
    },
  };
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api } },
    },
  };

  await listCourrierProjectSubmissions(app, "Roman1/Edition");

  assert.deepEqual(calls, ["Roman1/Edition"]);
});

test("listCourrierProjectSubmissions : transmet le retour intact, sans transformation", async () => {
  const submissions = [
    {
      letterPath: "X/Custom-letter-name.md",
      recipient: "Maison Alpha",
      status: "Envoyé",
      sentDate: "2026-08-30",
      reminderDate: "2026-09-30",
      manuscriptDocxReady: true,
      letterDocxReady: false,
    },
  ];
  const api = {
    createSubmissionDraft: () => ({ success: true }),
    async listProjectSubmissions() {
      return submissions;
    },
  };
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api } },
    },
  };

  const result = await listCourrierProjectSubmissions(app, "Roman1/Edition");

  assert.deepEqual(result, submissions);
  assert.equal(result, submissions);
});

test("listCourrierProjectSubmissions : erreur API absorbée — renvoie null sans rejeter", async () => {
  const api = {
    createSubmissionDraft: () => ({ success: true }),
    async listProjectSubmissions() {
      throw new Error("boom");
    },
  };
  const app = {
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api } },
    },
  };

  await assert.doesNotReject(async () => {
    assert.equal(await listCourrierProjectSubmissions(app, "Roman1/Edition"), null);
  });
});

// --- buildSubmissionData : lecture seule des métadonnées du projet ---

test("buildSubmissionData : titre, auteur, nombre de mots à partir des métadonnées du projet", async () => {
  const { manuscrit } = projectFixture();
  const host = createHost({
    projectMeta: { "Roman1/Manuscrit": { name: "La Traversée", author: "J. Dupont", type: "fiction" } },
    wordCount: 1234,
  });

  const data = await buildSubmissionData(host, manuscrit);

  assert.equal(data.titre, "La Traversée");
  assert.equal(data.auteur, "J. Dupont");
  assert.ok(!("genre" in data));
  assert.equal(data.nombreMots, 1234);
  assert.equal(data.manuscritPath, "Roman1/Manuscrit");
});

test("buildSubmissionData : champs facultatifs absents des métadonnées — jamais renseignés (pas de chaîne vide)", async () => {
  const { manuscrit } = projectFixture();
  const host = createHost({ projectMeta: {}, wordCount: 0 });

  const data = await buildSubmissionData(host, manuscrit);

  assert.ok(!("auteur" in data));
  assert.ok(!("genre" in data));
  assert.ok(!("nombreMots" in data));
  assert.ok(!("synopsis" in data));
  assert.ok(!("documentExportePath" in data));
});

test("buildSubmissionData : description du projet distincte du synopsis", async () => {
  const { manuscrit } = projectFixture();
  const host = createHost({
    projectMeta: { "Roman1/Manuscrit": { description: "Une traversée initiatique." } },
  });

  const data = await buildSubmissionData(host, manuscrit);

  assert.ok(!("synopsis" in data));
});

test("buildSubmissionData : document exporté trouvé s'il existe dans Sortie/", async () => {
  const { volume, manuscrit } = projectFixture();
  const sortie = new TFolder("Roman1/Sortie");
  const docx = new TFile("Roman1/Sortie/Manuscrit.docx", "");
  docx.extension = "docx";
  docx.stat = { mtime: 1000 };
  sortie.children = [docx];
  sortie.parent = volume;
  volume.children.push(sortie);
  const host = createHost({ files: [volume, manuscrit, sortie, docx] });

  const data = await buildSubmissionData(host, manuscrit);

  assert.equal(data.documentExportePath, "Roman1/Sortie/Manuscrit.docx");
});

test("buildSubmissionData : aucun dossier Sortie — pas de document exporté, sans lever", async () => {
  const { manuscrit } = projectFixture();
  const host = createHost();

  const data = await buildSubmissionData(host, manuscrit);

  assert.ok(!("documentExportePath" in data));
});

// --- detectEditorialDocuments : documents éditoriaux complémentaires ---

function editionFixture() {
  const { volume, manuscrit } = projectFixture();
  const edition = new TFolder("Roman1/Edition");
  const synopsis = new TFile("Roman1/Edition/Synopsis.md", "Résumé.");
  const bio = new TFile("Roman1/Edition/Biographie.md", "Bio.");
  edition.children = [synopsis, bio];
  edition.parent = volume;
  synopsis.parent = edition;
  bio.parent = edition;
  volume.children.push(edition);
  return { volume, manuscrit, edition, synopsis, bio };
}

test("detectEditorialDocuments : détecte Synopsis et Biographie, Synopsis coché par défaut, Biographie non", async () => {
  const { volume, manuscrit, edition, synopsis, bio } = editionFixture();
  const host = createHost({ files: [volume, manuscrit, edition, synopsis, bio] });

  const candidates = await detectEditorialDocuments(host.app, host.settings, manuscrit);

  const synopsisCandidate = candidates.find((c) => c.id === "synopsis");
  const bioCandidate = candidates.find((c) => c.id === "biographie");
  assert.ok(synopsisCandidate, "Synopsis doit être détecté");
  assert.equal(synopsisCandidate.checkedByDefault, true);
  assert.ok(bioCandidate, "Biographie doit être détectée");
  assert.equal(bioCandidate.checkedByDefault, false);
});

test("detectEditorialDocuments : document manquant (Lettre d'accompagnement absente) n'apparaît pas", async () => {
  const { volume, manuscrit, edition, synopsis, bio } = editionFixture();
  const host = createHost({ files: [volume, manuscrit, edition, synopsis, bio] });

  const candidates = await detectEditorialDocuments(host.app, host.settings, manuscrit);

  assert.ok(!candidates.some((c) => c.id === "lettre-accompagnement"));
});

test("detectEditorialDocuments : reconnaît les variantes historiques avec apostrophe droite", async () => {
  const { volume, manuscrit, edition, synopsis, bio } = editionFixture();
  const note = new TFile("Roman1/Edition/Note d'intention.md", "Note.");
  const letter = new TFile("Roman1/Edition/Lettre d'accompagnement.md", "Lettre.");
  note.parent = edition;
  letter.parent = edition;
  edition.children.push(note, letter);
  const host = createHost({ files: [volume, manuscrit, edition, synopsis, bio, note, letter] });

  const candidates = await detectEditorialDocuments(host.app, host.settings, manuscrit);

  assert.ok(candidates.some((candidate) => candidate.id === "note-intention" && candidate.path === note.path));
  assert.ok(!candidates.some((candidate) => candidate.path === letter.path));
});

test("detectEditorialDocuments : DOCX de Sortie absent des candidats facultatifs", async () => {
  const { volume, manuscrit, edition, synopsis, bio } = editionFixture();
  const sortie = new TFolder("Roman1/Sortie");
  const docx = new TFile("Roman1/Sortie/Manuscrit.docx", "");
  docx.extension = "docx";
  docx.stat = { mtime: 1000 };
  sortie.children = [docx];
  sortie.parent = volume;
  volume.children.push(sortie);
  const host = createHost({ files: [volume, manuscrit, edition, synopsis, bio, sortie, docx] });

  const candidates = await detectEditorialDocuments(host.app, host.settings, manuscrit);

  assert.ok(candidates.some((candidate) => candidate.id === "synopsis"));
  assert.ok(candidates.some((candidate) => candidate.id === "biographie"));
  assert.ok(!candidates.some((candidate) => candidate.id === "manuscrit"));
});

test("detectEditorialDocuments : aucun dossier Édition ni export — liste vide, sans lever", async () => {
  const { manuscrit } = projectFixture();
  const host = createHost();

  const candidates = await detectEditorialDocuments(host.app, host.settings, manuscrit);

  assert.deepEqual(candidates, []);
});

// --- applySubmissionChoice : transmission après confirmation explicite ---

test("applySubmissionChoice : chemins cochés transmis dans pieceJointes", () => {
  const calls = [];
  const api = { createSubmissionDraft: (data) => { calls.push(data); return { success: true }; } };
  const exportManuscritDocx = async () => "fresh-manuscript.docx";

  applySubmissionChoice(api, { titre: "La Traversée", exportManuscritDocx }, ["Roman1/Edition/Synopsis.md"]);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].exportManuscritDocx, exportManuscritDocx);
  assert.deepEqual(calls[0].pieceJointes, ["Roman1/Edition/Synopsis.md"]);
});

test("applySubmissionChoice : aucun chemin coché — pieceJointes absent, jamais un tableau vide", () => {
  const calls = [];
  const api = { createSubmissionDraft: (data) => { calls.push(data); return { success: true }; } };
  const exportManuscritDocx = async () => "fresh-manuscript.docx";

  applySubmissionChoice(api, { titre: "La Traversée", exportManuscritDocx }, []);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].exportManuscritDocx, exportManuscritDocx);
  assert.ok(!("pieceJointes" in calls[0]));
});

test("applySubmissionChoice : ne filtre aucun chemin, le manuscrit passe par l'export frais", () => {
  const calls = [];
  const api = { createSubmissionDraft: (data) => { calls.push(data); return { success: true }; } };
  const data = {
    titre: "La Traversée",
    documentExportePath: "Roman1/Sortie/Manuscrit.docx",
    exportManuscritDocx: async () => "Roman1/Edition/Soumissions/Paquet/Dossier à envoyer/Manuscrit - La Traversée.docx",
  };

  applySubmissionChoice(api, data, ["Roman1/Edition/Synopsis.md"]);

  assert.deepEqual(calls[0].pieceJointes, ["Roman1/Edition/Synopsis.md"]);
  assert.equal(typeof calls[0].exportManuscritDocx, "function");
});

test("buildSubmissionData : transmet le callback d'export DOCX des documents éditoriaux", async () => {
  const { volume, manuscrit } = projectFixture();
  const host = createHost({ files: [volume, manuscrit] });

  const data = await buildSubmissionData(host, manuscrit);

  assert.equal(data.exportManuscritDocx, undefined);
  assert.equal(typeof data.exportEditorialDocumentDocx, "function");
});

// --- prepareSubmission : orchestration complète ---

test("prepareSubmission : aucun projet actif — notice claire, jamais d'ouverture de modale ni d'appel à Courrier", async () => {
  const calls = [];
  const app = {
    plugins: { enabledPlugins: new Set(["courrier"]), plugins: { courrier: { api: { createSubmissionDraft: (d) => { calls.push(d); return { success: true }; } } } } },
    vault: createFakeVault([]).vault,
  };
  const host = { app, settings: { projectFolder: "" }, async wordCountOfFolder() { return 0; }, projectDisplayName: (p) => p };

  await prepareSubmission(host);

  assert.equal(calls.length, 0);
});

test("prepareSubmission : Courrier absent — notice claire nommant le plugin requis, jamais d'ouverture de modale", async () => {
  const { volume, manuscrit } = projectFixture();
  const { vault } = createFakeVault([volume, manuscrit]);
  const app = { vault, plugins: { enabledPlugins: new Set(), plugins: {} } };
  const host = { app, settings: { projectFolder: "Roman1/Manuscrit", projectMeta: {} }, async wordCountOfFolder() { return 0; }, projectDisplayName: (p) => p };

  await assert.doesNotReject(() => prepareSubmission(host));
});

test("prepareSubmission : Courrier actif — rassemble les données et ouvre la modale de sélection sans lever (aucun envoi tant que non confirmé)", async () => {
  const { volume, manuscrit } = projectFixture();
  const { vault } = createFakeVault([volume, manuscrit]);
  const calls = [];
  const app = {
    vault,
    plugins: {
      enabledPlugins: new Set(["courrier"]),
      plugins: { courrier: { api: { createSubmissionDraft: (data) => { calls.push(data); return { success: true }; } } } },
    },
  };
  const host = {
    app,
    settings: { projectFolder: "Roman1/Manuscrit", projectMeta: { "Roman1/Manuscrit": { name: "La Traversée" } } },
    async wordCountOfFolder() { return 500; },
    projectDisplayName: () => "La Traversée",
  };

  await assert.doesNotReject(() => prepareSubmission(host));

  // La modale (stub de test : `open()` n'appelle jamais `onOpen()`) ne
  // confirme rien toute seule — voir SubmissionAttachmentsModal.test.js
  // pour la confirmation elle-même et applySubmissionChoice ci-dessus pour
  // l'effet réel d'une confirmation.
  assert.equal(calls.length, 0);
});


test("le PDF composite conserve les DOCX existants en sorties séparées", async () => {
  const { packetExpectedFiles } = await import("../src/services/editorial-packet.js");
  const plan = {
    name: "Dossier", projectRoot: "Roman/Manuscrit", format: "composite", manuscript: "none",
    identity: false, manuscriptDocx: false, sources: ["Roman/Edition/Pitch.md", "Roman/Edition/Biographie.docx"],
  };
  assert.deepEqual(packetExpectedFiles(plan, false), ["Dossier.pdf", "02 - Biographie.docx"]);
  assert.deepEqual(packetExpectedFiles(plan, true), ["Dossier.pdf", "03 - Biographie.docx"]);
  assert.deepEqual(packetExpectedFiles({ ...plan, sources: ["Roman/Edition/Biographie.docx"] }, false), ["01 - Biographie.docx"]);
});

test("le CSS composite remplace les sélecteurs racine et préserve les classes Courrier terminées par body", async () => {
  const { scopePacketPrintCss } = await import("../src/services/editorial-packet.js");
  const css = "html,\nbody { margin: 0 }\n.courrier-print-body { margin-bottom: 1cm }"
    + "\n@media print{body{color: black}.courrier-print-body{line-height: 1.3}}";
  assert.equal(scopePacketPrintCss(css), "& { margin: 0 }\n.courrier-print-body { margin-bottom: 1cm }"
    + "\n@media print{&{color: black}.courrier-print-body{line-height: 1.3}}");
});

test("le PDF importé doit avoir une version, un index et une fin cohérents", async () => {
  const { isImportablePacketPdf } = await import("../src/ui/editorial-packet-preview.js");
  const input = value => new TextEncoder().encode(value).buffer;
  const beginning = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n";
  const xref = "xref\n0 1\n0000000000 65535 f \n";
  const trailer = "trailer\n<< /Root 1 0 R >>\nstartxref\n" + beginning.length + "\n%%EOF\r\n";
  assert.equal(isImportablePacketPdf(input(beginning + xref + trailer)), true);
  assert.equal(isImportablePacketPdf(input(beginning + "2 0 obj\n<< /Type /XRef >>\nendobj\n" + trailer)), true);
  assert.equal(isImportablePacketPdf(input("%PDF- faux")), false);
  assert.equal(isImportablePacketPdf(input(beginning + xref + trailer.slice(0, -5))), false);
  assert.equal(isImportablePacketPdf(input(beginning + xref + trailer.replace(String(beginning.length), "9999"))), false);
  assert.equal(isImportablePacketPdf(input(beginning + "faux index" + trailer)), false);
});

test("une lettre historique sans id reste une lettre avec une ancienne version de Courrier", async () => {
  const { resolveCourrierPacketLetter } = await import("../src/services/courrier-integration.js");
  const file = new TFile("Roman/Edition/Lettre historique.md");
  let fm = { modele: "commercial" };
  const app = {
    vault: { getAbstractFileByPath: path => path === file.path ? file : null },
    metadataCache: { getFileCache: () => ({ frontmatter: fm }) },
  };
  const oldApi = { createSubmissionDraft() {} };
  assert.deepEqual(resolveCourrierPacketLetter(app, file.path, oldApi), {});
  assert.deepEqual(resolveCourrierPacketLetter(app, file.path, { ...oldApi, getPacketLetter: () => undefined }), {});
  fm = { modele: "modèle de plan" };
  assert.equal(resolveCourrierPacketLetter(app, file.path, oldApi), undefined);
});

test("le formulaire de compatibilité exclut les lettres Courrier des pièces jointes Markdown", async () => {
  const { volume, manuscrit, edition, synopsis, bio } = editionFixture();
  const letter = new TFile(edition.path + "/Ancienne lettre.md", "Texte");
  letter.parent = edition;
  edition.children.push(letter);
  const host = createHost({ files: [volume, manuscrit, edition, synopsis, bio, letter] });
  host.app.metadataCache = { getFileCache: file => file === letter ? { frontmatter: { modele: "particulier" } } : null };
  host.app.plugins = { enabledPlugins: new Set(["courrier"]), plugins: { courrier: { api: { createSubmissionDraft() {} } } } };
  const candidates = await detectEditorialDocuments(host.app, host.settings, manuscrit);
  assert.deepEqual(candidates.map(candidate => candidate.id), ["biographie", "synopsis"]);
});

test("le modèle de lettre générique reste lisible après déplacement et sa suppression mentionne son chemin", async () => {
  const { readPacketLetter, preparePacketOutputs } = await import("../src/services/editorial-packet.js");
  const { volume, manuscrit, scene } = projectFixture();
  const edition = new TFolder("Roman1/Edition");
  const sources = new TFolder("Roman1/Edition/Sources");
  const generic = new TFile("Roman1/Edition/Sources/Modèle renommé.md", "Une lettre générique.");
  const pitch = new TFile("Roman1/Edition/Sources/Résumé renommé.md", "Résumé.");
  volume.children.push(edition);
  edition.parent = volume;
  edition.children = [sources];
  sources.parent = edition;
  sources.children = [generic, pitch];
  generic.parent = pitch.parent = sources;
  const { vault } = createFakeVault([volume, manuscrit, scene, edition, sources, generic, pitch]);
  const app = { vault };
  const plan = { projectRoot: manuscrit.path, name: "Dossier", sources: [pitch.path], letterSource: generic.path,
    format: "pdf", manuscript: "none", manuscriptDocx: false, identity: false };
  assert.equal(await readPacketLetter(app, {}, plan), "Une lettre générique.");
  assert.deepEqual(preparePacketOutputs(app, {}, plan, {}, undefined, undefined, ["01 - Lettre.pdf", "02 - Pitch.pdf"])
    .map(output => output.name), ["01 - Lettre.pdf", "02 - Pitch.pdf"]);
  await assert.rejects(readPacketLetter(app, {}, { ...plan, letterSource: generic.path + ".retiré" }), /Modèle renommé\.md\.retiré/);
  const legacy = preparePacketOutputs(app, {}, plan, undefined, undefined, () => ({}));
  await assert.rejects(legacy[0].preparePdf(), /Courrier/);
});

test("l’aperçu du dossier attend le PDF complet et mutualise les vérifications par version", async () => {
  const { EditorialPacketPreview } = await import("../src/ui/editorial-packet-preview.js");
  const { t } = await import("../src/i18n/index.js");
  const file = new TFile("Soumission/Extrait.pdf");
  const beginning = "%PDF-1.4\n1 0 obj\n<<>>\nendobj\n";
  const complete = beginning + "xref\n0 1\n0000000000 65535 f \nstartxref\n" + beginning.length + "\n%%EOF\n";
  let bytes = new TextEncoder().encode(beginning);
  file.stat = { size: bytes.length, mtime: 1 };
  let reads = 0;
  let pending = Promise.withResolvers();
  const app = { vault: {
    getAbstractFileByPath: path => path === file.path ? file : null,
    readBinary: () => { reads++; return pending.promise; },
  } };
  const modal = new EditorialPacketPreview(app, "Soumission", [], { destination: "Soumission" });
  const body = modal.contentEl.createDiv();
  await modal.display(body, { name: file.name });
  const status = body.querySelector(".setting-item-description");
  assert.equal(status.textContent, t("packet.filePending", { path: file.path }));
  modal.refreshFile(file.path);
  modal.refreshFile("Soumission/Autre.pdf");
  assert.equal(reads, 1);
  pending.resolve(bytes.buffer);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent, t("packet.filePending", { path: file.path }));
  pending = Promise.withResolvers();
  bytes = new TextEncoder().encode(complete);
  file.stat = { size: bytes.length, mtime: 2 };
  modal.refreshFile(file.path);
  modal.refreshFile(file.path);
  assert.equal(reads, 2);
  const outdated = pending;
  pending = Promise.withResolvers();
  file.stat.mtime = 3;
  modal.refreshFile(file.path);
  file.stat.mtime = 4;
  modal.refreshFile(file.path);
  assert.equal(reads, 2, "aucune lecture concurrente pendant l’écriture");
  outdated.resolve(bytes.buffer);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(reads, 3, "la version intermédiaire est ignorée");
  assert.equal(status.textContent, t("packet.filePending", { path: file.path }));
  pending.resolve(bytes.buffer);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(status.textContent, t("packet.fileReady", { path: file.path }));
  modal.onClose();
});
