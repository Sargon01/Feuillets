import test from "node:test";
import assert from "node:assert/strict";
import { TFile } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { BoardView } from "../src/views/board-view.js";
import { builtinLabelDefaults, builtinLabelKey, canonicalLabelValue, labelFilterOptions } from "../src/services/project-taxonomy.js";
import { translate } from "../src/i18n/index.js";
test("les six labels français et anglais historiques partagent leur identifiant et leur option", () => {
  const palette = builtinLabelDefaults();
  const metadata = palette.flatMap(({ id }) => [id, translate("fr", builtinLabelKey(id)), translate("en", builtinLabelKey(id))]);
  const resolved = metadata.map((value) => canonicalLabelValue(value, palette));
  const options = labelFilterOptions(palette, resolved, "fr");
  assert.equal(options.size, 6);
  for (const [{ id }, index] of palette.map((entry, index) => [entry, index])) {
    assert.deepEqual(resolved.slice(3 * index, 3 * index + 3), [id, id, id]);
    assert.equal(options.get(id), translate("fr", builtinLabelKey(id)));
  }
});

test("un label personnalisé homonyme garde sa propre identité et sa couleur", () => {
  const palette = [...builtinLabelDefaults(), { name: "Bleu", color: "#123456" }, { name: "Bleu marine", color: "#789abc" }];
  assert.equal(canonicalLabelValue("Bleu", palette), "Bleu");
  assert.equal(canonicalLabelValue("Blue", palette), "blue");
  const options = labelFilterOptions(palette, ["Bleu", "blue"], "fr");
  assert.equal(options.get("blue"), "Bleu");
  assert.equal(options.get("Bleu"), "Bleu (personnalisé)");
  assert.equal(options.get("Bleu marine"), "Bleu marine");
});

test("le Tableau filtre les anciens labels YAML et réévalue les critères quand les métadonnées changent", async () => {
  const historical = new TFile("Roman/Alpha.md");
  const modern = new TFile("Roman/Beta.md");
  const custom = new TFile("Roman/Gamma.md");
  const plugin = Object.create(FeuilletsPlugin.prototype);
  const data = new Map([
    [historical, { labels: ["Bleu", "Blue", "blue"], status: "draft", pov: "Deli" }],
    [modern, { label: "blue", status: "draft", pov: "Deli" }],
    [custom, { label: "Bleu marine", status: "draft", pov: "Deli" }],
  ]);
  const app = { vault: { getAbstractFileByPath: () => null }, metadataCache: { getFileCache: (file) => ({ frontmatter: data.get(file) }) } };
  plugin.app = app;
  plugin.loadData = async () => ({ projectFolder: "Roman", labelFilter: "Bleu", statusFilter: "draft", povFilter: "Deli" });
  plugin.saveData = async () => {};
  await plugin.loadSettings();
  assert.equal(plugin.settings.labelFilter, "blue");
  const board = new BoardView({ app }, plugin);
  assert.deepEqual(plugin.labelsOf(historical), ["blue"]);
  assert.deepEqual(data.get(historical).labels, ["Bleu", "Blue", "blue"]);
  assert.equal(board.passesFilter(historical), true);
  assert.equal(board.passesFilter(modern), true);
  assert.equal(board.passesFilter(custom), false);
  data.get(historical).pov = "Mara";
  assert.equal(board.passesFilter(historical), false);
});
