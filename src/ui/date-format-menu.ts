import { Menu, Platform, type MenuItem } from "obsidian";
import { getLocale, t } from "../i18n/index.js";
import {
  displayDocumentDate,
  normalizeDateDisplayFormat,
  readDocumentDate,
  type DateDisplayFormat,
} from "../utils/document-date.js";

export const DATE_DISPLAY_FORMATS: readonly DateDisplayFormat[] = ["long", "short", "iso"];

const SAMPLE_DATE = readDocumentDate("2026-08-28");

export function dateDisplayFormatLabel(format: DateDisplayFormat, locale = getLocale()): string {
  const normalized = normalizeDateDisplayFormat(format);
  return `${t(`documentDate.format.${normalized}`)} (${displayDocumentDate(SAMPLE_DATE, locale, normalized)})`;
}

export function addDateDisplayFormatItems(
  menu: Menu,
  current: DateDisplayFormat,
  apply: (format: DateDisplayFormat) => void | Promise<void>,
): void {
  const active = normalizeDateDisplayFormat(current);
  const locale = getLocale();
  for (const format of DATE_DISPLAY_FORMATS) {
    menu.addItem((item) =>
      item
        .setTitle(dateDisplayFormatLabel(format, locale))
        .setChecked(active === format)
        .onClick(() => {
          if (active !== format) void apply(format);
        }),
    );
  }
}

export function addDateDisplayFormatSubmenu(
  menu: Menu,
  current: DateDisplayFormat,
  apply: (format: DateDisplayFormat) => void | Promise<void>,
  origin?: MouseEvent,
): void {
  const active = normalizeDateDisplayFormat(current);
  const title = `${t("documentDate.format.menu")} · ${t(`documentDate.format.${active}`)}`;
  addBoardOptionsSubmenu(menu, title, "calendar", (choices) => addDateDisplayFormatItems(choices, active, apply), origin);
}

export function addBoardOptionsSubmenu(
  menu: Menu, title: string, icon: string, populate: (choices: Menu) => void, origin?: MouseEvent,
): void {
  menu.addItem((item) => {
    item.setTitle(title).setIcon(icon);
    const submenu = item as MenuItem & { setSubmenu?: () => Menu };
    if (!Platform.isMobile && typeof submenu.setSubmenu === "function") {
      populate(submenu.setSubmenu());
      return;
    }
    item.onClick((event) => {
      const choices = new Menu();
      populate(choices);
      const mouseEvent = typeof MouseEvent === "function" && event instanceof MouseEvent ? event : origin;
      if (mouseEvent && typeof choices.showAtMouseEvent === "function") choices.showAtMouseEvent(mouseEvent);
      else choices.showAtPosition?.({ x: 24, y: 24 });
    });
  });
}
