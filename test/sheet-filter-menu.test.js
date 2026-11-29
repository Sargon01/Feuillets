import test from "node:test";
import assert from "node:assert/strict";
import { Menu, Platform } from "obsidian";
import { normalizeSheetFilters } from "../src/services/sheet-filters.js";
import { addDateFilterMenu, addFilterValues, addSheetFilterActions, addSheetFilterMenu, filterValues } from "../src/ui/sheet-filter-menu.js";

test("les valeurs et les filtres enregistrés restent dans les sous-menus Obsidian", async () => {
  const menu = new Menu();
  const origin = { clientX: 60, clientY: 100 };
  const active = normalizeSheetFilters("board", { status: "draft", date: { kind: "today" } });
  const picks = [];
  const context = {
    app: {},
    scope: "board",
    read: () => ({ active, saved: [{ name: "Brouillons du jour", criteria: { ...active, status: "Draft" } }] }),
    save: async () => {},
    apply: async (criteria) => picks.push(criteria),
    options: { status: new Map([["draft", "Brouillon"]]) },
    statusValue: (value) => value === "Draft" ? "draft" : value,
  };
  addSheetFilterMenu(menu, origin, context);
  addFilterValues(menu, origin, "Statut", filterValues(context.options.status, "binder.filter.noStatus"), active.status,
    async (status) => picks.push(status));
  addDateFilterMenu(menu, context.app, origin, active.date, async (date) => picks.push(date));
  addSheetFilterActions(menu, context);

  assert.deepEqual(menu.items.map(item => item.title), [
    "Filtres enregistrés · Brouillons du jour", "Statut · Brouillon", "Date · Aujourd’hui",
    "Enregistrer les filtres actuels…", "Gérer les filtres enregistrés…",
  ]);
  assert.ok(menu.items[0].submenu.items[0].checked);
  assert.ok(menu.items[1].submenu.items.find(item => item.title === "Brouillon").checked);
  assert.ok(menu.items[2].submenu.items.find(item => item.title === "Aujourd’hui").checked);
  assert.ok(menu.items[2].submenu.items.some(item => item.title === "Période personnalisée…"));
  await menu.items[0].submenu.items[0].click();
  await menu.items[1].submenu.items.find(item => item.title === "Sans statut").click();
  await menu.items[2].submenu.items.find(item => item.title === "Demain").click();
  assert.deepEqual(picks, [{ ...active, status: "Draft" }, "none", { kind: "tomorrow" }]);
});

test("sur mobile et sans API native, la catégorie ouvre ses choix au toucher", async () => {
  const origin = { clientX: 30, clientY: 40 };
  const cases = [{ mobile: true, disableSubmenus: false }, { mobile: false, disableSubmenus: true }];
  for (const { mobile, disableSubmenus } of cases) {
    const previous = { mobile: Platform.isMobile, submenus: Menu.disableSubmenus };
    Platform.isMobile = mobile;
    Menu.disableSubmenus = disableSubmenus;
    try {
      const menu = new Menu();
      const picks = [];
      addFilterValues(menu, origin, "Fil", filterValues(new Map([["none", "none"], ["Trace", "Trace"]]), undefined, ""),
        "Trace", async (value) => picks.push(value), "");
      assert.equal(menu.items.length, 1);
      assert.equal(menu.items[0].title, "Fil · Trace");
      assert.equal(menu.items[0].submenu, undefined);
      await menu.items[0].click();
      assert.equal(Menu.lastShown.event, origin);
      assert.ok(Menu.lastShown.items.find(item => item.title === "Trace").checked);
      await Menu.lastShown.items.find(item => item.title === "none").click();
      assert.deepEqual(picks, ["none"]);
    } finally {
      Platform.isMobile = previous.mobile;
      Menu.disableSubmenus = previous.submenus;
    }
  }
});
