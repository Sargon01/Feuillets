import { getLocale, t } from "../i18n/index.js";
import { displayDocumentDate, localCalendarDate, readDocumentDate } from "../utils/document-date.js";
import { dateLocale } from "../utils/natural-date.js";

function addDocumentDateControls(host: HTMLElement, editor: HTMLInputElement | HTMLTextAreaElement): void {
  const controls = host.createDiv({ cls: "feuillets-document-date-controls" });
  controls.setAttr("lang", dateLocale(getLocale()));
  const dateLabel = controls.createEl("label", { text: t("documentDate.pickDate") });
  const date = dateLabel.createEl("input", { type: "date" });
  const timeLabel = controls.createEl("label", { text: t("documentDate.optionalTime") });
  const time = timeLabel.createEl("input", { type: "time" });

  const sync = (): void => {
    const parsed = readDocumentDate(editor.value);
    if (parsed.kind !== "valid" || parsed.value.precision !== "day" || parsed.value.year < 1) {
      date.value = "";
      time.value = "";
      time.disabled = true;
      return;
    }
    const { year, month, day, hour, minute } = parsed.value;
    date.value = [String(year).padStart(4, "0"), String(month).padStart(2, "0"), String(day).padStart(2, "0")].join("-");
    time.disabled = false;
    time.value = hour === undefined ? "" : `${String(hour).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}`;
  };
  const select = (): void => {
    time.disabled = !date.value;
    if (date.value) editor.value = time.value ? `${date.value} ${time.value}` : date.value;
  };
  date.addEventListener("change", select);
  time.addEventListener("change", select);
  const today = controls.createEl("button", { text: t("sheetFilters.date.today"), type: "button" });
  today.addEventListener("pointerdown", (event) => event.preventDefault());
  today.addEventListener("click", () => {
    date.value = localCalendarDate(new Date());
    select();
  });
  editor.addEventListener("input", sync);
  sync();
}

export function createDocumentDateEditor(
  parent: HTMLElement,
  value: unknown,
  save: (value: string) => Promise<void>,
  options: { cls: string; placeholder: string; maxLines?: number },
): HTMLElement {
  const date = readDocumentDate(value);
  const display = parent.createDiv({
    cls: options.cls,
    text: displayDocumentDate(date, getLocale()) || (date.kind === "invalid" ? t("sheetFilters.date.invalid") : options.placeholder),
    attr: { tabindex: "0", role: "button", ...(date.kind === "invalid" ? { title: t("sheetFilters.date.invalid") } : {}) },
  });
  if (options.maxLines) {
    display.addClass("feuillets-clamp-text");
    display.style.setProperty("--max-lines", String(options.maxLines));
  }
  const open = (event: Event): void => {
    event.stopPropagation();
    display.hide();
    const host = parent.createDiv({ cls: "feuillets-document-date-editor" });
    const editor = host.createEl("textarea", { cls: "feuillets-flat-textarea feuillets-autosize", attr: { "aria-label": t("board.col.date") } });
    editor.value = date.raw;
    addDocumentDateControls(host, editor);
    const saveButton = host.createEl("button", { type: "button", text: t("modal.save") });

    let finished = false;
    const finish = async (commit: boolean, restoreFocus = false): Promise<void> => {
      if (finished) return;
      finished = true;
      const raw = editor.value.trim();
      host.remove();
      display.show();
      if (restoreFocus) display.focus();
      if (commit && raw !== date.raw) {
        display.setText(displayDocumentDate(readDocumentDate(raw), getLocale()) || options.placeholder);
        await save(raw);
      }
    };
    host.addEventListener("focusout", (event) => {
      if (event.relatedTarget && host.contains(event.relatedTarget as Node)) return;
      void finish(true);
    });
    saveButton.addEventListener("pointerdown", (event) => event.preventDefault());
    saveButton.addEventListener("click", () => { void finish(true, true); });
    host.addEventListener("keydown", (event) => {
      if (event.key === "Escape" || (event.key === "Enter" && event.target === editor && (event.metaKey || event.ctrlKey))) {
        event.preventDefault();
        event.stopPropagation();
        void finish(event.key !== "Escape", true);
      }
    });
    editor.focus();
  };
  display.addEventListener("click", open);
  display.addEventListener("keydown", (event) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      open(event);
    }
  });
  return display;
}
