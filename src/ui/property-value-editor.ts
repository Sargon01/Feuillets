import { Notice, setIcon, setTooltip, type App, type TFile } from "obsidian";
import { t } from "../i18n/index.js";
import { type PropertyType } from "../utils/outline-columns.js";
import { splitCsv, toValue } from "../utils/scene-fields.js";
import { isUnconfirmedMarkdownWrite } from "../services/markdown-write.js";
import { createDocumentDateEditor } from "./document-date-editor.js";
import { FrontmatterConflictError, replaceFrontmatterValue, updateLogicalFrontmatterField, writePhysicalFrontmatterField, type FrontmatterEdit } from "../services/frontmatter.js";

const TYPE_ICONS: Record<PropertyType, string> = {
  text: "text",
  list: "list",
  number: "hash",
  checkbox: "check-square",
  date: "calendar",
  datetime: "calendar-clock",
};

export function inferPropertyType(value: unknown): PropertyType {
  if (typeof value === "boolean") return "checkbox";
  if (Array.isArray(value)) return "list";
  if (typeof value === "number") return "number";
  if (typeof value === "string") {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) return "datetime";
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return "date";
  }
  return "text";
}

type SaveProperty = (edit: FrontmatterEdit) => Promise<unknown>;

function isPropertyList(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

export function reportPropertyWrite(error: unknown, key: string, draft?: string): void {
  const message = t(isUnconfirmedMarkdownWrite(error) ? "notes.properties.unconfirmed"
    : error instanceof FrontmatterConflictError ? "notes.properties.conflict" : "notes.properties.saveFailed", { key });
  new Notice(draft === undefined ? message : message + "\n" + draft, draft === undefined ? undefined : 0);
}

export function propertyValueState(value: unknown): "missing" | "empty" | "value" {
  if (value === undefined) return "missing";
  if (value === null || value === "" || (Array.isArray(value) && value.length === 0)) return "empty";
  return "value";
}

function structuredValueText(value: object): string {
  try { return JSON.stringify(value); } catch { return "…"; }
}

export function renderPropertyValue(
  parent: HTMLElement, key: string, value: unknown, type: PropertyType, save: SaveProperty, outline = false,
): void {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const text = structuredValueText(value);
    parent.createSpan({ cls: "feuillets-property-object", text, attr: { title: text } });
    return;
  }
  let pending = Promise.resolve();
  const commit = (edit: FrontmatterEdit, update: (saved: unknown) => void, rejected?: () => void, draft?: string): void => {
    pending = pending.then(async () => update(await save(edit))).catch((error: unknown) => {
      if (!isUnconfirmedMarkdownWrite(error)) rejected?.();
      reportPropertyWrite(error, key, draft);
    });
  };
  const emptyLabel = (current: unknown): string => {
    const state = propertyValueState(current);
    if (outline) parent.setAttr("data-property-state", state);
    return state === "missing" ? t("board.outline.propertyMissing") : state === "empty" ? t("board.outline.propertyEmpty") : "";
  };

  if (type === "list") {
    const wrap = parent.createDiv({ cls: "feuillets-tags feuillets-properties-list-editor" });
    const input = wrap.createEl("input", { cls: "feuillets-tags-input", type: "text", attr: { "aria-label": key } });
    const draw = (): void => {
      const values: readonly unknown[] = Array.isArray(value) ? value : [];
      const label = emptyLabel(value);
      for (const chip of wrap.querySelectorAll(".feuillets-tag-chip")) chip.remove();
      input.placeholder = values.length ? "+" : outline ? label : t("notes.properties.newValuePlaceholder");
      values.forEach((v, index) => {
        if (v !== null && typeof v === "object") {
          const text = structuredValueText(v);
          wrap.insertBefore(wrap.createSpan({ cls: "feuillets-tag-chip", text, attr: { title: text } }), input);
          return;
        }
        const removeLabel = t("notes.properties.removeValueTooltip");
        const text = v === null || v === "" ? t("board.outline.propertyEmpty") : toValue(v);
        const chip = wrap.createEl("button", {
          cls: "feuillets-tag-chip", text,
          attr: { type: "button", "aria-label": `${removeLabel} ${text}` },
        });
        wrap.insertBefore(chip, input);
        chip.addEventListener("click", () => {
          const matches = (entry: unknown): boolean => Object.is(entry, v);
          const occurrence = values.slice(0, index).filter(matches).length;
          const count = values.filter(matches).length;
          commit((current) => {
            if (!isPropertyList(current)) throw new FrontmatterConflictError();
            const indices = current.flatMap((entry, i) => matches(entry) ? [i] : []);
            if (indices.length !== count) throw new FrontmatterConflictError();
            return current.filter((_, i) => i !== indices[occurrence]);
          }, (saved) => {
            value = saved;
            draw();
            input.focus({ preventScroll: true });
          }, undefined, text);
        });
      });
    };
    draw();
    const add = (): void => {
      const draft = input.value;
      const added = splitCsv(draft);
      if (!added.length) return;
      input.value = "";
      commit((current) => {
        if (isPropertyList(current)) return [...current, ...added];
        if (propertyValueState(current) !== "value" && propertyValueState(value) !== "value") return added;
        throw new FrontmatterConflictError();
      }, (saved) => {
        value = saved;
        draw();
      }, () => {
        if (!input.value) input.value = draft;
      }, draft);
    };
    if (outline) input.addEventListener("change", add);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" || event.isComposing) return;
      event.preventDefault();
      add();
      if (!outline) input.blur();
    });
    return;
  }

  const zoned = type === "datetime" && typeof value === "string" && /(?:Z|[+-]\d\d:?\d\d)$/i.test(value);
  const inputType = type === "date" || type === "checkbox" ? type
    : type === "datetime" && !zoned ? "datetime-local"
    : type === "number" && outline ? "number" : "text";
  const input = parent.createEl("input", {
    type: inputType, cls: type === "checkbox" ? undefined : "feuillets-properties-value",
    attr: { "aria-label": key, ...(inputType === "number" ? { step: "any" } : {}) },
  });
  const stateLabel = outline && ["checkbox", "date", "datetime-local"].includes(inputType)
    ? parent.createSpan({ cls: "feuillets-property-state" }) : undefined;
  const paintPresence = (): void => {
    const label = emptyLabel(value);
    if (outline) input.setAttr("aria-label", label ? `${key} · ${label}` : key);
    if (stateLabel) stateLabel.setText(label);
    else if (outline) input.placeholder = label;
  };
  const reset = (): void => {
    paintPresence();
    if (type === "checkbox") {
      input.checked = value === true;
      input.indeterminate = outline && value == null;
    } else {
      input.value = value == null ? "" : toValue(value);
    }
  };
  reset();
  let displayed = input.value;
  input.addEventListener("change", () => {
    if (type !== "checkbox" && (input.value === displayed || !input.validity.valid)) {
      if (!input.validity.valid) reset();
      return;
    }
    const raw = input.value;
    const number = Number(raw);
    const next = type === "checkbox" ? input.checked : raw.trim() === "" ? (type === "text" ? "" : null)
      : type === "number" && Number.isFinite(number) ? number : raw;
    displayed = raw;
    commit((current) => replaceFrontmatterValue(current, value, next), (saved) => {
      value = saved;
      // Garder une nouvelle saisie en cours pendant l'écriture précédente.
      if (input.value === raw) paintPresence();
    }, () => {
      displayed = value == null ? "" : toValue(value);
      if (type === "checkbox") reset();
    }, type === "checkbox" ? String(next) : raw);
  });
  input.addEventListener("keydown", (event) => {
    if (event.isComposing) return;
    if (event.key === "Escape" && outline) reset();
    else if (event.key !== "Enter" || type === "checkbox") return;
    input.blur();
  });
}

export function renderPropertyRow(
  list: HTMLElement, app: App, settings: FeuilletsSettings | undefined, file: TFile,
  key: string, value: unknown, rerender: () => void,
): void {
  const save: SaveProperty = key === "date"
    ? (edit) => updateLogicalFrontmatterField(app, settings, file, "date", edit)
    : (edit) => writePhysicalFrontmatterField(app, file, key, edit);
  const type = inferPropertyType(value);
  const row = list.createDiv({ cls: "feuillets-properties-row", attr: { "data-key": key } });
  setIcon(row.createSpan({ cls: "feuillets-cell-icon" }), TYPE_ICONS[key === "date" ? "date" : type]);
  row.createSpan({ cls: "feuillets-properties-key", text: key });
  if (key === "date") {
    createDocumentDateEditor(row, value, async (next) => {
      try {
        value = await save((current) => replaceFrontmatterValue(current, value, next || null));
      } catch (error) {
        reportPropertyWrite(error, key, next);
      }
    }, {
      cls: "feuillets-properties-value",
      placeholder: "—",
      onAfterValidate: rerender,
    });
  } else {
    if (type === "date" || type === "datetime") row.addClass("feuillets-property-date");
    renderPropertyValue(row, key, value, type, async (edit) => {
      value = await save(edit);
      return value;
    });
  }
  const label = t("notes.properties.deleteAria", { key });
  const delBtn = row.createEl("button", {
    cls: "clickable-icon feuillets-properties-delete", attr: { type: "button", "aria-label": label },
  });
  setIcon(delBtn, "x");
  setTooltip(delBtn, label);
  delBtn.addEventListener("click", () => {
    void save((current) => replaceFrontmatterValue(current, value, undefined))
      .then(rerender, (error: unknown) => reportPropertyWrite(error, key));
  });
}
