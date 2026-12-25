import assert from "node:assert/strict";
import test from "node:test";
import { Notice } from "obsidian";
import FeuilletsPlugin from "../src/main.js";
import { VIEW_SIDEBAR_FEUILLETS } from "../src/constants.js";
import { t } from "../src/i18n/index.js";

function createSidebarPlugin({ hiddenPanels = [], deferred = false } = {}) {
  const notices = [];
  const events = [];
  const sidebarView = {
    activeTab: "notes",
    async render() {
      events.push(["render", this.activeTab]);
    },
  };
  const deferredView = {};
  const existingLeaf = {
    isDeferred: deferred,
    view: deferred ? deferredView : sidebarView,
    async loadIfDeferred() {
      events.push(["loadIfDeferred"]);
      this.isDeferred = false;
      this.view = sidebarView;
    },
  };
  let leaves = [];
  const created = [];
  const workspace = {
    getLeavesOfType(type) {
      return type === VIEW_SIDEBAR_FEUILLETS ? leaves : [];
    },
    getRightLeaf() {
      return {
        isDeferred: false,
        view: sidebarView,
        async setViewState(state) {
          created.push(state);
          leaves = [this];
        },
      };
    },
    revealLeaf(leaf) {
      events.push(["reveal", leaf === existingLeaf ? "existing" : "created"]);
    },
  };
  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.app = { workspace };
  plugin.settings = { hiddenPanels: [...hiddenPanels] };
  return {
    plugin,
    sidebarView,
    existingLeaf,
    events,
    created,
    notices,
    attachExistingLeaf() { leaves = [existingLeaf]; },
  };
}

test("open-progression routes to stats while open-journal stays on journal and open-project/open-export stay compatible aliases", async () => {
  const commands = [];
  const sidebarCalls = [];
  const editionCalls = [];
  const plugin = Object.create(FeuilletsPlugin.prototype);
  plugin.addCommand = (command) => commands.push(command);
  plugin.activateSidebarView = async (tabId) => { sidebarCalls.push(tabId); };
  plugin.activateEditionPage = async (page) => { editionCalls.push(page); };

  plugin.registerCoreCommands();

  const progressionCmd = commands.find((cmd) => cmd.id === "open-progression");
  const journalCmd = commands.find((cmd) => cmd.id === "open-journal");
  const projectCmd = commands.find((cmd) => cmd.id === "open-project");
  const exportCmd = commands.find((cmd) => cmd.id === "open-export");

  assert.ok(progressionCmd, "historical open-progression command ID must remain registered");
  assert.ok(journalCmd, "historical open-journal command ID must remain registered");
  assert.ok(projectCmd, "historical open-project command ID must remain registered");
  assert.ok(exportCmd, "historical open-export command ID must remain registered");

  progressionCmd.callback();
  journalCmd.callback();
  projectCmd.callback();
  exportCmd.callback();
  await new Promise((resolve) => setTimeout(resolve, 0));

  assert.deepEqual(sidebarCalls, ["stats", "journal"]);
  assert.deepEqual(editionCalls, ["home", "home"]);
});

test("activateSidebarView respects hiddenPanels for stats and legacy analyse without opening or revealing the sidebar", async () => {
  const prevOnCreate = Notice.onCreate;
  const notices = [];
  Notice.onCreate = (message) => { notices.push(message); };
  try {
    for (const hiddenKey of ["stats", "analyse"]) {
      for (const requestedTab of ["stats", "analyse"]) {
        notices.length = 0;
        const ctx = createSidebarPlugin({ hiddenPanels: [hiddenKey] });
        await ctx.plugin.activateSidebarView(requestedTab);

        assert.deepEqual(notices, [t("sidebar.notice.tabHidden")], `hiddenPanels=[${hiddenKey}], tab=${requestedTab}`);
        assert.deepEqual(ctx.created, [], `must not create sidebar leaf when ${hiddenKey} is hidden`);
        assert.deepEqual(ctx.events, [], `must not reveal or render sidebar when ${hiddenKey} is hidden`);
      }
    }
  } finally {
    Notice.onCreate = prevOnCreate;
  }
});

test("activateSidebarView maps legacy analyse to stats and hydrates deferred leaves before rendering", async () => {
  const ctx = createSidebarPlugin({ hiddenPanels: [], deferred: true });
  ctx.attachExistingLeaf();

  await ctx.plugin.activateSidebarView("analyse");

  assert.equal(ctx.existingLeaf.isDeferred, false);
  assert.equal(ctx.sidebarView.activeTab, "stats");
  assert.deepEqual(ctx.events, [
    ["reveal", "existing"],
    ["loadIfDeferred"],
    ["render", "stats"],
  ]);
});
