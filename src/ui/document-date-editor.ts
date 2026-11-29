import { setIcon } from "obsidian";
import { getLocale, t } from "../i18n/index.js";
import {
  displayDocumentDate, localCalendarDate, normalizeDocumentDateInput, readDocumentDate, type DateDisplayFormat, type DocumentDate,
} from "../utils/document-date.js";
import { dateLocale } from "../utils/natural-date.js";

export interface DatePopoverAnchorRect {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface DatePopoverSize {
  width: number;
  height: number;
}

export interface DatePopoverPosition {
  left: number;
  top: number;
  placement: "below" | "above";
}

export interface DocumentDateEditorOptions {
  cls: string;
  placeholder: string;
  maxLines?: number;
  showTrigger?: boolean;
  /** Visual display format for resting dates (`"long"` by default). Never alters YAML or editing. */
  format?: DateDisplayFormat;
  /** Called once when an editing session validates with a changed value,
   * AFTER the serialized YAML save has completed and the popover is closed. */
  onAfterValidate?: () => void | Promise<void>;
}

const POPOVER_MARGIN = 8;
const POPOVER_GAP = 4;
const DEFAULT_POPOVER_WIDTH = 234;
const DEFAULT_POPOVER_HEIGHT = 78;

/**
 * Pure collision-aware placement for the floating date selector.
 * Prefers opening below the field aligned to its right edge (under the calendar
 * button) and flips above when there is not enough space below, clamping within
 * the viewport so narrow sidebars (~250 px) never clip or scroll horizontally.
 */
export function resolveDatePopoverPosition(
  anchor: DatePopoverAnchorRect,
  size: DatePopoverSize,
  viewport: DatePopoverSize,
  options: { margin?: number; gap?: number } = {},
): DatePopoverPosition {
  const margin = options.margin ?? POPOVER_MARGIN;
  const gap = options.gap ?? POPOVER_GAP;

  const maxLeft = Math.max(margin, viewport.width - size.width - margin);
  const left = Math.min(maxLeft, Math.max(margin, anchor.right - size.width));

  const spaceBelow = viewport.height - margin - (anchor.bottom + gap);
  const spaceAbove = anchor.top - gap - margin;
  const placement: "below" | "above" =
    size.height <= spaceBelow || spaceBelow >= spaceAbove ? "below" : "above";

  const maxTop = Math.max(margin, viewport.height - size.height - margin);
  const preferredTop = placement === "below"
    ? anchor.bottom + gap
    : anchor.top - gap - size.height;
  const top = Math.min(maxTop, Math.max(margin, preferredTop));

  return { left, top, placement };
}

let activePopover: { field: HTMLElement; close: (commitOnClose: boolean) => void } | null = null;

function formatDisplayValue(date: DocumentDate, format: DateDisplayFormat = "long"): string {
  const formatted = displayDocumentDate(date, getLocale(), format);
  return formatted || (date.kind === "invalid" ? t("sheetFilters.date.invalid") : "");
}

function setHiddenState(el: HTMLElement, hidden: boolean): void {
  if (hidden) el.addClass("is-hidden");
  else el.removeClass("is-hidden");
}

function containsNode(container: HTMLElement | null | undefined, target: unknown): boolean {
  if (!container || !target || typeof container.contains !== "function") return false;
  return container.contains(target as Node);
}

/** Returns true when a floating date popover anchored inside `container` is open. */
export function hasOpenDocumentDatePopoverIn(container: HTMLElement | null | undefined): boolean {
  if (!activePopover || !container) return false;
  return containsNode(container, activePopover.field);
}

/** Closes any floating date popover anchored inside `container` before a forced
 * view rerender empties its DOM, preventing orphaned overlays in `document.body`. */
export function closeDocumentDatePopoversIn(container: HTMLElement | null | undefined): void {
  if (!activePopover || !container) return;
  if (containsNode(container, activePopover.field)) {
    activePopover.close(false);
  }
}

export function createDocumentDateEditor(
  parent: HTMLElement,
  value: unknown,
  save: (value: string) => Promise<void>,
  options: DocumentDateEditorOptions,
): HTMLElement {
  const showTrigger = options.showTrigger ?? true;
  let committed = readDocumentDate(value);
  let lastSavedRaw = committed.raw;
  let sessionActive = false;
  let sessionInitialRaw = committed.raw;
  let draftRaw = committed.raw;
  let isEditingInput = false;
  let pointerInPopover = false;

  let popover: HTMLElement | null = null;
  let focusPopoverDate: (() => void) | null = null;
  let syncPopover: ((raw: string) => void) | null = null;
  let teardownPopover: (() => void) | null = null;

  // Serialized single-flight YAML write queue (prevents concurrent or redundant saves).
  let inFlightSave: Promise<void> | null = null;
  let queuedSaveRaw: string | null = null;
  let hasQueuedSave = false;

  const enqueueSave = (storedRaw: string): Promise<void> => {
    if (inFlightSave) {
      queuedSaveRaw = storedRaw;
      hasQueuedSave = true;
      return inFlightSave;
    }
    if (storedRaw === lastSavedRaw) return Promise.resolve();
    const run = async (firstRaw: string): Promise<void> => {
      try {
        lastSavedRaw = firstRaw;
        await save(firstRaw);
        while (hasQueuedSave) {
          const next = queuedSaveRaw as string;
          hasQueuedSave = false;
          queuedSaveRaw = null;
          if (next === lastSavedRaw) continue;
          lastSavedRaw = next;
          await save(next);
        }
      } finally {
        inFlightSave = null;
      }
    };
    inFlightSave = run(storedRaw);
    return inFlightSave;
  };

  const field = parent.createDiv({ cls: "feuillets-document-date-field" });
  const inputCls = [options.cls, "feuillets-document-date-input"].filter(Boolean).join(" ");
  const inputAttr: Record<string, string> = {
    placeholder: options.placeholder,
    "aria-label": t("board.col.date"),
  };
  if (!showTrigger) {
    inputAttr["aria-haspopup"] = "dialog";
    inputAttr["aria-expanded"] = "false";
  }
  const input = field.createEl("input", {
    type: "text",
    cls: inputCls,
    attr: inputAttr,
  });
  let trigger: HTMLButtonElement | null = null;
  if (showTrigger) {
    trigger = field.createEl("button", {
      type: "button",
      cls: "clickable-icon feuillets-document-date-trigger",
      attr: {
        "aria-label": t("documentDate.pickDate"),
        title: t("documentDate.pickDate"),
        "aria-haspopup": "dialog",
        "aria-expanded": "false",
      },
    });
    setIcon(trigger, "calendar");
  }
  const ariaControl: HTMLElement = trigger ?? input;

  const setClass = (el: HTMLElement, cls: string, active: boolean): void => {
    if (typeof el.toggleClass === "function") el.toggleClass(cls, active);
    else if (active && typeof el.addClass === "function") el.addClass(cls);
    else if (!active && typeof el.removeClass === "function") el.removeClass(cls);
    else el.classList?.toggle(cls, active);
  };

  const displayFormat = options.format ?? "long";
  const applyPresentation = (doc: DocumentDate, showRaw: boolean): void => {
    const nextText = showRaw ? draftRaw : formatDisplayValue(doc, displayFormat);
    if (input.value !== nextText) input.value = nextText;
    setClass(field, "is-empty", !showRaw && !doc.raw);
    if (doc.kind === "invalid") {
      setClass(field, "is-invalid", true);
      input.title = t("sheetFilters.date.invalid");
    } else {
      setClass(field, "is-invalid", false);
      input.title = formatDisplayValue(doc, displayFormat);
    }
  };

  applyPresentation(committed, false);

  const readDraft = (raw: string): DocumentDate =>
    raw === committed.raw ? committed : readDocumentDate(raw, getLocale());

  const beginSession = (): void => {
    if (sessionActive) return;
    sessionActive = true;
    sessionInitialRaw = committed.raw;
  };

  const commitDraft = (rawValue: string, showFormatted = true): Promise<void> | undefined => {
    const nextRaw = rawValue.trim();
    if (nextRaw === committed.raw) {
      draftRaw = nextRaw;
      if (showFormatted) applyPresentation(committed, false);
      return inFlightSave ?? undefined;
    }
    const storedRaw = normalizeDocumentDateInput(nextRaw, getLocale());
    if (storedRaw === committed.raw) {
      draftRaw = committed.raw;
      if (showFormatted) applyPresentation(committed, false);
      return inFlightSave ?? undefined;
    }
    committed = readDocumentDate(storedRaw);
    draftRaw = committed.raw;
    if (showFormatted) applyPresentation(committed, false);
    return enqueueSave(storedRaw);
  };

  const endSession = async (shouldCommit: boolean): Promise<void> => {
    if (!sessionActive) return;
    const initial = sessionInitialRaw;
    sessionActive = false;
    if (shouldCommit) {
      const pending = commitDraft(draftRaw, true);
      if (pending) await pending;
      if (committed.raw !== initial) {
        await options.onAfterValidate?.();
      }
      return;
    }
    draftRaw = initial;
    isEditingInput = false;
    committed = readDocumentDate(initial);
    applyPresentation(committed, false);
    if (lastSavedRaw !== initial || hasQueuedSave) {
      await enqueueSave(initial);
    }
  };

  const openPopover = ({ focusDateInput = true }: { focusDateInput?: boolean } = {}): void => {
    if (popover) return;
    if (activePopover && activePopover.field !== field) {
      activePopover.close(true);
    }
    beginSession();

    const doc = field.ownerDocument;
    const win = doc?.defaultView ?? (typeof window !== "undefined" ? window : null);
    const mountParent = doc?.body ?? parent;

    const pop = mountParent.createDiv({
      cls: "feuillets-document-date-popover",
      attr: {
        role: "dialog",
        "aria-label": t("documentDate.pickDate"),
        lang: dateLocale(getLocale()),
      },
    });
    popover = pop;
    field.addClass("is-popover-open");
    ariaControl.setAttr("aria-expanded", "true");

    const dateRow = pop.createDiv({ cls: "feuillets-document-date-popover-row" });
    const dateInput = dateRow.createEl("input", {
      type: "date",
      cls: "feuillets-document-date-native-date",
      attr: { "aria-label": t("documentDate.pickDate") },
    });
    const todayBtn = dateRow.createEl("button", {
      type: "button",
      cls: "feuillets-document-date-today",
      text: t("sheetFilters.date.today"),
    });

    const timeRow = pop.createDiv({ cls: "feuillets-document-date-popover-row feuillets-document-date-time-row" });
    const timeIcon = timeRow.createSpan({
      cls: "feuillets-document-date-popover-icon",
      attr: { "aria-hidden": "true", title: t("documentDate.optionalTime") },
    });
    setIcon(timeIcon, "clock");
    const timeInput = timeRow.createEl("input", {
      type: "time",
      cls: "feuillets-document-date-native-time",
      attr: {
        "aria-label": t("documentDate.optionalTime"),
        title: t("documentDate.optionalTime"),
      },
    });
    const clearTimeBtn = timeRow.createEl("button", {
      type: "button",
      cls: "clickable-icon feuillets-document-date-time-clear",
      attr: {
        "aria-label": t("documentDate.clearTime"),
        title: t("documentDate.clearTime"),
      },
    });
    setIcon(clearTimeBtn, "x");

    const sync = (raw: string): void => {
      const parsed = readDraft(raw);
      if (parsed.kind !== "valid" || parsed.value.precision !== "day" || parsed.value.year < 1) {
        dateInput.value = "";
        timeInput.value = "";
        timeInput.disabled = true;
        setHiddenState(clearTimeBtn, true);
        return;
      }
      const { year, month, day, hour, minute } = parsed.value;
      dateInput.value = [
        String(year).padStart(4, "0"),
        String(month).padStart(2, "0"),
        String(day).padStart(2, "0"),
      ].join("-");
      timeInput.disabled = false;
      timeInput.value = hour === undefined
        ? ""
        : `${String(hour).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}`;
      setHiddenState(clearTimeBtn, !timeInput.value);
    };

    const applyNativeSelection = (): void => {
      const hasDate = Boolean(dateInput.value);
      timeInput.disabled = !hasDate;
      if (!hasDate) timeInput.value = "";
      setHiddenState(clearTimeBtn, !timeInput.value);
      const nextRaw = hasDate
        ? (timeInput.value ? `${dateInput.value} ${timeInput.value}` : dateInput.value)
        : "";
      draftRaw = nextRaw;
      if (isEditingInput) {
        isEditingInput = false;
        if (doc?.activeElement === input) dateInput.focus?.();
      }
      void commitDraft(nextRaw, true);
    };

    pop.addEventListener("pointerdown", () => {
      pointerInPopover = true;
      queueMicrotask(() => { pointerInPopover = false; });
    });

    dateInput.addEventListener("change", applyNativeSelection);
    timeInput.addEventListener("change", applyNativeSelection);
    todayBtn.addEventListener("pointerdown", (event) => event.preventDefault());
    todayBtn.addEventListener("click", () => {
      dateInput.value = localCalendarDate(new Date());
      applyNativeSelection();
    });
    clearTimeBtn.addEventListener("pointerdown", (event) => event.preventDefault());
    clearTimeBtn.addEventListener("click", () => {
      timeInput.value = "";
      applyNativeSelection();
    });

    const reposition = (): void => {
      if (!popover) return;
      if ("isConnected" in field && field.isConnected === false) {
        teardown();
        return;
      }
      if (typeof field.getBoundingClientRect !== "function") return;
      const anchorRect = field.getBoundingClientRect();
      const popRect = typeof pop.getBoundingClientRect === "function"
        ? pop.getBoundingClientRect()
        : { width: DEFAULT_POPOVER_WIDTH, height: DEFAULT_POPOVER_HEIGHT };
      const viewport = {
        width: win?.innerWidth ?? 1024,
        height: win?.innerHeight ?? 768,
      };
      const pos = resolveDatePopoverPosition(
        anchorRect,
        {
          width: popRect.width || DEFAULT_POPOVER_WIDTH,
          height: popRect.height || DEFAULT_POPOVER_HEIGHT,
        },
        viewport,
      );
      if (pop.style) {
        pop.style.left = `${pos.left}px`;
        pop.style.top = `${pos.top}px`;
      }
    };

    const closeAndEnd = (shouldCommit: boolean): void => {
      if (!popover) return;
      if (shouldCommit && isEditingInput) {
        draftRaw = input.value;
        isEditingInput = false;
      }
      teardown();
      void endSession(shouldCommit);
    };

    const handleOutsidePointerDown = (event: Event): void => {
      const target = event.target;
      if (containsNode(pop, target) || containsNode(field, target)) return;
      closeAndEnd(true);
    };

    const handleDocumentFocusIn = (event: Event): void => {
      const target = event.target;
      if (!target || containsNode(pop, target) || containsNode(field, target)) return;
      closeAndEnd(true);
    };

    const handleResize = (): void => {
      reposition();
    };

    const teardown = (): void => {
      if (!popover) return;
      const current = popover;
      popover = null;
      pointerInPopover = false;
      focusPopoverDate = null;
      syncPopover = null;
      teardownPopover = null;
      if (activePopover?.field === field) activePopover = null;

      doc?.removeEventListener?.("pointerdown", handleOutsidePointerDown, true);
      doc?.removeEventListener?.("focusin", handleDocumentFocusIn);
      doc?.removeEventListener?.("scroll", handleResize, true);
      win?.removeEventListener?.("resize", handleResize);

      current.remove();
      field.removeClass("is-popover-open");
      ariaControl.setAttr("aria-expanded", "false");
    };

    focusPopoverDate = () => {
      dateInput.focus?.();
    };
    syncPopover = sync;
    teardownPopover = teardown;
    activePopover = {
      field,
      close: (commitOnClose) => {
        if (commitOnClose) closeAndEnd(true);
        else {
          teardown();
          sessionActive = false;
          isEditingInput = false;
        }
      },
    };

    pop.addEventListener("keydown", (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        teardown();
        void endSession(false);
        ariaControl.focus?.();
      } else if (event.key === "Enter") {
        event.preventDefault();
        event.stopPropagation();
        closeAndEnd(true);
        if (trigger) trigger.focus?.();
      }
    });

    doc?.addEventListener?.("pointerdown", handleOutsidePointerDown, true);
    doc?.addEventListener?.("focusin", handleDocumentFocusIn);
    doc?.addEventListener?.("scroll", handleResize, true);
    win?.addEventListener?.("resize", handleResize);

    sync(draftRaw);
    reposition();
    if (focusDateInput) dateInput.focus?.();
  };

  input.addEventListener("click", (event) => {
    event.stopPropagation();
    if (!showTrigger && !popover) {
      if (isEditingInput) draftRaw = input.value;
      openPopover({ focusDateInput: false });
    }
  });

  input.addEventListener("focus", () => {
    beginSession();
    isEditingInput = true;
    field.removeClass("is-empty");
    if (input.value !== draftRaw) input.value = draftRaw;
  });

  input.addEventListener("input", () => {
    draftRaw = input.value;
    syncPopover?.(draftRaw);
  });

  input.addEventListener("keydown", (event: KeyboardEvent) => {
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      draftRaw = input.value;
      isEditingInput = false;
      teardownPopover?.();
      input.blur?.();
      void endSession(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      isEditingInput = false;
      teardownPopover?.();
      void endSession(false);
      input.blur?.();
    } else if (!showTrigger && (event.key === "ArrowDown" || event.key === "F4")) {
      event.preventDefault();
      event.stopPropagation();
      draftRaw = input.value;
      if (!popover) openPopover({ focusDateInput: true });
      else focusPopoverDate?.();
    }
  });

  input.addEventListener("blur", (event: FocusEvent) => {
    if (!isEditingInput) return;
    draftRaw = input.value;
    isEditingInput = false;
    const next = event.relatedTarget;
    if (pointerInPopover || containsNode(field, next) || containsNode(popover, next)) {
      applyPresentation(readDraft(draftRaw), false);
      return;
    }
    teardownPopover?.();
    void endSession(true);
  });

  if (trigger) {
    trigger.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });

    trigger.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (isEditingInput) {
        draftRaw = input.value;
        isEditingInput = false;
        applyPresentation(readDraft(draftRaw), false);
      }
      if (popover) {
        teardownPopover?.();
        void endSession(true);
        trigger.focus?.();
      } else {
        openPopover({ focusDateInput: true });
      }
    });
  }

  return field;
}
