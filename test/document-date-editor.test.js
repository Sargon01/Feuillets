import test from "node:test";
import assert from "node:assert/strict";
import { TFile } from "obsidian";
import { getLocale, setLocale } from "../src/i18n/index.js";
import {
  closeDocumentDatePopoversIn,
  createDocumentDateEditor,
  resolveDatePopoverPosition,
} from "../src/ui/document-date-editor.js";
import { BoardView } from "../src/views/board-view.js";
import { fmOf, writeLogicalFrontmatterField } from "../src/services/frontmatter.js";

class MockDomNode {
  constructor(tag = "div", options = {}, ownerDocument = null) {
    this.tag = tag;
    this.type = options.type ?? "";
    this.children = [];
    this.classes = new Set();
    this.attrs = new Map();
    this.events = new Map();
    this.value = options.value ?? "";
    this.text = options.text ?? "";
    this.disabled = false;
    this.style = {};
    this.parentNode = null;
    this.ownerDocument = ownerDocument;
    this.isConnected = true;
    this.focused = false;
    if (options.cls) this.addClass(options.cls);
    if (options.attr) {
      for (const [k, v] of Object.entries(options.attr)) this.setAttr(k, v);
    }
  }
  createEl(tag, options = {}) {
    const child = new MockDomNode(tag, options, this.ownerDocument);
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  createDiv(options = {}) { return this.createEl("div", options); }
  createSpan(options = {}) { return this.createEl("span", options); }
  addClass(names) { for (const name of String(names).split(/\s+/).filter(Boolean)) this.classes.add(name); }
  removeClass(name) { this.classes.delete(name); }
  setText(value) { this.text = String(value); return this; }
  setAttr(name, value) { this.attrs.set(name, String(value)); }
  addEventListener(type, cb) {
    const list = this.events.get(type) ?? [];
    list.push(cb);
    this.events.set(type, list);
  }
  removeEventListener(type, cb) {
    const list = this.events.get(type);
    if (!list) return;
    const idx = list.indexOf(cb);
    if (idx >= 0) list.splice(idx, 1);
  }
  contains(target) {
    if (target === this) return true;
    return this.children.some((child) => child.contains(target));
  }
  focus() { this.focused = true; }
  blur() { this.focused = false; }
  getBoundingClientRect() {
    return this._rect ?? { top: 40, bottom: 60, left: 100, right: 230, width: 130, height: 20 };
  }
  remove() {
    this.isConnected = false;
    if (this.parentNode) {
      const idx = this.parentNode.children.indexOf(this);
      if (idx >= 0) this.parentNode.children.splice(idx, 1);
      this.parentNode = null;
    }
  }
  async dispatch(type, event = {}) {
    const payload = {
      target: this,
      preventDefault: () => {},
      stopPropagation: () => {},
      ...event,
    };
    for (const cb of [...(this.events.get(type) ?? [])]) {
      await cb(payload);
    }
    await Promise.resolve();
  }
}

function createMockDocument(viewport = { width: 250, height: 600 }) {
  const docListeners = new Map();
  const winListeners = new Map();
  const doc = {
    defaultView: {
      innerWidth: viewport.width,
      innerHeight: viewport.height,
      addEventListener(type, cb) {
        const list = winListeners.get(type) ?? [];
        list.push(cb);
        winListeners.set(type, list);
      },
      removeEventListener(type, cb) {
        const list = winListeners.get(type);
        if (!list) return;
        const idx = list.indexOf(cb);
        if (idx >= 0) list.splice(idx, 1);
      },
    },
    addEventListener(type, cb) {
      const list = docListeners.get(type) ?? [];
      list.push(cb);
      docListeners.set(type, list);
    },
    removeEventListener(type, cb) {
      const list = docListeners.get(type);
      if (!list) return;
      const idx = list.indexOf(cb);
      if (idx >= 0) list.splice(idx, 1);
    },
    async dispatch(type, event = {}) {
      for (const cb of [...(docListeners.get(type) ?? [])]) {
        await cb(event);
      }
      await Promise.resolve();
    },
  };
  doc.body = new MockDomNode("body", {}, doc);
  return doc;
}

function findAll(root, pred) {
  const out = [];
  for (const child of root.children) {
    if (pred(child)) out.push(child);
    out.push(...findAll(child, pred));
  }
  return out;
}

function findFirst(root, pred) {
  return findAll(root, pred)[0];
}

test("Propriété date : ligne unique directement éditable sans textarea ni bouton Enregistrer", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument();
    const row = doc.body.createDiv({ cls: "feuillets-properties-row" });
    const saved = [];
    createDocumentDateEditor(row, "2026-09-15", async (raw) => { saved.push(raw); }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
    });

    const input = findFirst(row, (el) => el.tag === "input" && el.type === "text");
    const trigger = findFirst(row, (el) => el.tag === "button" && el.classes.has("feuillets-document-date-trigger"));
    assert.ok(input, "champ texte direct attendu");
    assert.ok(trigger, "bouton calendrier attendu");
    assert.equal(input.value, "15 septembre 2026");
    assert.equal(findFirst(row, (el) => el.tag === "textarea"), undefined, "aucun textarea");
    assert.equal(findAll(row, (el) => el.tag === "button").length, 1, "aucun bouton Enregistrer permanent");

    await input.dispatch("focus");
    assert.equal(input.value, "2026-09-15", "affiche la valeur YAML brute au focus");
    await input.dispatch("blur");
    assert.deepEqual(saved, [], "ne sauvegarde pas si non modifié");
    assert.equal(input.value, "15 septembre 2026", "restaure l'affichage localisé au blur");
  } finally {
    setLocale(previous);
  }
});

test("Propriété date : saisie naturelle multilingue, historique, partielle, approximative et annulation Échap", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument();
    const row = doc.body.createDiv({ cls: "feuillets-properties-row" });
    const saved = [];
    createDocumentDateEditor(row, "vers 1879", async (raw) => { saved.push(raw); }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
    });

    const input = findFirst(row, (el) => el.tag === "input" && el.type === "text");
    assert.equal(input.value, "vers 1879");

    // Saisie historique validée par Entrée
    await input.dispatch("focus");
    input.value = "15 mars 44 av. J.-C.";
    await input.dispatch("input");
    await input.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(saved, ["15 mars 44 av. J.-C."]);
    assert.equal(input.value, "15 mars 44 av. J.-C.");

    // Saisie naturelle anglaise avec heure validée au blur
    await input.dispatch("focus");
    input.value = "September 15, 2026 at 9:30 AM";
    await input.dispatch("input");
    await input.dispatch("blur");
    assert.deepEqual(saved, ["15 mars 44 av. J.-C.", "September 15, 2026 at 9:30 AM"]);
    assert.equal(input.value, "15 septembre 2026 à 9 h 30");

    // Annulation par Échap ne sauvegarde pas
    await input.dispatch("focus");
    input.value = "1826";
    await input.dispatch("input");
    await input.dispatch("keydown", { key: "Escape" });
    assert.equal(saved.length, 2);
    assert.equal(input.value, "15 septembre 2026 à 9 h 30");
  } finally {
    setLocale(previous);
  }
});

test("Sélecteur flottant : monté hors flux dans body, réutilise date/time natifs et enregistre à la fermeture", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument({ width: 250, height: 600 });
    const list = doc.body.createDiv({ cls: "feuillets-properties-list" });
    const row = list.createDiv({ cls: "feuillets-properties-row" });
    const sibling = list.createDiv({ cls: "feuillets-properties-row" });
    const saved = [];

    createDocumentDateEditor(row, "2026-09-15", async (raw) => { saved.push(raw); }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
    });

    const rowChildrenBefore = row.children.length;
    const trigger = findFirst(row, (el) => el.classes.has("feuillets-document-date-trigger"));
    await trigger.dispatch("click");

    // Le sélecteur est en superposition dans body, pas dans la ligne de propriété
    assert.equal(row.children.length, rowChildrenBefore, "aucun nœud ajouté dans la ligne");
    const popover = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    assert.ok(popover, "popover monté dans body");
    assert.equal(popover.parentNode, doc.body);

    const dateInput = findFirst(popover, (el) => el.tag === "input" && el.type === "date");
    const timeInput = findFirst(popover, (el) => el.tag === "input" && el.type === "time");
    const clearTimeBtn = findFirst(popover, (el) => el.classes.has("feuillets-document-date-time-clear"));
    assert.equal(dateInput.value, "2026-09-15");
    assert.equal(timeInput.disabled, false);
    assert.equal(timeInput.value, "");
    assert.equal(clearTimeBtn.classes.has("is-hidden"), true);

    // Choix d'une nouvelle date + heure facultative : actualisation immédiate en conservant le contexte
    dateInput.value = "2026-10-03";
    await dateInput.dispatch("change");
    assert.deepEqual(saved, ["2026-10-03"], "actualisation immédiate après sélection graphique");
    assert.ok(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")), "sélecteur reste ouvert pour l'heure");

    timeInput.value = "14:30";
    await timeInput.dispatch("change");
    assert.equal(clearTimeBtn.classes.has("is-hidden"), false);

    const textInput = findFirst(row, (el) => el.tag === "input" && el.type === "text");
    assert.equal(textInput.value, "3 octobre 2026 à 14 h 30");
    assert.deepEqual(saved, ["2026-10-03", "2026-10-03 14:30"]);

    // Clic extérieur : ferme le sélecteur sans écriture YAML redondante
    await doc.dispatch("pointerdown", { target: sibling });
    assert.equal(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")), undefined);
    assert.deepEqual(saved, ["2026-10-03", "2026-10-03 14:30"]);

    // Réouverture puis effacement de l'heure seule + Entrée
    await trigger.dispatch("click");
    const pop2 = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    const clearBtn2 = findFirst(pop2, (el) => el.classes.has("feuillets-document-date-time-clear"));
    await clearBtn2.dispatch("click");
    await pop2.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(saved, ["2026-10-03", "2026-10-03 14:30", "2026-10-03"]);
  } finally {
    setLocale(previous);
  }
});

test("Sélecteur flottant : ouvrir et fermer sur une date historique ou partielle préserve le YAML", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument();
    const row = doc.body.createDiv({ cls: "feuillets-properties-row" });
    const saved = [];
    createDocumentDateEditor(row, "44 av. J.-C.", async (raw) => { saved.push(raw); }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
    });

    const trigger = findFirst(row, (el) => el.classes.has("feuillets-document-date-trigger"));
    await trigger.dispatch("click");
    const popover = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    const dateInput = findFirst(popover, (el) => el.tag === "input" && el.type === "date");
    const timeInput = findFirst(popover, (el) => el.tag === "input" && el.type === "time");
    assert.equal(dateInput.value, "");
    assert.equal(timeInput.disabled, true);

    await doc.dispatch("pointerdown", { target: doc.body });
    assert.deepEqual(saved, [], "YAML historique intact");
    assert.equal(findFirst(row, (el) => el.tag === "input" && el.type === "text").value, "44 av. J.-C.");
  } finally {
    setLocale(previous);
  }
});

test("resolveDatePopoverPosition : reste dans les bornes d'un panneau de 250 px et bascule au-dessus en bas d'écran", () => {
  const narrow = resolveDatePopoverPosition(
    { top: 120, bottom: 140, left: 110, right: 230 },
    { width: 234, height: 78 },
    { width: 250, height: 600 },
  );
  assert.equal(narrow.placement, "below");
  assert.equal(narrow.left, 8);
  assert.equal(narrow.top, 144);

  const nearBottom = resolveDatePopoverPosition(
    { top: 550, bottom: 570, left: 110, right: 230 },
    { width: 234, height: 78 },
    { width: 250, height: 600 },
  );
  assert.equal(nearBottom.placement, "above");
  assert.equal(nearBottom.top, 468);
});

test("Colonne Date du Plan (showTrigger: false) : aucune icône calendrier, clic sur date ou tiret ouvre le sélecteur", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument({ width: 800, height: 600 });
    const cellFilled = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
    const cellEmpty = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
    const savedFilled = [];
    const savedEmpty = [];

    createDocumentDateEditor(cellFilled, "2026-09-15", async (raw) => { savedFilled.push(raw); }, {
      cls: "feuillets-flat-text-cell",
      placeholder: "—",
      maxLines: 1,
      showTrigger: false,
    });
    createDocumentDateEditor(cellEmpty, "", async (raw) => { savedEmpty.push(raw); }, {
      cls: "feuillets-flat-text-cell",
      placeholder: "—",
      maxLines: 1,
      showTrigger: false,
    });

    // Aucun bouton ni icône calendrier dans les cellules
    assert.equal(findAll(cellFilled, (el) => el.tag === "button").length, 0);
    assert.equal(findAll(cellEmpty, (el) => el.tag === "button").length, 0);

    const inputFilled = findFirst(cellFilled, (el) => el.tag === "input" && el.type === "text");
    const inputEmpty = findFirst(cellEmpty, (el) => el.tag === "input" && el.type === "text");
    assert.equal(inputFilled.value, "15 septembre 2026");
    assert.equal(inputEmpty.value, "");
    assert.equal(inputEmpty.attrs.get("placeholder"), "—");
    assert.equal(inputEmpty.attrs.get("aria-haspopup"), "dialog");

    // Clic direct sur la date -> ouvre le sélecteur existant sans étape supplémentaire
    await inputFilled.dispatch("focus");
    await inputFilled.dispatch("click");
    const pop1 = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    assert.ok(pop1, "sélecteur ouvert dès le clic sur la date");
    assert.equal(inputFilled.attrs.get("aria-expanded"), "true");

    // Saisie naturelle toujours possible directement alors que le sélecteur est ouvert
    inputFilled.value = "vers 1879";
    await inputFilled.dispatch("input");
    await inputFilled.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(savedFilled, ["vers 1879"]);
    assert.equal(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")), undefined);

    // Clic direct sur le tiret d'une date vide -> ouvre le sélecteur et permet un choix natif
    await inputEmpty.dispatch("focus");
    await inputEmpty.dispatch("click");
    const pop2 = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    assert.ok(pop2, "sélecteur ouvert dès le clic sur le tiret");
    const dateInput = findFirst(pop2, (el) => el.tag === "input" && el.type === "date");
    dateInput.value = "2026-10-03";
    await dateInput.dispatch("change");
    await doc.dispatch("pointerdown", { target: doc.body });
    assert.deepEqual(savedEmpty, ["2026-10-03"]);
    assert.equal(inputEmpty.value, "3 octobre 2026");
  } finally {
    setLocale(previous);
  }
});

test("Colonne Date du Plan (showTrigger: false) : ouverture au clavier (Flèche bas) et retour du focus sur Échap", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument({ width: 800, height: 600 });
    const cell = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
    const saved = [];
    createDocumentDateEditor(cell, "2026-09-15", async (raw) => { saved.push(raw); }, {
      cls: "feuillets-flat-text-cell",
      placeholder: "—",
      maxLines: 1,
      showTrigger: false,
    });

    const input = findFirst(cell, (el) => el.tag === "input" && el.type === "text");
    await input.dispatch("focus");
    await input.dispatch("keydown", { key: "ArrowDown" });

    const pop = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    assert.ok(pop, "Flèche bas ouvre le sélecteur au clavier");
    const dateInput = findFirst(pop, (el) => el.tag === "input" && el.type === "date");
    assert.equal(dateInput.focused, true, "le focus passe dans le sélecteur");

    await pop.dispatch("keydown", { key: "Escape" });
    assert.equal(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")), undefined);
    assert.equal(input.focused, true, "Échap rend le focus à la cellule");
    assert.deepEqual(saved, []);
  } finally {
    setLocale(previous);
  }
});

test("BoardView.makeClickToEditFmArea('date') : aucun bouton calendrier permanent dans la colonne Date du Plan", async () => {
  const doc = createMockDocument({ width: 800, height: 600 });
  const cell = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
  const file = new TFile("Projet/Manuscrit/scene.md");
  const fakeBoard = {
    fm: () => ({ date: "2026-09-15" }),
    setFm: async () => {},
    render: async () => {},
  };

  BoardView.prototype.makeClickToEditFmArea.call(fakeBoard, cell, file, "date", "—", 1);

  assert.equal(findAll(cell, (el) => el.tag === "button").length, 0);
  assert.equal(findFirst(cell, (el) => el.classes.has("feuillets-document-date-trigger")), undefined);
  const input = findFirst(cell, (el) => el.tag === "input" && el.type === "text");
  assert.ok(input);
  await input.dispatch("click");
  assert.ok(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")));
  await doc.dispatch("pointerdown", { target: doc.body });
});

test("Sélecteur : la saisie 11-11-26 se normalise en 2026-11-11 sans modifier rétroactivement un YAML inchangé", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument();
    const row = doc.body.createDiv({ cls: "feuillets-properties-row" });
    const saved = [];
    createDocumentDateEditor(row, "", async (raw) => { saved.push(raw); }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
    });

    const input = findFirst(row, (el) => el.tag === "input" && el.type === "text");
    const trigger = findFirst(row, (el) => el.classes.has("feuillets-document-date-trigger"));

    await input.dispatch("focus");
    input.value = "11-11-26";
    await input.dispatch("input");
    await trigger.dispatch("click");
    const pop = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    const dateInput = findFirst(pop, (el) => el.tag === "input" && el.type === "date");
    assert.equal(dateInput.value, "2026-11-11", "le sélecteur natif reflète bien le 11 novembre 2026");

    await pop.dispatch("keydown", { key: "Enter" });
    assert.deepEqual(saved, ["2026-11-11"]);
    assert.equal(input.value, "11 novembre 2026");

    // YAML existant contenant une saisie numérique ancienne : non réécrit si non modifié
    const existingRow = doc.body.createDiv({ cls: "feuillets-properties-row" });
    const existingSaved = [];
    createDocumentDateEditor(existingRow, "03/04/2026", async (raw) => { existingSaved.push(raw); }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
    });
    const existingInput = findFirst(existingRow, (el) => el.tag === "input" && el.type === "text");
    assert.equal(existingInput.value, "3 avril 2026");
    await existingInput.dispatch("focus");
    assert.equal(existingInput.value, "03/04/2026");
    await existingInput.dispatch("blur");
    assert.deepEqual(existingSaved, [], "aucune réécriture rétroactive du YAML existant");
  } finally {
    setLocale(previous);
  }
});

test("Fluidité — interactions successives : saisie, modification, effacement immédiat du tiret et Tabulation sans rerender inutile", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument({ width: 800, height: 600 });
    const row1 = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
    const row2 = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
    const goalCell = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-goal" });
    const file1 = new TFile("Projet/Manuscrit/scene-1.md");
    const file2 = new TFile("Projet/Manuscrit/scene-2.md");
    const writes = [];
    const renders = [];

    const fakeBoard = {
      outlineSortColumn: null,
      plugin: { settings: { projectFolder: "Projet/Manuscrit", projectMeta: {} } },
      fm: (f) => (f === file1 ? { date: "2026-09-15" } : { date: "" }),
      setFm: async (f, key, val) => { writes.push({ path: f.path, key, val }); },
      render: async (force) => { renders.push(force); },
      needsRenderAfterDateEdit: BoardView.prototype["needsRenderAfterDateEdit"],
    };

    BoardView.prototype.makeClickToEditFmArea.call(fakeBoard, row1, file1, "date", "—", 1);
    BoardView.prototype.makeClickToEditFmArea.call(fakeBoard, row2, file2, "date", "—", 1);

    const input1 = findFirst(row1, (el) => el.tag === "input" && el.type === "text");
    const field1 = findFirst(row1, (el) => el.classes.has("feuillets-document-date-field"));
    const input2 = findFirst(row2, (el) => el.tag === "input" && el.type === "text");

    // 1) Effacement de la date sur ligne 1 + Entrée : tiret immédiat, aucun rerender complet
    await input1.dispatch("focus");
    await input1.dispatch("click");
    input1.value = "";
    await input1.dispatch("input");
    await input1.dispatch("keydown", { key: "Enter" });
    assert.equal(input1.value, "", "champ vidé immédiatement (affiche le placeholder tiret)");
    assert.equal(field1.classes.has("is-empty"), true);
    assert.deepEqual(writes, [{ path: file1.path, key: "date", val: "" }]);
    assert.deepEqual(renders, [], "aucun rerender complet hors tri/filtre date");

    // 2) Resaisie immédiate sur ligne 1 puis clic direct sur ligne 2 (enchaînement fluide)
    await input1.dispatch("focus");
    await input1.dispatch("click");
    input1.value = "11-11-26";
    await input1.dispatch("input");
    await doc.dispatch("pointerdown", { target: input2 });
    assert.equal(input1.value, "11 novembre 2026");

    // 3) Saisie sur ligne 2 puis Tabulation (blur vers cellule suivante hors éditeur)
    await input2.dispatch("focus");
    await input2.dispatch("click");
    input2.value = "15/09/2026";
    await input2.dispatch("input");
    await input2.dispatch("blur", { relatedTarget: goalCell });
    assert.equal(input2.value, "15 septembre 2026");
    assert.equal(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")), undefined);
    assert.deepEqual(writes, [
      { path: file1.path, key: "date", val: "" },
      { path: file1.path, key: "date", val: "2026-11-11" },
      { path: file2.path, key: "date", val: "2026-09-15" },
    ]);
    assert.deepEqual(renders, []);
  } finally {
    setLocale(previous);
  }
});

test("Fluidité — tri chronologique actif : aucun rerender pendant Today + heure, un seul rerender après validation", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument({ width: 800, height: 600 });
    const cell = doc.body.createDiv({ cls: "feuillets-cell feuillets-cell-date" });
    const file = new TFile("Projet/Manuscrit/scene-1.md");
    const writes = [];
    const renders = [];

    const fakeBoard = {
      outlineSortColumn: "date",
      plugin: { settings: { projectFolder: "Projet/Manuscrit", projectMeta: {} } },
      fm: () => ({ date: "2026-09-15" }),
      setFm: async (_f, _k, val) => { writes.push(val); },
      render: async (force) => { renders.push(force); },
      needsRenderAfterDateEdit: BoardView.prototype["needsRenderAfterDateEdit"],
    };

    BoardView.prototype.makeClickToEditFmArea.call(fakeBoard, cell, file, "date", "—", 1);
    const input = findFirst(cell, (el) => el.tag === "input" && el.type === "text");
    await input.dispatch("focus");
    await input.dispatch("click");

    const pop = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    const todayBtn = findFirst(pop, (el) => el.classes.has("feuillets-document-date-today"));
    const timeInput = findFirst(pop, (el) => el.tag === "input" && el.type === "time");

    // Aujourd'hui met à jour immédiatement sans fermer le sélecteur ni rerendre la vue
    await todayBtn.dispatch("click");
    assert.ok(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")));
    assert.equal(writes.length, 1);
    assert.deepEqual(renders, [], "pas de rerender pendant la modification dans le sélecteur");

    // Ajout d'une heure dans le même contexte
    timeInput.value = "14:30";
    await timeInput.dispatch("change");
    assert.equal(writes.length, 2);
    assert.ok(writes[1].endsWith(" 14:30"));
    assert.deepEqual(renders, [], "toujours aucun rerender tant que le sélecteur reste ouvert");

    // Fermeture/validation : 0 écriture supplémentaire, exactement 1 rerender pour repositionner la ligne
    await doc.dispatch("pointerdown", { target: doc.body });
    await Promise.resolve();
    assert.equal(writes.length, 2, "aucune écriture YAML redondante à la fermeture");
    assert.deepEqual(renders, [true], "un seul rerender après validation en tri chronologique");
  } finally {
    setLocale(previous);
  }
});

test("Fluidité — sérialisation des écritures (aucune concurrence) et annulation Échap après Aujourd'hui", async () => {
  const previous = getLocale();
  setLocale("fr");
  try {
    const doc = createMockDocument();
    const row = doc.body.createDiv({ cls: "feuillets-properties-row" });
    let activeWrites = 0;
    let maxConcurrent = 0;
    const saved = [];
    const resolvers = [];
    let validatedCount = 0;

    createDocumentDateEditor(row, "2026-09-15", (raw) => new Promise((resolve) => {
      activeWrites += 1;
      maxConcurrent = Math.max(maxConcurrent, activeWrites);
      saved.push(raw);
      resolvers.push(() => {
        activeWrites -= 1;
        resolve();
      });
    }), {
      cls: "feuillets-properties-value",
      placeholder: "—",
      onAfterValidate: () => { validatedCount += 1; },
    });

    const trigger = findFirst(row, (el) => el.classes.has("feuillets-document-date-trigger"));
    await trigger.dispatch("click");
    const pop = findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover"));
    const dateInput = findFirst(pop, (el) => el.tag === "input" && el.type === "date");
    const timeInput = findFirst(pop, (el) => el.tag === "input" && el.type === "time");

    // 3 changements rapides pendant qu'une écriture est en cours : coalescés et strictement sérialisés
    dateInput.value = "2026-10-03";
    await dateInput.dispatch("change");
    timeInput.value = "09:00";
    await timeInput.dispatch("change");
    timeInput.value = "14:30";
    await timeInput.dispatch("change");

    assert.equal(maxConcurrent, 1, "aucune écriture YAML concurrente");
    assert.deepEqual(saved, ["2026-10-03"], "les changements intermédiaires attendent la fin de l'écriture en vol");
    resolvers.shift()();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(saved, ["2026-10-03", "2026-10-03 14:30"], "seule la dernière valeur (14:30) est écrite");
    resolvers.shift()();
    await Promise.resolve();

    // Échap annule et restaure la valeur initiale de session
    await pop.dispatch("keydown", { key: "Escape" });
    resolvers.shift()();
    await Promise.resolve();
    assert.deepEqual(saved, ["2026-10-03", "2026-10-03 14:30", "2026-09-15"]);
    assert.equal(findFirst(row, (el) => el.tag === "input" && el.type === "text").value, "15 septembre 2026");
    assert.equal(validatedCount, 0, "Échap ne déclenche pas onAfterValidate");

    // Nettoyage explicite d'un popover orphelin lors d'un rerender forcé
    await trigger.dispatch("click");
    assert.ok(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")));
    closeDocumentDatePopoversIn(doc.body);
    assert.equal(findFirst(doc.body, (el) => el.classes.has("feuillets-document-date-popover")), undefined);
  } finally {
    setLocale(previous);
  }
});

test("Cohérence frontmatter — fmOf reflète immédiatement l'effacement et la modification même si metadataCache est en retard", async () => {
  const file = new TFile("Projet/Manuscrit/scene.md");
  let cachedMetadata = { frontmatter: { date: "2026-09-15", title: "Scène 1" } };
  const diskFrontmatter = { ...cachedMetadata.frontmatter };
  let active = 0;
  let maxActive = 0;

  const app = {
    metadataCache: {
      getFileCache: () => cachedMetadata,
    },
    fileManager: {
      processFrontMatter: async (_f, updater) => {
        active += 1;
        maxActive = Math.max(maxActive, active);
        await Promise.resolve();
        updater(diskFrontmatter);
        active -= 1;
      },
    },
  };
  const settings = { projectFolder: "Projet/Manuscrit", projectMeta: {} };

  // Effacement : metadataCache reste temporairement périmé, mais fmOf voit déjà l'absence de date
  await writeLogicalFrontmatterField(app, settings, file, "date", "");
  assert.equal("date" in diskFrontmatter, false);
  assert.equal(fmOf(app, file, settings).date, undefined, "fmOf reflète immédiatement la suppression avant le réindexage");

  // Écritures concurrentes sérialisées sur le même fichier
  await Promise.all([
    writeLogicalFrontmatterField(app, settings, file, "date", "2026-11-11"),
    writeLogicalFrontmatterField(app, settings, file, "date", "2026-11-12"),
  ]);
  assert.equal(maxActive, 1, "processFrontMatter strictement sérialisé par fichier");
  assert.equal(fmOf(app, file, settings).date, "2026-11-12");

  // Dès que metadataCache publie un nouveau cache, le patch temporaire est automatiquement évincé
  cachedMetadata = { frontmatter: { date: "2026-12-01", title: "Scène 1" } };
  assert.equal(fmOf(app, file, settings).date, "2026-12-01");
});
