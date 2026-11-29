import test from "node:test";
import assert from "node:assert/strict";
import { TFile, TFolder } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { BoardView } from "../src/views/board-view.js";
import { remapFeuilletsPathReferences } from "../src/carnet/core/path-reference-maintenance.js";
import { builtinLabelDefaults, builtinLabelKey, canonicalLabelValue, labelFilterOptions, builtinStatusDefaults, canonicalStatusValue, statusFilterOptions } from "../src/services/project-taxonomy.js";
import { translate } from "../src/i18n/index.js";
import {
  bindProjectSheetFilters, filterNameKey, migrateLegacySheetFilters, missingSheetFilterValues,
  normalizeSheetFilters, projectSheetFilterState, sameSheetFilters,
} from "../src/services/sheet-filters.js";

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
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  plugin.settings.projectFolder = "Roman";
  const data = new Map([
    [historical, { labels: ["Bleu", "Blue", "blue"], status: "draft", pov: "Deli" }],
    [modern, { label: "blue", status: "draft", pov: "Deli" }],
    [custom, { label: "Bleu marine", status: "draft", pov: "Deli" }],
  ]);
  const app = { vault: { getAbstractFileByPath: () => null }, metadataCache: { getFileCache: (file) => ({ frontmatter: data.get(file) }) } };
  plugin.app = app;
  const board = new BoardView({ app }, plugin);
  const filters = bindProjectSheetFilters(plugin.settings, () => "Roman", "board", async () => {});
  await filters.update({ label: "blue", status: "draft", pov: "Deli" });
  await filters.save([{ name: "Deli", criteria: filters.read().active }]);
  assert.deepEqual(plugin.labelsOf(historical), ["blue"]);
  assert.deepEqual(data.get(historical).labels, ["Bleu", "Blue", "blue"]);
  assert.equal(board.passesFilter(historical), true);
  assert.equal(board.passesFilter(modern), true);
  assert.equal(board.passesFilter(custom), false);
  data.get(historical).pov = "Mara";
  assert.equal(board.passesFilter(historical), false);
  assert.equal(filters.read().saved[0].criteria.pov, "Deli");
});

test("la migration affecte le projet actif, puis les vues et projets persistent séparément après déplacement", async () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.projectFolder = "Roman/Manuscrit";
  settings.labelFilter = "Blue";
  settings.povFilter = "Sans POV";
  settings.binderStatusFilter = "Sans statut";
  assert.equal(migrateLegacySheetFilters(settings, settings.projectFolder, builtinLabelDefaults), true);
  assert.equal(migrateLegacySheetFilters(settings, settings.projectFolder, builtinLabelDefaults), false);
  const binder = bindProjectSheetFilters(settings, () => settings.projectFolder, "binder", async () => {});
  const board = bindProjectSheetFilters(settings, () => settings.projectFolder, "board", async () => {});
  assert.equal(binder.read().active.status, "none");
  assert.deepEqual([board.read().active.status, board.read().active.label, board.read().active.pov], ["all", "blue", "none"]);
  await binder.update({ search: "insécable", searchContent: false, progress: "under" });
  await binder.save([{ name: "À revoir", criteria: binder.read().active }]);
  const arcs = bindProjectSheetFilters(settings, () => settings.projectFolder, "arcs", async () => {});
  await arcs.update({ arcCharacter: "Deli", arcThread: "Fuite" });
  assert.equal(board.read().active.arcThread, "");
  assert.equal(projectSheetFilterState(settings, "Autre", "board").active.label, "all");
  assert.equal(projectSheetFilterState(settings, "Autre", "binder").saved.length, 0);
  remapFeuilletsPathReferences(settings, "Roman", "Archive/Roman");
  const reloaded = JSON.parse(JSON.stringify(settings));
  assert.equal(projectSheetFilterState(reloaded, "Archive/Roman/Manuscrit", "binder").saved[0].criteria.search, "insécable");
  assert.equal(projectSheetFilterState(reloaded, "Archive/Roman/Manuscrit", "arcs").active.arcThread, "Fuite");
  assert.equal(projectSheetFilterState(reloaded, "Roman/Manuscrit", "binder").saved.length, 0);
});

test("l’égalité des critères, les noms et les valeurs manquantes suivent les règles du menu", () => {
  const empty = normalizeSheetFilters("binder");
  assert.equal(sameSheetFilters("binder", empty, { ...empty, searchContent: false }), true);
  assert.equal(sameSheetFilters("binder", { ...empty, search: "passage" }, { ...empty, search: "passage", searchContent: false }), false);
  assert.equal(filterNameKey("  Épreuve "), filterNameKey("e\u0301PREUVE"));
  const criteria = normalizeSheetFilters("board", { label: "blue", status: "none", pov: "Deli", tag: "#ESS" });
  const options = { label: new Map([["blue", "Bleu"]]), pov: new Map(), tag: new Map([["essai", "Essai"]]) };
  assert.deepEqual(missingSheetFilterValues(criteria, options), ["Deli"]);
  const arcs = normalizeSheetFilters("arcs", { arcThread: "Fuite" });
  assert.deepEqual(missingSheetFilterValues(arcs, { arcThread: new Map() }), ["Fuite"]);
  assert.equal(criteria.pov, "Deli");
});

test("les graphies historiques du statut restent filtrables avec le même critère, sans modifier le YAML", async () => {
  const folder = new TFolder("Roman");
  const local = new TFolder("Roman/Partie");
  const files = ["draft", "Brouillon", "Draft", "brouillon", "Brouillon", "À corriger", ""].map((_, index) => {
    const parent = index >= 4 ? local : folder;
    const file = new TFile(`${parent.path}/${index}.md`);
    file.parent = parent;
    return file;
  });
  const statuses = ["draft", "Brouillon", "Draft", "brouillon", "Brouillon", "À corriger", ""];
  const metadata = new Map(files.map((file, index) => [file, { status: statuses[index], date: "15 September 2026" }]));
  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.settings = structuredClone(DEFAULT_SETTINGS);
  plugin.settings.projectFolder = folder.path;
  plugin.settings.projectMeta[folder.path] = { folderWorkspaces: {
    Partie: { version: 1, statuses: [...builtinStatusDefaults(), { name: "Brouillon", color: "#123456" }] },
  } };
  const folders = new Map([[folder.path, folder], [local.path, local]]);
  const app = {
    vault: { getAbstractFileByPath: (path) => folders.get(path) ?? null },
    metadataCache: { getFileCache: (file) => ({ frontmatter: metadata.get(file) }) },
  };
  plugin.app = app;
  const board = new BoardView({ app }, plugin);
  const filters = bindProjectSheetFilters(plugin.settings, () => folder.path, "board", async () => {});
  await filters.update({ status: "Draft", date: { kind: "custom", from: "15 septembre 2026", to: "2026-09-15" } });
  assert.deepEqual(files.filter(file => board.passesFilter(file)), files.slice(0, 4));
  await filters.update({ status: "Brouillon" });
  assert.deepEqual(files.filter(file => board.passesFilter(file)), [files[4]]);
  await filters.update({ status: "none" });
  assert.deepEqual(files.filter(file => board.passesFilter(file)), [files[6]]);
  assert.deepEqual([...metadata.values()].map(value => value.status), statuses);
});

test("le menu des statuts fusionne les alias français et anglais et distingue un homonyme personnalisé", () => {
  const palette = builtinStatusDefaults();
  const metadata = ["draft", "Brouillon", "Draft", "brouillon", "idea", "Idée", "Complete", "Terminé"];
  const observed = metadata.map(value => canonicalStatusValue(value, palette));
  const options = statusFilterOptions(palette, observed, "fr");
  assert.equal(options.size, 5);
  assert.equal(options.get("draft"), "Brouillon");
  assert.deepEqual(missingSheetFilterValues(normalizeSheetFilters("board", { status: "Draft" }), { status: options }), []);
  const custom = { name: "Brouillon", color: "#123456" };
  assert.equal(canonicalStatusValue("Brouillon", [...palette, custom]), "Brouillon");
  assert.equal(canonicalStatusValue("Draft", [...palette, custom]), "draft");
  const withCustom = statusFilterOptions([...palette, custom], observed, "fr");
  assert.equal(withCustom.get("Brouillon"), "Brouillon (personnalisé)");
  assert.equal(withCustom.get("draft"), "Brouillon");
});
