import { Modal, Notice, Setting, type App, type Menu } from "obsidian";
import { t } from "../i18n/index.js";
import {
  filterNameKey, missingSheetFilterValues, sameSheetFilters, type SheetFilterOptions,
} from "../services/sheet-filters.js";
import { ConfirmModal, TextPromptModal } from "./basic-modals.js";

type FilterMenuContext = {
  app: App;
  scope: SheetFilterScope;
  options: SheetFilterOptions;
  read: () => SheetFilterState;
  save: (saved: SavedSheetFilter[]) => Promise<void>;
  apply: (criteria: SheetFilterCriteria) => Promise<void>;
};

function unavailable(filter: SavedSheetFilter, options: SheetFilterOptions): string {
  const values = missingSheetFilterValues(filter.criteria, options);
  return values.length ? t("sheetFilters.unavailable", { values: values.join(", ") }) : "";
}

function findFilter(saved: SavedSheetFilter[], name: string): SavedSheetFilter | undefined {
  return saved.find((filter) => filterNameKey(filter.name) === filterNameKey(name));
}

function confirmChange(context: FilterMenuContext, name: string, action: "replace" | "delete", run: () => Promise<void>): void {
  new ConfirmModal(context.app, t(`sheetFilters.${action}Title`), t(`sheetFilters.${action}Message`, { name }),
    t(`sheetFilters.${action}`), run).open();
}

function saveCurrentFilters(context: FilterMenuContext): void {
  const criteria = context.read().active;
  new TextPromptModal(context.app, t("sheetFilters.saveTitle"), "", (value) => {
    const name = value?.trim();
    if (!name) return;
    const save = async () => {
      const { saved } = context.read();
      const existing = findFilter(saved, name);
      await context.save(existing
        ? saved.map((filter) => filter === existing ? { name: existing.name, criteria } : filter)
        : [...saved, { name, criteria }]);
    };
    const existing = findFilter(context.read().saved, name);
    if (existing) confirmChange(context, existing.name, "replace", save);
    else void save();
  }).open();
}

class ManageSheetFiltersModal extends Modal {
  constructor(private readonly context: FilterMenuContext) {
    super(context.app);
    this.setTitle(t("sheetFilters.manageTitle"));
  }

  onOpen(): void {
    this.render();
  }

  private render(): void {
    this.contentEl.empty();
    const { saved } = this.context.read();
    if (!saved.length) this.contentEl.createEl("p", { text: t("sheetFilters.empty") });
    for (const filter of saved) {
      const row = new Setting(this.contentEl).setName(filter.name);
      const warning = unavailable(filter, this.context.options);
      if (warning) row.setDesc(warning);
      row.addExtraButton((button) => button.setIcon("pencil").setTooltip(t("sheetFilters.rename")).onClick(() => this.rename(filter)));
      row.addExtraButton((button) => button.setIcon("refresh-cw").setTooltip(t("sheetFilters.update")).onClick(() => {
        const { active } = this.context.read();
        confirmChange(this.context, filter.name, "replace", () => this.change(filter.name, (existing) => ({ ...existing, criteria: active })));
      }));
      row.addExtraButton((button) => button.setIcon("trash-2").setTooltip(t("sheetFilters.delete")).onClick(() => {
        confirmChange(this.context, filter.name, "delete", () => this.change(filter.name, () => null));
      }));
    }
  }

  private rename(filter: SavedSheetFilter): void {
    new TextPromptModal(this.app, t("sheetFilters.rename"), filter.name, (value) => {
      const name = value?.trim();
      if (!name || name === filter.name) return;
      const collision = findFilter(this.context.read().saved, name);
      if (collision && filterNameKey(collision.name) !== filterNameKey(filter.name)) {
        new Notice(t("sheetFilters.nameExists", { name: collision.name }));
        return;
      }
      void this.change(filter.name, (existing) => ({ ...existing, name }));
    }).open();
  }

  private async change(name: string, update: (filter: SavedSheetFilter) => SavedSheetFilter | null): Promise<void> {
    const { saved } = this.context.read();
    const existing = findFilter(saved, name);
    if (!existing) return;
    const replacement = update(existing);
    await this.context.save(saved.flatMap((filter) => filter !== existing ? [filter] : replacement ? [replacement] : []));
    this.render();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export function addSheetFilterMenu(menu: Menu, context: FilterMenuContext): void {
  const { saved, active } = context.read();
  menu.addSeparator();
  menu.addItem((item) => item.setTitle(t("sheetFilters.header")).setDisabled(true));
  for (const filter of saved) {
    const warning = unavailable(filter, context.options);
    menu.addItem((item) => item
      .setTitle(warning ? t("sheetFilters.warnedName", { name: filter.name, warning }) : filter.name)
      .setChecked(sameSheetFilters(context.scope, filter.criteria, active))
      .onClick(() => context.apply(filter.criteria)));
  }
  menu.addItem((item) => item.setTitle(t("sheetFilters.save")).setIcon("bookmark-plus").onClick(() => saveCurrentFilters(context)));
  menu.addItem((item) => item.setTitle(t("sheetFilters.manage")).setIcon("settings-2").onClick(() => new ManageSheetFiltersModal(context).open()));
}
