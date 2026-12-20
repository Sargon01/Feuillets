import { Menu, Modal, setIcon, Setting, type App } from "obsidian";
import { t } from "../i18n/index.js";
import { PROPERTY_TYPES, reorderOutlineColumns, resolveOutlineColumnOrder, type OutlineColumn, type OutlineColumnKey, type PropertyColumnKey, type PropertyType } from "../utils/outline-columns.js";
import { addDateDisplayFormatItems } from "../ui/date-format-menu.js";

type HeaderActions = {
  addColumnOptions?: (menu: Menu, origin?: MouseEvent) => void;
  sortColumn: string | null;
  sortDirection: "asc" | "desc" | null;
  sort: (column: OutlineColumnKey) => void;
  resize: (resizer: HTMLElement, column: OutlineColumnKey) => ((delta: number) => void) | void;
  saveOrder: (edit: (current: unknown) => OutlineColumnKey[] | null) => void;
  dateDisplayFormat?: DateDisplayFormat;
  saveDateDisplayFormat?: (format: DateDisplayFormat) => void | Promise<void>;
};

type HeaderGesture = {
  pointerId: number;
  index: number;
  startX: number;
  startY: number;
  dragging: boolean;
  touch: boolean;
  startedAt: number;
  contextMenu?: boolean;
};

const DRAG_THRESHOLD = 6;
const TOUCH_HOLD_MS = 550;
const SCROLL_EDGE = 26;

export function renderOutlineHeaders(outline: HTMLElement, columns: OutlineColumn[], actions: HeaderActions): void {
  const head = outline.createDiv({ cls: "feuillets-row feuillets-row-head" });
  head.createDiv({ cls: "feuillets-col-handle" });
  let gesture: HeaderGesture | undefined;
  let insertion: number | undefined;
  let suppressClick = false;
  let touchMenuOpened = false;
  let touchTimer = 0;
  let scrollFrame = 0;
  let dropMarker: { cell: HTMLElement; cls: string } | undefined;

  const move = (index: number, slot: number): void => {
    const source = columns[index].id;
    const before = columns[slot]?.id;
    const byId = new Map(columns.map((column) => [column.id, column]));
    actions.saveOrder((stored) => {
      const current = resolveOutlineColumnOrder(stored, [...byId.keys()]).flatMap((id) => {
        const column = byId.get(id);
        return column ? [column] : [];
      });
      return reorderOutlineColumns(stored, current, source, before ? current.findIndex(({ id }) => id === before) : current.length);
    });
  };

  const showMenu = (index: number | undefined, event: MouseEvent | KeyboardEvent): void => {
    const menu = new Menu();
    if (index !== undefined) {
      menu.addItem((item) => item.setTitle(t("board.outline.moveColumnLeft"))
        .setDisabled(index === 0).onClick(() => move(index, index - 1)));
      menu.addItem((item) => item.setTitle(t("board.outline.moveColumnRight"))
        .setDisabled(index === columns.length - 1).onClick(() => move(index, index + 2)));
      menu.addSeparator();
      menu.addItem((item) => item.setTitle(t("board.outline.resetColumnOrder"))
        .onClick(() => actions.saveOrder(() => [])));
      if (columns[index]?.id === "date" && actions.saveDateDisplayFormat) {
        const saveFormat = actions.saveDateDisplayFormat;
        menu.addSeparator();
        menu.addItem((item) => item.setTitle(t("documentDate.format.menu")).setDisabled(true));
        addDateDisplayFormatItems(menu, actions.dateDisplayFormat ?? "long", saveFormat);
      }
    }
    if (actions.addColumnOptions) {
      if (index !== undefined) menu.addSeparator();
      actions.addColumnOptions(menu, "key" in event ? undefined : event);
    }
    if ("key" in event) {
      const bounds = (index === undefined ? head : headers[index]).getBoundingClientRect();
      menu.showAtPosition({ x: bounds.left, y: bounds.bottom }, head.ownerDocument);
    } else {
      menu.showAtMouseEvent(event);
    }
  };

  const headers = columns.map((column, index) => {
    const cell = head.createDiv({ cls: "feuillets-col-head-cell feuillets-col-sortable" });
    cell.setAttr("data-column", column.id);
    cell.setAttr("role", "button");
    cell.setAttr("tabindex", "0");
    cell.setAttr("aria-keyshortcuts", "Shift+ArrowLeft Shift+ArrowRight");
    cell.createSpan({ text: column.label });
    const indicator = cell.createSpan({ cls: "feuillets-sort-indicator" });
    if (actions.sortColumn === column.id && actions.sortDirection) {
      const asc = actions.sortDirection === "asc";
      setIcon(indicator, asc ? "arrow-up" : "arrow-down");
      cell.setAttr("aria-label", `${column.label}, ${t(asc ? "board.outline.sortAsc" : "board.outline.sortDesc")}`);
    }

    const resizer = cell.createDiv({ cls: "feuillets-col-resizer" });
    const resize = actions.resize(resizer, column.id);
    cell.addEventListener("click", (event) => {
      if (suppressClick || event.target === resizer) return;
      actions.sort(column.id);
    });
    cell.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        actions.sort(column.id);
      } else if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        showMenu(index, event);
      } else if (resize && event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        event.stopPropagation();
        resize(event.key === "ArrowLeft" ? -8 : 8);
      }
    });
    cell.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      if (gesture?.touch) {
        gesture.contextMenu = true;
        return;
      }
      if (!touchMenuOpened) showMenu(index, event);
    });
    cell.addEventListener("pointerdown", (event) => {
      if (!event.isPrimary) return;
      suppressClick = false;
      touchMenuOpened = false;
      if (event.button !== 0 || event.target === resizer) return;
      const touch = event.pointerType === "touch";
      gesture = {
        pointerId: event.pointerId, index, startX: event.clientX, startY: event.clientY,
        dragging: false, touch, startedAt: event.timeStamp,
      };
      if (touch) {
        window.clearTimeout(touchTimer);
        touchTimer = window.setTimeout(() => {
          if (gesture?.pointerId !== event.pointerId || !head.isConnected) return;
          touchMenuOpened = true;
          suppressClick = true;
          showMenu(index, event);
        }, TOUCH_HOLD_MS);
      } else cell.setPointerCapture(event.pointerId);
    });
    return cell;
  });

  const clearMarker = (): void => {
    dropMarker?.cell.removeClass(dropMarker.cls);
    dropMarker = undefined;
  };

  const updateInsertion = (x: number, y: number): void => {
    const bounds = outline.getBoundingClientRect();
    const row = head.getBoundingClientRect();
    if (x < bounds.left || x > bounds.right || y < row.top - 10 || y > row.bottom + 10) {
      insertion = undefined;
      clearMarker();
      return;
    }

    const next = headers.findIndex((cell) => {
      const rect = cell.getBoundingClientRect();
      return x < rect.left + rect.width / 2;
    });
    insertion = next < 0 ? headers.length : next;
    clearMarker();
    if (insertion === gesture?.index || insertion === (gesture?.index ?? -2) + 1) return;

    const atEnd = insertion === headers.length;
    const cell = headers[atEnd ? insertion - 1 : insertion];
    const cls = atEnd ? "feuillets-column-insert-after" : "feuillets-column-insert-before";
    cell.addClass(cls);
    dropMarker = { cell, cls };
  };

  const trackInsertion = (event: PointerEvent): void => {
    const { clientX: x, clientY: y } = event;
    window.cancelAnimationFrame(scrollFrame);
    const update = (): void => {
      if (!gesture?.dragging || !head.isConnected) return;
      updateInsertion(x, y);
      if (insertion === undefined) return;
      const { left, right } = outline.getBoundingClientRect();
      const delta = x < left + SCROLL_EDGE ? -12 : x > right - SCROLL_EDGE ? 12 : 0;
      if (!delta) return;
      const previous = outline.scrollLeft;
      outline.scrollLeft += delta;
      if (outline.scrollLeft !== previous) scrollFrame = window.requestAnimationFrame(update);
    };
    update();
  };

  head.addEventListener("pointermove", (event) => {
    if (gesture?.pointerId !== event.pointerId) return;
    if (!gesture.dragging && Math.hypot(event.clientX - gesture.startX, event.clientY - gesture.startY) < DRAG_THRESHOLD) return;
    suppressClick = true;
    if (gesture.touch) {
      window.clearTimeout(touchTimer);
      gesture = undefined;
      return;
    }
    gesture.dragging = true;
    trackInsertion(event);
  });

  const finish = (event: PointerEvent): void => {
    if (gesture?.pointerId !== event.pointerId) return;
    const { index, dragging, touch, contextMenu, startedAt } = gesture;
    window.clearTimeout(touchTimer);
    window.cancelAnimationFrame(scrollFrame);
    if (dragging && event.type === "pointerup") updateInsertion(event.clientX, event.clientY);
    const slot = insertion;
    gesture = undefined;
    insertion = undefined;
    clearMarker();
    if (event.type !== "pointerup") return;
    if (touch && !touchMenuOpened && (contextMenu || event.timeStamp - startedAt >= TOUCH_HOLD_MS)) {
      touchMenuOpened = true;
      suppressClick = true;
      // Let Obsidian process the release's compatibility mouse events before opening the menu.
      window.setTimeout(() => {
        if (head.isConnected && touchMenuOpened) showMenu(index, event);
      }, 0);
    } else if (dragging && slot !== undefined) {
      move(index, slot);
    }
  };

  head.addEventListener("contextmenu", (event) => {
    if (!actions.addColumnOptions || (event.target !== head && event.target !== head.firstElementChild)) return;
    event.preventDefault();
    showMenu(undefined, event);
  });
  head.addEventListener("pointerup", finish);
  head.addEventListener("pointercancel", finish);
  head.addEventListener("lostpointercapture", finish);
}

export class NewOutlinePropertyModal extends Modal {
  constructor(
    app: App,
    private readonly reserved: ReadonlySet<string>,
    private readonly save: (id: PropertyColumnKey, type: PropertyType) => Promise<void>,
  ) {
    super(app);
  }

  onOpen(): void {
    this.setTitle(t("board.outline.newProperty"));
    this.modalEl.addClass("feuillets-outline-property-modal");
    const form = this.contentEl.createEl("form");
    let input: HTMLInputElement;
    let type: PropertyType = "text";
    const nameLabel = t("contentVariants.modal.name");
    new Setting(form).setName(nameLabel).addText((field) => {
      input = field.inputEl;
      input.setAttr("aria-label", nameLabel);
      input.required = true;
      input.addEventListener("input", () => input.setCustomValidity(""));
    });
    const typeLabel = t("modal.manageProjects.typeField");
    new Setting(form).setName(typeLabel).addDropdown((field) => {
      field.selectEl.setAttr("aria-label", typeLabel);
      for (const id of PROPERTY_TYPES) field.addOption(id, t(`board.outline.propertyType.${id}`));
      field.onChange((value) => { type = value as PropertyType; });
    });
    const buttons = form.createDiv({ cls: "feuillets-modal-buttons" });
    buttons.createEl("button", { attr: { type: "button" }, text: t("modal.cancel") }).addEventListener("click", () => this.close());
    const submit = buttons.createEl("button", { attr: { type: "submit" }, cls: "mod-cta", text: t("modal.create") });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const key = input.value.trim();
      if (!key || this.reserved.has(key.toLowerCase())) {
        input.setCustomValidity(t("board.outline.invalidProperty"));
        input.reportValidity();
        return;
      }
      submit.disabled = true;
      void this.save(`property:${key}`, type).then(() => this.close(), () => {
        submit.disabled = false;
        input.setCustomValidity(t("notes.properties.saveFailed", { key }));
        input.reportValidity();
      });
    });
    input!.focus();
  }

  onClose(): void {
    this.contentEl.empty();
  }
}
