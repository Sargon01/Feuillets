import { Notice, Platform, type App, type Menu, type MenuItem } from "obsidian";
import { t } from "../i18n/index.js";
import { IMAGE_WIDTH_PCT_MAX, IMAGE_WIDTH_PCT_MIN, type BlockFrameMode, type ImageLayoutPlacement, type ImageLayoutProperties, type ParagraphLayoutProperties } from "../services/layout-store.js";
import type { BlockAnswerValue } from "../services/document-layout-actions.js";
import { promptText } from "./basic-modals.js";

type SubmenuItem = MenuItem & { setSubmenu?: () => Menu; setIsLabel?: (isLabel: boolean) => MenuItem };
export const IMAGE_WIDTH_PRESETS = [25, 33, 50, 66, 75, 100] as const;

export interface LayoutMenuState {
  pagination: boolean;
  keepWithNext?: boolean;
  pairWithNext?: boolean;
  canPairWithNext?: boolean;
  blockFrame?: BlockFrameMode;
  paragraph?: ParagraphLayoutProperties;
  image?: ImageLayoutProperties;
  question?: { mode: "default" | "lines" | "space"; lines?: number; amount?: number; unit?: "lh" | "mm" } | null;
  blockAnswers?: BlockAnswerValue | null;
}

export interface LayoutDirectiveMenuActions {
  pageBreak: () => Promise<void>;
  keepWithNext?: () => Promise<void>;
  pairWithNext?: () => Promise<void>;
  blockFrame?: (frame: BlockFrameMode | undefined) => Promise<void>;
  answer: () => void;
  blockAnswers?: (value: BlockAnswerValue) => Promise<void>;
  blockAnswersCustom?: (mode: "lines" | "space") => void;
  property?: (patch: ParagraphLayoutProperties) => Promise<void>;
  image?: (patch: ImageLayoutProperties) => Promise<void>;
  customImageWidth?: (current?: number) => Promise<void> | void;
  reset?: () => Promise<void>;
  resetQuestion?: () => Promise<void>;
}

export interface LayoutDirectiveMenuOptions {
  paragraph?: boolean;
  image?: boolean;
  nestedImage?: boolean;
  questionsBlock?: boolean;
  pairWithNext?: boolean;
  semanticRole?: boolean;
  wrapped?: boolean;
  headerTitle?: string;
  initialState?: LayoutMenuState;
}

interface LayoutMenuAction {
  title: string;
  checked?: (state: LayoutMenuState) => boolean;
  disabled?: (state: LayoutMenuState) => boolean;
  warning?: boolean;
  run: () => Promise<void> | void;
}
interface LayoutMenuGroup { title: string; icon?: string; children: LayoutMenuEntry[]; }
interface LayoutMenuSeparator { separator: true; }
type LayoutMenuEntry = LayoutMenuAction | LayoutMenuGroup | LayoutMenuSeparator;
interface LayoutMenuCheck {
  item: MenuItem;
  checked?: (state: LayoutMenuState) => boolean;
  disabled?: (state: LayoutMenuState) => boolean;
}

export function hasActiveImageOverride(state: LayoutMenuState): boolean {
  return Boolean(state.image && (
    state.image.widthPct !== undefined
    || state.image.alignment !== undefined
    || state.image.placement !== undefined
  ));
}

export function hasActiveQuestionOverride(state: LayoutMenuState): boolean {
  return Boolean(state.question && state.question.mode !== "default");
}

export function hasActiveBlockOverride(state: LayoutMenuState): boolean {
  if (state.pagination || state.keepWithNext || state.pairWithNext || state.blockFrame !== undefined) return true;
  if (state.blockAnswers && state.blockAnswers.mode !== "default") return true;
  if (state.paragraph && (
    state.paragraph.alignment !== undefined
    || state.paragraph.firstLineIndentPt !== undefined
    || state.paragraph.spacingBeforePt !== undefined
    || state.paragraph.spacingAfterPt !== undefined
  )) return true;
  if (hasActiveImageOverride(state)) return true;
  return false;
}

export function hasActiveLayoutOverride(state: LayoutMenuState): boolean {
  return hasActiveBlockOverride(state) || hasActiveQuestionOverride(state);
}

/** Electron copies item states when Obsidian shows a native menu. Prepare
 * this menu instance before that copy, retaining the host's native display,
 * position, document and synchronous return value. */
export function waitForLayoutMenuState(menu: Menu, ready: Promise<void>): void {
  const showAtPosition = menu.showAtPosition.bind(menu);
  menu.showAtPosition = (position, doc) => {
    void ready.then(() => {
      menu.showAtPosition = showAtPosition;
      showAtPosition(position, doc);
    });
    return menu;
  };
}

function flatActions(entries: LayoutMenuEntry[], prefix: string): LayoutMenuAction[] {
  return entries.flatMap((entry) => {
    if ("separator" in entry) return [];
    const title = `${prefix} : ${entry.title}`;
    return "children" in entry ? flatActions(entry.children, title) : [{ ...entry, title }];
  });
}

function configureAction(item: MenuItem, entry: LayoutMenuAction, checks: LayoutMenuCheck[]): void {
  item.setTitle(entry.title).setDisabled(true).onClick(entry.run);
  if (entry.warning && typeof item.setWarning === "function") item.setWarning(true);
  checks.push({ item, checked: entry.checked, disabled: entry.disabled });
}

/** Use the same optional native submenu API as the footnote menu. Older
 * Obsidian versions receive fully labelled, immediately usable actions. */
function addEntries(menu: Menu, entries: LayoutMenuEntry[], checks: LayoutMenuCheck[], prefix = ""): void {
  for (const entry of entries) {
    if ("separator" in entry) {
      menu.addSeparator();
      continue;
    }
    const title = prefix ? `${prefix} : ${entry.title}` : entry.title;
    if ("children" in entry) {
      let supported = false;
      const fallback = flatActions(entry.children, title);
      if (!fallback.length) continue;
      menu.addItem((item) => {
        if (entry.icon) item.setIcon(entry.icon);
        const submenuItem = item as SubmenuItem;
        if (!Platform.isMobile && typeof submenuItem.setSubmenu === "function") {
          supported = true;
          item.setTitle(title);
          addEntries(submenuItem.setSubmenu(), entry.children, checks);
        } else {
          configureAction(item, fallback[0], checks);
        }
      });
      if (!supported) addEntries(menu, fallback.slice(1), checks);
    } else {
      menu.addItem((item) => {
        configureAction(item, { ...entry, title }, checks);
      });
    }
  }
}

function answerAreaTitle(question: LayoutMenuState["question"]): string {
  if (!question || question.mode === "default") return t("editorMenu.layout.answerArea");
  if (question.mode === "lines") {
    if (question.lines === 0) return t("editorMenu.layout.answerAreaNone");
    if (question.lines !== undefined) return t("editorMenu.layout.answerAreaLines", { count: String(question.lines) });
  }
  if (question.mode === "space" && question.amount && question.unit) {
    return t("editorMenu.layout.answerAreaSpace", { amount: String(question.amount), unit: question.unit });
  }
  return t("editorMenu.layout.answerArea");
}

function isSidePlacement(placement: ImageLayoutPlacement | undefined): boolean {
  return placement === "side-left" || placement === "side-right";
}

function buildBlockAnswersSubmenu(
  title: string,
  actions: LayoutDirectiveMenuActions,
  initial: LayoutMenuState | undefined,
): LayoutMenuGroup {
  const current = initial?.blockAnswers;
  const linesTitle = current?.mode === "lines" && current.lines !== undefined
    ? t("editorMenu.layout.blockAnswersLinesValue", { count: String(current.lines) })
    : t("editorMenu.layout.blockAnswersLines");
  const spaceTitle = current?.mode === "space" && current.amount && current.unit
    ? t("editorMenu.layout.blockAnswersSpaceValue", { amount: String(current.amount), unit: current.unit })
    : t("editorMenu.layout.blockAnswersSpace");
  const children: LayoutMenuEntry[] = [
    {
      title: t("editorMenu.layout.blockAnswersAuto"),
      checked: (state) => !state.blockAnswers || state.blockAnswers.mode === "default",
      run: () => actions.blockAnswers?.({ mode: "default" }),
    },
    {
      title: t("editorMenu.layout.blockAnswersNone"),
      checked: (state) => state.blockAnswers?.mode === "none",
      run: () => actions.blockAnswers?.({ mode: "none" }),
    },
  ];
  if (actions.blockAnswersCustom) {
    children.push(
      {
        title: linesTitle,
        checked: (state) => state.blockAnswers?.mode === "lines",
        run: () => actions.blockAnswersCustom?.("lines"),
      },
      {
        title: spaceTitle,
        checked: (state) => state.blockAnswers?.mode === "space",
        run: () => actions.blockAnswersCustom?.("space"),
      },
    );
  }
  return { title, children };
}

export function buildLayoutDirectiveMenu(
  menu: Menu,
  answer: boolean,
  actions: LayoutDirectiveMenuActions,
  paragraphOrOptions: boolean | LayoutDirectiveMenuOptions = false,
): (state: LayoutMenuState) => void {
  const options: LayoutDirectiveMenuOptions = typeof paragraphOrOptions === "boolean"
    ? { paragraph: paragraphOrOptions }
    : paragraphOrOptions;
  const paragraph = Boolean(options.paragraph);
  const nestedImage = Boolean(options.nestedImage && actions.image);
  const image = Boolean((options.image || nestedImage) && actions.image);
  const questionsBlock = Boolean(options.questionsBlock && actions.blockAnswers);
  const wrapped = options.wrapped ?? true;
  const initial = options.initialState;
  const entries: LayoutMenuEntry[] = [];

  if (paragraph && !nestedImage) {
    entries.push({ title: t("editorMenu.layout.alignment"), children: ([undefined, "left", "center", "right", "justify"] as const).map((alignment) => ({
      title: t(alignment ? `editorMenu.layout.${alignment}` : "editorMenu.layout.default"),
      checked: (state: LayoutMenuState) => state.paragraph?.alignment === alignment,
      run: () => actions.property?.({ alignment }),
    })) });
    const amounts = (key: "firstLineIndentPt" | "spacingBeforePt" | "spacingAfterPt", values: readonly (number | undefined)[]): LayoutMenuEntry[] => values.map((value) => ({
      title: value === undefined ? t("editorMenu.layout.default") : value === 0 ? t("editorMenu.layout.none") : t(key === "firstLineIndentPt" ? "editorMenu.layout.indentPt" : "editorMenu.layout.points", { value: String(value) }),
      checked: (state) => state.paragraph?.[key] === value,
      run: () => actions.property?.({ [key]: value }),
    }));
    entries.push(
      { title: t("editorMenu.layout.indent"), children: amounts("firstLineIndentPt", [undefined, 0, 12, 18]) },
      { title: t("editorMenu.layout.spacing"), children: [
        { title: t("editorMenu.layout.before"), children: amounts("spacingBeforePt", [undefined, 0, 6, 12]) },
        { title: t("editorMenu.layout.after"), children: amounts("spacingAfterPt", [undefined, 0, 6, 12]) },
      ] },
    );
  }

  if (image) {
    const isCustomWidth = (widthPct: number | undefined): boolean => widthPct !== undefined
      && !(IMAGE_WIDTH_PRESETS as readonly number[]).includes(widthPct);
    const widthChildren: LayoutMenuEntry[] = [
      {
        title: t("editorMenu.layout.imageWidthAuto"),
        checked: (state) => state.image?.widthPct === undefined,
        run: () => actions.image?.({ widthPct: undefined }),
      },
      ...IMAGE_WIDTH_PRESETS.map((widthPct): LayoutMenuAction => ({
        title: `${widthPct} %`,
        checked: (state) => state.image?.widthPct === widthPct,
        run: () => actions.image?.({ widthPct }),
      })),
    ];
    if (actions.customImageWidth) {
      const activeCustom = initial?.image?.widthPct;
      widthChildren.push({
        title: isCustomWidth(activeCustom)
          ? t("editorMenu.layout.imageWidthCustomValue", { value: String(activeCustom) })
          : t("editorMenu.layout.imageWidthCustom"),
        checked: (state) => isCustomWidth(state.image?.widthPct),
        run: () => actions.customImageWidth?.(activeCustom),
      });
    }
    entries.push({ title: t("editorMenu.layout.imageWidth"), children: widthChildren });

    if (nestedImage || !isSidePlacement(initial?.image?.placement)) {
      entries.push({
        title: t("editorMenu.layout.alignment"),
        children: ([undefined, "left", "center", "right"] as const).map((alignment): LayoutMenuAction => ({
          title: alignment ? t(`editorMenu.layout.${alignment}`) : t("editorMenu.layout.imageWidthAuto"),
          checked: (state) => state.image?.alignment === alignment,
          disabled: (state) => !nestedImage && isSidePlacement(state.image?.placement),
          run: () => actions.image?.({ alignment }),
        })),
      });
    }

    if (!nestedImage) {
      const placements: ReadonlyArray<{ value: ImageLayoutPlacement | undefined; key: string }> = [
        { value: undefined, key: "editorMenu.layout.imagePlacementAuto" },
        { value: "stacked", key: "editorMenu.layout.imagePlacementStacked" },
        { value: "side-left", key: "editorMenu.layout.imagePlacementSideLeft" },
        { value: "side-right", key: "editorMenu.layout.imagePlacementSideRight" },
      ];
      entries.push({
        title: t("editorMenu.layout.imagePlacement"),
        children: placements.map(({ value, key }): LayoutMenuAction => ({
          title: t(key),
          checked: (state) => state.image?.placement === value,
          run: () => actions.image?.({ placement: value }),
        })),
      });
    }
  }

  if (nestedImage) {
    if (actions.reset && (!initial || hasActiveImageOverride(initial))) {
      entries.push({ separator: true });
      entries.push({
        title: t("editorMenu.layout.resetImage"),
        warning: true,
        disabled: (state) => !hasActiveImageOverride(state),
        run: actions.reset,
      });
    }
  } else {
    if (answer && !wrapped) {
      entries.push({
        title: answerAreaTitle(initial?.question),
        checked: (state) => hasActiveQuestionOverride(state),
        run: actions.answer,
      });
    }
    if (questionsBlock && !wrapped) {
      entries.push(buildBlockAnswersSubmenu(
        answer ? t("editorMenu.layout.blockAnswersOfBlock") : t("editorMenu.layout.blockAnswers"),
        actions,
        initial,
      ));
    }

    if (!wrapped && entries.length > 0) entries.push({ separator: true });
    entries.push({ title: t("modal.layoutDirective.pageBreakBefore"), checked: (state) => state.pagination, run: actions.pageBreak });
    if (answer && wrapped) {
      entries.push({
        title: answerAreaTitle(initial?.question),
        checked: (state) => hasActiveQuestionOverride(state),
        run: actions.answer,
      });
    }
    if (questionsBlock && wrapped) {
      entries.push(buildBlockAnswersSubmenu(
        answer ? t("editorMenu.layout.blockAnswersOfBlock") : t("editorMenu.layout.blockAnswers"),
        actions,
        initial,
      ));
    }
    if (actions.keepWithNext) {
      entries.push({
        title: t("editorMenu.layout.keepWithNext"),
        checked: (state) => Boolean(state.keepWithNext),
        run: actions.keepWithNext,
      });
    }
    if (options.pairWithNext && actions.pairWithNext && (!initial || initial.canPairWithNext || initial.pairWithNext)) {
      entries.push({
        title: t("editorMenu.layout.pairWithNext"),
        checked: (state) => Boolean(state.pairWithNext),
        disabled: (state) => !(state.canPairWithNext || state.pairWithNext),
        run: actions.pairWithNext,
      });
    }
    if (options.semanticRole && actions.blockFrame) {
      const frames: ReadonlyArray<{ value: BlockFrameMode | undefined; key: string }> = [
        { value: undefined, key: "editorMenu.layout.blockFrameInherit" },
        { value: "none", key: "editorMenu.layout.blockFrameNone" },
        { value: "border", key: "editorMenu.layout.blockFrameBorder" },
        { value: "tinted", key: "editorMenu.layout.blockFrameTinted" },
      ];
      entries.push({
        title: t("editorMenu.layout.blockFrame"),
        children: frames.map(({ value, key }): LayoutMenuAction => ({
          title: t(key),
          checked: (state) => state.blockFrame === value,
          run: () => actions.blockFrame?.(value),
        })),
      });
    }

    const showResetQuestion = Boolean(answer && actions.resetQuestion && (!initial || hasActiveQuestionOverride(initial)));
    const showResetBlock = Boolean(actions.reset && (!initial || hasActiveBlockOverride(initial)));
    if (showResetQuestion || showResetBlock) {
      entries.push({ separator: true });
      if (showResetQuestion) {
        entries.push({
          title: t("editorMenu.layout.resetQuestion"),
          warning: true,
          disabled: (state) => !hasActiveQuestionOverride(state),
          run: actions.resetQuestion!,
        });
      }
      if (showResetBlock) {
        entries.push({
          title: t("editorMenu.layout.reset"),
          warning: true,
          disabled: (state) => !hasActiveBlockOverride(state),
          run: actions.reset!,
        });
      }
    }
  }

  const checks: LayoutMenuCheck[] = [];
  if (wrapped) {
    addEntries(menu, [{ title: t("editorMenu.layoutDirective"), icon: "layout-panel-left", children: entries }], checks);
  } else {
    if (options.headerTitle) {
      menu.addItem((item) => {
        item.setTitle(options.headerTitle!);
        const labelItem = item as SubmenuItem;
        if (typeof labelItem.setIsLabel === "function") labelItem.setIsLabel(true);
      });
    }
    addEntries(menu, entries, checks);
  }

  const update = (state: LayoutMenuState): void => {
    checks.forEach(({ item, checked, disabled }) => {
      if (checked) item.setChecked(checked(state));
      item.setDisabled(disabled ? disabled(state) : false);
    });
  };
  if (initial) update(initial);
  return update;
}

export async function promptCustomImageWidthPct(app: App, current?: number): Promise<number | null> {
  const raw = await promptText(app, t("editorMenu.layout.imageWidthCustomPrompt"), current !== undefined ? String(current) : "");
  if (raw === null) return null;
  const cleaned = raw.trim().replace(/\s*%$/u, "");
  const parsed = Number(cleaned);
  if (!Number.isInteger(parsed) || parsed < IMAGE_WIDTH_PCT_MIN || parsed > IMAGE_WIDTH_PCT_MAX) {
    new Notice(t("editorMenu.layout.imageWidthInvalid"));
    return null;
  }
  return parsed;
}
