import { SHEET_DATE_PRESETS, normalizeSheetDateFilter, type SheetDateFilter } from "../services/sheet-date-filter.js";
import { Modal, Notice, Setting, Menu, Platform, type App, type MenuItem } from "obsidian";
import { getLocale, t } from "../i18n/index.js";
import {
  filterNameKey, missingSheetFilterValues, sameSheetFilters, type SheetFilterOptions,
} from "../services/sheet-filters.js";
import { ConfirmModal, TextPromptModal } from "./basic-modals.js";

type FilterMenuContext = {
  app: App;
  scope: SheetFilterScope;
  options: SheetFilterOptions;
  read: () => SheetFilterState;
  presets?: () => SavedSheetFilter[];
  save: (saved: SavedSheetFilter[]) => Promise<void>;
  apply: (criteria: SheetFilterCriteria) => Promise<void>;
  statusValue?: (value: string) => string;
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

export function addFilterCategory(
  menu: Menu, origin: MouseEvent, title: string, current: string | undefined, populate: (choices: Menu) => void,
): void {
  menu.addItem((item) => {
    item.setTitle(current ? `${title} · ${current}` : title);
    // Desktop Obsidian exposes native submenus. Touch uses a separate menu
    // opened by a tap, with the same actions and checkmarks.
    const submenu = item as MenuItem & { setSubmenu?: () => Menu };
    if (!Platform.isMobile && typeof submenu.setSubmenu === "function") {
      populate(submenu.setSubmenu());
      return;
    }
    item.onClick(() => {
      const choices = new Menu();
      populate(choices);
      choices.showAtMouseEvent(origin);
    });
  });
}

export function addFilterValues(
  menu: Menu, origin: MouseEvent, title: string, values: ReadonlyMap<string, string>, active: string,
  apply: (value: string) => Promise<void>, defaultValue = "all",
): void {
  addFilterCategory(menu, origin, title, active === defaultValue ? undefined : values.get(active) ?? active, (choices) => {
    for (const [value, label] of values) {
      choices.addItem((item) => item.setTitle(label).setChecked(active === value).onClick(() => apply(value)));
    }
  });
}

export function filterValues(values: ReadonlyMap<string, string>, noneKey?: string, all = "all"): Map<string, string> {
  const choices = new Map([[all, t("binder.filter.all")]]);
  for (const [value, name] of values) if (value !== all && (!noneKey || value !== "none")) choices.set(value, name);
  if (noneKey) choices.set("none", t(noneKey));
  return choices;
}

export function progressFilterValues(): Map<string, string> {
  return filterValues(new Map([
    ["hit", t("binder.filter.progressHit")], ["under", t("binder.filter.progressUnder")], ["over", t("binder.filter.progressOver")],
  ]));
}

export function addSheetFilterMenu(menu: Menu, origin: MouseEvent, context: FilterMenuContext): void {
  const { saved: ownFilters, active } = context.read();
  const saved = context.presets?.() ?? ownFilters;
  const comparable = (criteria: SheetFilterCriteria) =>
    context.statusValue ? { ...criteria, status: context.statusValue(criteria.status) } : criteria;
  const selected = (filter: SavedSheetFilter) => sameSheetFilters(context.scope, comparable(filter.criteria), comparable(active));
  addFilterCategory(menu, origin, t("sheetFilters.header"), saved.find(selected)?.name, (choices) => {
    if (!saved.length) choices.addItem((item) => item.setTitle(t("sheetFilters.empty")).setDisabled(true));
    for (const filter of saved) {
      const warning = unavailable(filter, context.options);
      choices.addItem((item) => item
        .setTitle(warning ? t("sheetFilters.warnedName", { name: filter.name, warning }) : filter.name)
        .setChecked(selected(filter))
        .onClick(() => context.apply(filter.criteria)));
    }
  });
}

export function addSheetFilterActions(menu: Menu, context: FilterMenuContext): void {
  menu.addItem((item) => item.setTitle(t("sheetFilters.save")).setIcon("bookmark-plus").onClick(() => saveCurrentFilters(context)));
  menu.addItem((item) => item.setTitle(t("sheetFilters.manage")).setIcon("settings-2").onClick(() => new ManageSheetFiltersModal(context).open()));
}

class CustomSheetDateModal extends Modal {
  constructor(app: App, private readonly current: SheetDateFilter | undefined, private readonly apply: (filter: SheetDateFilter) => Promise<void>) {
    super(app);
    this.setTitle(t("sheetFilters.date.custom"));
  }

  onOpen(): void {
    const form = this.contentEl.createEl("form");
    form.createEl("p", { text: t("sheetFilters.date.periodHelp") });
    const makeBound = (label: string, value: string): HTMLInputElement => {
      const row = form.createDiv({ cls: "feuillets-date-range-bound" });
      const input = row.createEl("label", { text: label }).createEl("input", { type: "text" });
      input.value = value;
      return input;
    };
    const current = this.current?.kind === "custom" ? this.current : undefined;
    const from = makeBound(t("sheetFilters.date.from"), current?.from ?? "");
    const to = makeBound(t("sheetFilters.date.to"), current?.to ?? "");
    const buttons = form.createDiv({ cls: "feuillets-modal-buttons" });
    buttons.createEl("button", { type: "button", text: t("shared.cancel") })
      .addEventListener("click", () => this.close());
    buttons.createEl("button", { text: t("sheetFilters.date.apply"), type: "submit", cls: "mod-cta" });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const filter = normalizeSheetDateFilter({ kind: "custom", from: from.value, to: to.value }, getLocale());
      if (!filter) {
        new Notice(t("sheetFilters.date.invalidPeriod"));
        return;
      }
      this.close();
      void this.apply(filter);
    });
    from.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}

export function addDateFilterMenu(
  menu: Menu, app: App, origin: MouseEvent, current: SheetDateFilter | undefined,
  apply: (filter: SheetDateFilter | undefined) => Promise<void>,
): void {
  const populate = (choices: Menu): void => {
    choices.addItem((item) => item.setTitle(t("sheetFilters.date.all")).setChecked(!current).onClick(() => apply(undefined)));
    for (const kind of SHEET_DATE_PRESETS) {
      choices.addItem((item) => item.setTitle(t(`sheetFilters.date.${kind}`))
        .setChecked(current?.kind === kind).onClick(() => apply({ kind })));
    }
    choices.addItem((item) => item.setTitle(t("sheetFilters.date.custom")).setChecked(current?.kind === "custom")
      .onClick(() => new CustomSheetDateModal(app, current, apply).open()));
  };
  addFilterCategory(menu, origin, t("board.col.date"), current && t(`sheetFilters.date.${current.kind}`), populate);
}
