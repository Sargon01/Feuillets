import { Menu } from "obsidian";
import { t } from "../i18n/index.js";
import { reorderOutlineColumns, type OutlineColumn, type OutlineColumnKey } from "../utils/outline-columns.js";
import { addDateDisplayFormatItems } from "../ui/date-format-menu.js";

type HeaderActions = {
  order: unknown;
  sortColumn: string | null;
  sortDirection: "asc" | "desc" | null;
  sort: (column: OutlineColumnKey) => void;
  resize: (resizer: HTMLElement, column: OutlineColumnKey) => void;
  saveOrder: (order: OutlineColumnKey[]) => void;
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
  let scrollFrame = 0;
  let dropMarker: { cell: HTMLElement; cls: string } | undefined;

  const move = (index: number, slot: number): void => {
    const order = reorderOutlineColumns(actions.order, columns, columns[index].id, slot);
    if (order) actions.saveOrder(order);
  };

  const showMenu = (index: number, event: MouseEvent): void => {
    const menu = new Menu();
    menu.addItem((item) => item.setTitle(t("board.outline.moveColumnLeft"))
      .setDisabled(index === 0).onClick(() => move(index, index - 1)));
    menu.addItem((item) => item.setTitle(t("board.outline.moveColumnRight"))
      .setDisabled(index === columns.length - 1).onClick(() => move(index, index + 2)));
    menu.addSeparator();
    menu.addItem((item) => item.setTitle(t("board.outline.resetColumnOrder"))
      .onClick(() => actions.saveOrder([])));
    if (columns[index]?.id === "date" && actions.saveDateDisplayFormat) {
      const saveFormat = actions.saveDateDisplayFormat;
      menu.addSeparator();
      menu.addItem((item) => item.setTitle(t("documentDate.format.menu")).setDisabled(true));
      addDateDisplayFormatItems(menu, actions.dateDisplayFormat ?? "long", saveFormat);
    }
    menu.showAtMouseEvent(event);
  };

  const headers = columns.map((column, index) => {
    const cell = head.createDiv({ cls: "feuillets-col-head-cell feuillets-col-sortable" });
    cell.setAttr("data-column", column.id);
    cell.createSpan({ text: column.label });
    const indicator = cell.createSpan({ cls: "feuillets-sort-indicator" });
    if (actions.sortColumn === column.id && actions.sortDirection) indicator.setText(actions.sortDirection === "asc" ? "↑" : "↓");

    const resizer = cell.createDiv({ cls: "feuillets-col-resizer" });
    actions.resize(resizer, column.id);
    cell.addEventListener("click", (event) => {
      if (suppressClick || event.target === resizer) return;
      actions.sort(column.id);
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
      if (!touch) cell.setPointerCapture(event.pointerId);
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
      gesture = undefined;
      return;
    }
    gesture.dragging = true;
    trackInsertion(event);
  });

  const finish = (event: PointerEvent): void => {
    if (gesture?.pointerId !== event.pointerId) return;
    const { index, dragging, touch, contextMenu, startedAt } = gesture;
    window.cancelAnimationFrame(scrollFrame);
    if (dragging && event.type === "pointerup") updateInsertion(event.clientX, event.clientY);
    const slot = insertion;
    gesture = undefined;
    insertion = undefined;
    clearMarker();
    if (event.type !== "pointerup") return;
    if (touch && (contextMenu || event.timeStamp - startedAt >= TOUCH_HOLD_MS)) {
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

  head.addEventListener("pointerup", finish);
  head.addEventListener("pointercancel", finish);
  head.addEventListener("lostpointercapture", finish);
}
