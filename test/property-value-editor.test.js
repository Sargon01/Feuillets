import test from "node:test";
import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";
import { Notice, TFile } from "obsidian";
import { writePhysicalFrontmatterField } from "../src/services/frontmatter.js";
import { renderPropertyValue } from "../src/ui/property-value-editor.js";
import { NotesView } from "../src/views/notes-view.js";
import { PropertiesView } from "../src/views/properties-view.js";

class Element {
  children = [];
  events = new Map();
  value = "";
  validity = { valid: true };

  constructor(options = {}) {
    this.options = options;
    this.attributes = { ...options.attr };
  }

  createEl(_tag, options) {
    const child = new Element(options);
    child.parent = this;
    this.children.push(child);
    return child;
  }

  createDiv(options) { return this.createEl("div", options); }
  createSpan(options) { return this.createEl("span", options); }
  addClass() {}
  setAttr(key, value) { this.attributes[key] = value; }
  setText(text) { this.options.text = text; }
  focus() {}
  blur() {}
  addEventListener(name, callback) { this.events.set(name, callback); }
  trigger(name, event = {}) { this.events.get(name)?.({ preventDefault() {}, ...event }); }
  insertBefore(child, before) {
    child.remove();
    this.children.splice(this.children.indexOf(before), 0, child);
  }
  remove() { this.parent.children.splice(this.parent.children.indexOf(this), 1); }
  querySelectorAll(selector) { return this.children.filter(child => child.options.cls === selector.slice(1)); }
}

function fixture(frontmatter) {
  const file = new TFile("Projet/Feuillet.md");
  const cached = { frontmatter: structuredClone(frontmatter) };
  const app = {
    metadataCache: { getFileCache: () => cached },
    fileManager: {
      processFrontMatter(_file, mutate) {
        return Promise.resolve().then(() => mutate(frontmatter));
      },
    },
  };
  return { app, file };
}

test("les ajouts depuis trois panneaux rendus avant une autre écriture conservent chaque élément", async () => {
  const fm = { Liste: ["origine"], Autre: false };
  const { app, file } = fixture(fm);
  const plan = new Element();
  renderPropertyValue(plan, "Liste", [...fm.Liste], "list", (edit) =>
    writePhysicalFrontmatterField(app, file, "Liste", edit), true);
  const notes = new Element();
  NotesView.prototype.renderPropertyRow.call({ app, plugin: {} }, notes, file, "Liste", [...fm.Liste]);
  const properties = new Element();
  PropertiesView.prototype.renderPropertyRow.call({ app, plugin: {} }, properties, file, "Liste", [...fm.Liste]);
  // The actual disk state advanced while all three panels still display their old value.
  fm.Liste.push("Markdown");
  for (const [view, name] of [[plan, "Plan"], [notes.children[0], "Feuillet"], [properties.children[0], "Propriétés"]]) {
    const input = view.children.find(child => child.options.cls === "feuillets-tags feuillets-properties-list-editor")
      .children.find(child => child.options.cls === "feuillets-tags-input");
    input.value = name;
    input.trigger("keydown", { key: "Enter" });
  }
  await setImmediate();
  assert.deepEqual(fm, { Liste: ["origine", "Markdown", "Plan", "Feuillet", "Propriétés"], Autre: false });
});

test("le retrait d’une valeur conserve les ajouts et l’objet YAML déplacés depuis le rendu", async () => {
  const fm = { Liste: ["a", { clé: ["b"] }, "c"] };
  const { app, file } = fixture(fm);
  const plan = new Element();
  renderPropertyValue(plan, "Liste", structuredClone(fm.Liste), "list",
    (edit) => writePhysicalFrontmatterField(app, file, "Liste", edit), true);
  const [list] = plan.children;
  const complex = list.children.find((child) => child.options.text === '{"clé":["b"]}');
  assert.ok(complex);
  assert.equal(complex.events.has("click"), false);
  fm.Liste.unshift("Markdown");
  list.children.find(child => child.options.text === "c").trigger("click");
  await setImmediate();
  assert.deepEqual(fm.Liste, ["Markdown", "a", { clé: ["b"] }]);
});

test("une modification concurrente du même champ est signalée sans écraser le YAML", async () => {
  const fm = { Texte: "origine" };
  const { app, file } = fixture(fm);
  const plan = new Element();
  renderPropertyValue(plan, "Texte", fm.Texte, "text",
    (edit) => writePhysicalFrontmatterField(app, file, "Texte", edit), true);
  fm.Texte = "Markdown";
  plan.children[0].value = "Plan";
  const notices = [];
  Notice.onCreate = (message) => notices.push(message);
  try {
    plan.children[0].trigger("change");
    await setImmediate();
  } finally { Notice.onCreate = null; }
  assert.equal(fm.Texte, "Markdown");
  assert.equal(plan.children[0].value, "Plan");
  assert.equal(notices.length, 1);
});

test("la valeur vide reste présente, avec un état distinct de zéro, false et absence", async () => {
  const fm = { Texte: "origine", Nombre: 0, Actif: false, Liste: ["a"] };
  const { app, file } = fixture(fm);
  const cell = (key, type) => {
    const parent = new Element();
    renderPropertyValue(parent, key, fm[key], type, (edit) => writePhysicalFrontmatterField(app, file, key, edit), true);
    return parent;
  };
  const text = cell("Texte", "text");
  const number = cell("Nombre", "number");
  const checkbox = cell("Actif", "checkbox");
  const missing = cell("Manquante", "checkbox");
  const list = cell("Liste", "list");
  assert.equal(missing.attributes["data-property-state"], "missing");
  assert.equal(missing.children[0].indeterminate, true);
  assert.equal(number.children[0].value, "0");
  assert.equal(checkbox.children[0].indeterminate, false);
  assert.equal(checkbox.children[0].checked, false);
  text.children[0].value = "";
  text.children[0].trigger("change");
  list.children[0].children.find(child => child.options.text === "a").trigger("click");
  await setImmediate();
  assert.equal(text.attributes["data-property-state"], "empty");
  assert.equal(list.attributes["data-property-state"], "empty");
  assert.equal(fm.Texte, "");
  assert.deepEqual(fm.Liste, []);
  assert.equal(Object.hasOwn(fm, "Manquante"), false);
});
