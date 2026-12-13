import test from "node:test";
import assert from "node:assert/strict";
import { languageStub, TFolder } from "obsidian";
import { en } from "../src/i18n/en.js";
import { fr } from "../src/i18n/fr.js";
import { es } from "../src/i18n/es.js";
import { de } from "../src/i18n/de.js";
import { ptBR } from "../src/i18n/pt-br.js";
import { tr } from "../src/i18n/tr.js";
import { detectLocale, getLocale, setLocale, translate } from "../src/i18n/index.js";
import { projectCreationNames } from "../src/i18n/project-creation.js";
import { createMinimalProject, ensureCanonicalProjectBase } from "../src/services/project-files.js";
import { detectProjectStructureLocale, resourcesFolderPath } from "../src/services/folder-structure.js";
import { DEFAULT_SETTINGS } from "../src/default-settings.js";
import { createFakeVault } from "./helpers/fake-vault.js";

test("Spanish and German dictionaries preserve all keys and interpolation parameters", () => {
  const keys = Object.keys(en).sort();
  const parameters = value => [...new Set(value.match(/\{[a-zA-Z_][\w]*\}/g) || [])].sort();
  assert.deepEqual(Object.keys(fr).sort(), keys);
  for (const dictionary of [es, de, ptBR, tr]) {
    assert.deepEqual(Object.keys(dictionary).sort(), keys);
    for (const key of keys) assert.deepEqual(parameters(dictionary[key]), parameters(en[key]), key);
  }
});

test("manual and automatic selection and English fallback", () => {
  const previous = getLocale(), previousLanguage = languageStub.value;
  try {
    for (const locale of ["es", "de", "pt-br", "tr"]) {
      setLocale(locale);
      assert.equal(getLocale(), locale);
      languageStub.value = locale + "-ES";
      assert.equal(detectLocale({ language: "auto" }), locale);
      assert.equal(detectLocale({ language: locale }), locale);
    }
    languageStub.value = "it";
    assert.equal(detectLocale(), "en");
    setLocale("it");
    assert.equal(getLocale(), "en");
  } finally {
    languageStub.value = previousLanguage;
    setLocale(previous);
  }
});

test("German plural forms follow each count without mutating parameters", () => {
  const singular = { count: "1", files: "1", s1: "", s2: "" };
  const plural = { count: "2", files: "3", s1: "s", s2: "s" };
  assert.match(translate("de", "searchReplace.undoSummary", singular), /Ersetzung/);
  assert.match(translate("de", "searchReplace.undoSummary", plural), /Ersetzungen/);
  assert.equal(plural.s1, "s");
});

for (const locale of ["es", "de", "pt-br", "tr"]) {
  test(`project created in ${locale} keeps its paths after changing interface language`, async t => {
    const previous = getLocale();
    t.after(() => setLocale(previous));
    setLocale(locale);
    const { vault, files } = createFakeVault([]);
    const app = { vault };
    const settings = { ...DEFAULT_SETTINGS, orders: {}, folderPositions: {}, projectMeta: {} };
    const result = await createMinimalProject(app, settings, { name: "Test", type: "fiction" });
    settings.projectFolder = result.manuscritPath;
    const root = vault.getAbstractFileByPath(result.manuscritPath);
    assert.ok(root instanceof TFolder);
    const names = projectCreationNames(locale);
    setLocale("en");
    assert.equal(detectProjectStructureLocale(app, root, "en"), locale);
    assert.equal(resourcesFolderPath(app, root, "en"), `Test/_Feuillets/${names.auxiliary.resources}`);
    const before = [...files.keys()].sort();
    await ensureCanonicalProjectBase(app, root, undefined, "en");
    assert.deepEqual([...files.keys()].sort(), before);
  });
}

test("Portuguese and Turkish plural parameters and regional detection", () => {
  const previous = languageStub.value;
  try {
    languageStub.value = "pt-BR";
    assert.equal(detectLocale(), "pt-br");
    languageStub.value = "pt-PT";
    assert.equal(detectLocale(), "en");
    assert.ok(translate("pt-br", "searchReplace.undoSummary", { count: "2", files: "2", s1: "s", s2: "s" }).includes("substituições"));
    assert.ok(!translate("tr", "journal.compileSuccess", { count: "2", s: "s" }).includes("{s}"));
  } finally {
    languageStub.value = previous;
  }
});
