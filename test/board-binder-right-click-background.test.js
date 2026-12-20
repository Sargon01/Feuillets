import test from "node:test";
import assert from "node:assert/strict";
import { Menu, TFolder } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { FeuilletsView } from "../src/views/feuillets-view.js";
import { BoardView } from "../src/views/board-view.js";
import { VIEW_BOARD, BOARD_MODES } from "../src/constants.js";
import { t } from "../src/i18n/index.js";

class FakeElement {
  constructor() {
    this.children = [];
    this.classes = new Set();
    this.style = { _props: {}, setProperty() {} };
  }
  createEl(tag) { const el = new FakeElement(); el.tag = tag; this.children.push(el); return el; }
  createDiv() { return this.createEl("div"); }
  createSpan() { return this.createEl("span"); }
  addClass(c) { this.classes.add(c); return this; }
  setAttr() {}
  empty() { this.children = []; }
  querySelector() { return null; }
}

/* §15.F — clic droit du bouton « Carte » : UN menu des 4 modes, ordre
   BOARD_MODES, chacun ouvrant le Board en arrière-plan via
   openBoardModeInBackground — jamais activateBoard, jamais le menu partagé
   des Cartes. */
test("§15.F — le clic droit du bouton Carte propose les 4 modes en arrière-plan", () => {
  const opened = [];
  const plugin = { openBoardModeInBackground: async (mode) => { opened.push(mode); } };
  const view = new FeuilletsView({ app: { workspace: {} }, contentEl: new FakeElement() }, plugin);

  view.showBoardModesMenu({});

  const menu = Menu.lastShown;
  const items = menu.items.filter((i) => !i.separator);
  assert.deepEqual(
    items.map((i) => i.title),
    BOARD_MODES.map(([k]) => t(`board.mode.${k}`)),
    "les 4 modes, dans l'ordre BOARD_MODES, libellés i18n"
  );
  for (const [i] of BOARD_MODES.entries()) {
    items[i].callback();
  }
  assert.deepEqual(opened, BOARD_MODES.map(([k]) => k), "chaque entrée ouvre le mode attendu en arrière-plan");
});

function boardWorkspace(modes = [], outside = false) {
  const rootSplit = {};
  const anchor = { getRoot: () => outside ? {} : rootSplit };
  const makeLeaf = (mode) => ({
    state: { type: VIEW_BOARD, state: { mode } },
    getViewState() { return this.state; },
    async setViewState(state) { this.state = state; },
  });
  const leaves = modes.map(makeLeaf);
  const reveals = [];
  const plugin = new FeuilletsPlugin({
    workspace: {
      rootSplit,
      getMostRecentLeaf: () => anchor,
      getLeavesOfType: () => leaves,
      getLeaf(kind) {
        assert.equal(kind, "tab");
        const leaf = makeLeaf(undefined);
        leaves.push(leaf);
        return leaf;
      },
      revealLeaf: (leaf) => reveals.push(leaf),
    },
  }, {});
  return { plugin, leaves, reveals, anchor };
}

test("Les raccourcis Cartes et Plan ouvrent des onglets distincts puis les réutilisent", async () => {
  const { plugin, leaves, reveals } = boardWorkspace();
  await plugin.activateBoard("board");
  await Promise.all([plugin.activateBoard("outline"), plugin.activateBoard("outline")]);
  await plugin.activateBoard("board");

  assert.deepEqual(leaves.map((leaf) => leaf.state.state.mode), ["board", "outline"]);
  assert.deepEqual(reveals, [leaves[0], leaves[1], leaves[1], leaves[0]]);
  assert.equal(plugin.openingBoardTabs.size, 0);
});

test("Le menu ouvre chaque mode manquant en arrière-plan et préserve les modes existants", async () => {
  const { plugin, leaves, reveals, anchor } = boardWorkspace(["board", "outline"]);
  await plugin.openBoardModeInBackground("outline");
  await plugin.openBoardModeInBackground("arcs");
  await plugin.openBoardModeInBackground("timeline");

  assert.deepEqual(leaves.map((leaf) => leaf.state.state.mode), ["board", "outline", "arcs", "timeline"]);
  assert.deepEqual(reveals, [leaves[2], anchor, leaves[3], anchor]);
});

test("Le menu ne révèle pas une leaf d'origine extérieure au split central", async () => {
  const { plugin, leaves, reveals } = boardWorkspace([], true);
  await plugin.openBoardModeInBackground("outline");
  assert.deepEqual(reveals, [leaves[0]]);
});

test("Cartes réutilise un onglet dont le Plan masqué affiche réellement Cartes", async () => {
  const { plugin, leaves, reveals } = boardWorkspace(["outline"]);
  const leaf = leaves[0];
  leaf.view = new BoardView({ app: plugin.app, contentEl: new FakeElement() }, plugin);
  leaf.view.getDisplayedBoardMode = () => "board";
  assert.equal(plugin.findBoardTab("outline"), undefined);
  await plugin.activateBoard("board");
  assert.deepEqual(reveals, [leaf]);
  assert.equal(leaves.length, 1);
  assert.deepEqual(leaf.getViewState().state, { mode: "outline" });
});

/* §15.G — setBoardMode : persiste la préférence dans la méta du projet quand
   le projet existe, toujours dans le réglage global, et re-rend la vue. */
test("§15.G — setBoardMode persiste (méta projet + réglage global) et re-rend", () => {
  const root = new TFolder("Projet/Manuscrit");
  const saved = [];
  const settings = { projectFolder: root.path, projectMeta: {}, boardMode: "board" };
  const plugin = {
    settings,
    getProjectFolder: () => root,
    saveSettings: async () => { saved.push(true); },
    fmOf: () => ({}),
  };
  const board = new BoardView({ app: { vault: { getAbstractFileByPath: () => null } }, contentEl: new FakeElement() }, plugin);
  let rendered = 0;
  board.render = async () => { rendered++; };

  board.setBoardMode("timeline");

  assert.deepEqual(board.getState(), { mode: "timeline" });
  assert.equal(settings.projectMeta[root.path].boardMode, "timeline", "la méta du projet est écrite");
  assert.equal(settings.boardMode, "timeline", "le réglage global est toujours écrit");
  assert.equal(saved.length, 1, "les réglages sont sauvegardés");
  assert.equal(rendered, 1, "la vue est re-rendue");
});

/* §15.G — setBoardMode sans projet : seule la préférence globale est écrite,
   jamais une méta fantôme. */
test("§15.G — setBoardMode sans projet : réglage global seul, pas de méta créée", () => {
  const settings = { projectMeta: {}, boardMode: "board" };
  const plugin = {
    settings,
    getProjectFolder: () => null,
    saveSettings: async () => {},
    fmOf: () => ({}),
  };
  const board = new BoardView({ app: { vault: { getAbstractFileByPath: () => null } }, contentEl: new FakeElement() }, plugin);
  board.render = async () => {};

  board.setBoardMode("outline");

  assert.equal(settings.boardMode, "outline");
  assert.deepEqual(settings.projectMeta, {}, "aucune méta créée sans projet");
});
