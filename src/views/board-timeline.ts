import { Menu, TFile, TFolder } from "obsidian";
import { stripMarkdown } from "../utils/core.js";
import { compareDocumentDates, datePrecisionKey, displayDocumentDate, readDocumentDate, type DocumentDate } from "../utils/document-date.js";
import { createDocumentDateEditor } from "../ui/document-date-editor.js";
import { addDateDisplayFormatSubmenu } from "../ui/date-format-menu.js";
import { parseChronologyProjection } from "../services/chronology-import.js";
import { getLocale, t } from "../i18n/index.js";

export type TimelineItem = {
  date: DocumentDate;
  file: TFile;
  milestone?: boolean;
  virtualEntry?: Readonly<{
    title: string;
    text: string;
    sourceStart: number;
    sourceEnd: number;
  }>;
};

export type TimelineRenderContext = {
  settings: Pick<FeuilletsSettings, "timelineOrder" | "timelineTagFilter" | "timelineScale">;
  dateDisplayFormat?: DateDisplayFormat;
  flattenFiles: (folder: TFolder) => TFile[];
  passesFilter: (file: TFile) => boolean;
  isFrontMatter: (file: TFile) => boolean;
  fm: (file: TFile) => SceneFrontmatter;
  getChronoFolders: () => readonly TFolder[];
  tagsOf: (file: TFile) => string[];
  readFile: (file: TFile) => Promise<string>;
  openFileRange: (file: TFile, start: number, end: number) => Promise<void>;
  shortTitleFor: (file: TFile) => string;
  setFm: (file: TFile, key: string, value: unknown) => Promise<void>;
  rerenderAfterDateEdit: () => Promise<void>;
  makeClickToEditFmArea: (parent: HTMLElement, file: TFile, key: string, placeholder: string, maxLines?: number) => HTMLElement;
  openFile: (file: TFile) => void;
};

export type TimelineOptionsContext = {
  settings: Pick<FeuilletsSettings, "timelineOrder" | "timelineTagFilter" | "timelineScale">;
  dateDisplayFormat?: DateDisplayFormat;
  setDateDisplayFormat?: (format: DateDisplayFormat) => Promise<void>;
  origin?: MouseEvent;
  getChronoFolders: () => readonly TFolder[];
  tagsOf: (file: TFile) => string[];
  saveSettings: () => Promise<void>;
  rerender: () => void;
};

async function collectTimelineItems(ctx: TimelineRenderContext, folder: TFolder): Promise<{ files: TFile[]; items: TimelineItem[] }> {
  const files = ctx.flattenFiles(folder).filter((file) => ctx.passesFilter(file) && !ctx.isFrontMatter(file));
  const items: TimelineItem[] = [];
  for (const file of files) {
    items.push({ file, date: readDocumentDate(ctx.fm(file).date) });
  }

  const seenResearchFilePaths = new Set<string>();
  for (const chronoFolder of ctx.getChronoFolders()) {
    const collect = async (current: TFolder): Promise<void> => {
      for (const child of current.children) {
        if (child instanceof TFolder) await collect(child);
        else if (child instanceof TFile && child.extension === "md") {
          if (seenResearchFilePaths.has(child.path)) continue;
          seenResearchFilePaths.add(child.path);
          const filter = ctx.settings.timelineTagFilter;
          if (filter && !ctx.tagsOf(child).includes(filter)) continue;
          if (child.basename.toLowerCase() === "chronology" || child.basename.toLowerCase() === "chronologie") {
            const source = await ctx.readFile(child);
            const projection = parseChronologyProjection(source);
            if (projection.ok) {
              for (const block of projection.blocks) {
                const date = readDocumentDate(block.date);
                if (date.kind === "valid") items.push({ file: child, milestone: true, virtualEntry: block, date });
              }
              continue;
            }
          }
          const date = readDocumentDate(ctx.fm(child).date);
          if (date.kind !== "missing") items.push({ file: child, milestone: true, date });
        }
      }
    };
    await collect(chronoFolder);
  }
  return { files, items };
}

function sortTimelineItems(items: TimelineItem[], files: TFile[], order: FeuilletsSettings["timelineOrder"]): void {
  if (order === "narratif") {
    const orderedItems = orderTimelineItemsNarratively(items, files);
    items.splice(0, items.length, ...orderedItems);
  } else {
    items.sort((a, b) => compareDocumentDates(a.date, b.date));
  }
}

function orderTimelineItemsNarratively(items: TimelineItem[], files: TFile[]): TimelineItem[] {
  const itemsByPath = new Map<string, TimelineItem>();
  for (const item of items) {
    if (!item.milestone) itemsByPath.set(item.file.path, item);
  }

  const manuscriptItems: TimelineItem[] = [];
  for (const file of files) {
    const item = itemsByPath.get(file.path);
    if (item) manuscriptItems.push(item);
  }

  const manuscriptDays = new Set<number>();
  for (const { date } of manuscriptItems) if (date.kind === "valid") manuscriptDays.add(datePrecisionKey(date.value));

  const anchoredMilestones = new Map<number, TimelineItem[]>();
  const unanchoredMilestones: TimelineItem[] = [];
  for (const item of items) {
    if (!item.milestone) continue;
    const key = item.date.kind === "valid" ? datePrecisionKey(item.date.value) : null;
    if (key !== null && manuscriptDays.has(key)) {
      const milestones = anchoredMilestones.get(key) ?? [];
      milestones.push(item);
      anchoredMilestones.set(key, milestones);
    } else {
      unanchoredMilestones.push(item);
    }
  }

  const result: TimelineItem[] = [];
  const seenDays = new Set<number>();
  for (const item of manuscriptItems) {
    result.push(item);
    if (item.date.kind !== "valid") continue;
    const key = datePrecisionKey(item.date.value);
    if (!seenDays.has(key)) {
      result.push(...(anchoredMilestones.get(key) ?? []));
      seenDays.add(key);
    }
  }
  result.push(...unanchoredMilestones);
  return result;
}

type TimelineScale = "siecle" | "annee" | "mois" | "jour" | "aucune";

function timelineScalePeriod(item: TimelineItem, scaleValue: string | undefined): { key: string; label: string } | null {
  const scale: TimelineScale = scaleValue === "siecle" || scaleValue === "annee" || scaleValue === "mois" || scaleValue === "jour" || scaleValue === "aucune"
    ? scaleValue
    : scaleValue === undefined || scaleValue === ""
      ? "annee"
      : "aucune";
  if (scale === "aucune") return null;
  if (item.date.kind !== "valid") return { key: item.date.kind, label: t(`sheetFilters.date.${item.date.kind}`) };
  const { year, month, day, precision } = item.date.value;
  const mo = precision === "year" ? 0 : month;
  const d = precision === "day" ? day : 0;
  if (scale === "annee") {
    const label = String(year);
    return { key: `year:${label}`, label };
  }
  if (scale === "mois") {
    if (mo > 0) {
      const label = `${year}-${String(mo).padStart(2, "0")}`;
      return { key: `month:${label}`, label };
    }
    const label = String(year);
    return { key: `year:${label}`, label };
  }
  if (scale === "jour") {
    if (mo === 0) {
      const label = String(year);
      return { key: `year:${label}`, label };
    }
    const month = `${year}-${String(mo).padStart(2, "0")}`;
    if (d === 0) return { key: `month:${month}`, label: month };
    const label = `${month}-${String(d).padStart(2, "0")}`;
    return { key: `day:${label}`, label };
  }
  if (year > 0) {
    const start = Math.floor((year - 1) / 100) * 100 + 1;
    const end = start + 99;
    const label = `${start}–${end}`;
    return { key: `century:${start}`, label };
  }
  const end = Math.ceil(year / 100) * 100 - 1;
  const start = end - 99;
  const label = `${start}–${end}`;
  return { key: `century:${start}`, label };
}

export async function renderBoardTimeline(container: HTMLElement, folder: TFolder, ctx: TimelineRenderContext): Promise<void> {
  const collected = await collectTimelineItems(ctx, folder);
  sortTimelineItems(collected.items, collected.files, ctx.settings.timelineOrder);

  if (collected.items.length === 0) {
    container.createDiv({ cls: "feuillets-empty", text: t("board.timeline.empty") });
    return;
  }

  const timeline = container.createDiv({ cls: "feuillets-timeline" });
  let previousPeriodKey: string | undefined;
  for (const item of collected.items) {
    const period = timelineScalePeriod(item, ctx.settings.timelineScale);
    if (period && period.key !== previousPeriodKey) {
      timeline.createDiv({ cls: "feuillets-timeline-year", text: period.label });
      previousPeriodKey = period.key;
    }
    const row = timeline.createDiv({ cls: item.milestone ? "feuillets-timeline-item feuillets-timeline-milestone" : "feuillets-timeline-item" });
    const dateContainer = row.createDiv({ cls: "feuillets-timeline-date" });
    const cls = "feuillets-timeline-date-display";
    if (item.virtualEntry) {
      dateContainer.createDiv({ cls, text: displayDocumentDate(item.date, getLocale(), ctx.dateDisplayFormat) });
    } else {
      createDocumentDateEditor(dateContainer, ctx.fm(item.file).date, async (raw) => {
        await ctx.setFm(item.file, "date", raw);
      }, {
        cls,
        placeholder: t("sheetFilters.date.missing"),
        showTrigger: false,
        format: ctx.dateDisplayFormat,
        onAfterValidate: () => ctx.rerenderAfterDateEdit(),
      });
    }

    row.createDiv({ cls: "feuillets-timeline-dot" });
    const body = row.createDiv({ cls: "feuillets-timeline-body" });
    const head = body.createDiv({ cls: "feuillets-timeline-head" });
    const title = head.createSpan({ cls: "feuillets-timeline-title", text: item.virtualEntry?.title || ctx.shortTitleFor(item.file) });
    title.addEventListener("click", () => {
      if (item.virtualEntry) void ctx.openFileRange(item.file, item.virtualEntry.sourceStart, item.virtualEntry.sourceEnd);
      else ctx.openFile(item.file);
    });
    const synopsisHost = body.createDiv({ cls: "feuillets-timeline-syn" });
    if (item.virtualEntry) {
      synopsisHost.createDiv({ cls: "feuillets-flat-text-cell", text: stripMarkdown(item.virtualEntry.text) || "—" });
    } else {
      ctx.makeClickToEditFmArea(synopsisHost, item.file, "synopsis", "—", 6);
    }
  }
}

export function buildBoardTimelineOptionsMenu(menu: Menu, ctx: TimelineOptionsContext): void {
  const { settings } = ctx;
  menu.addItem((item) => item.setTitle(t("board.options.timelineHeader")).setDisabled(true));
  for (const [value, label] of [["chrono", t("board.options.chronoOrder")], ["narratif", t("board.options.narrativeOrder")]]) {
    menu.addItem((item) => item.setTitle(label).setChecked(settings.timelineOrder === value).onClick(async () => {
      settings.timelineOrder = value;
      await ctx.saveSettings();
      ctx.rerender();
    }));
  }
  menu.addSeparator();
  menu.addItem((item) => item.setTitle(t("board.options.allMilestones")).setChecked(!settings.timelineTagFilter).onClick(async () => {
    settings.timelineTagFilter = "";
    await ctx.saveSettings();
    ctx.rerender();
  }));
  const tags = new Set<string>();
  const collect = (folder: TFolder): void => {
    for (const child of folder.children) {
      if (child instanceof TFolder) collect(child);
      else if (child instanceof TFile && child.extension === "md") {
        for (const tag of ctx.tagsOf(child)) tags.add(tag);
      }
    }
  };
  for (const chronoFolder of ctx.getChronoFolders()) collect(chronoFolder);
  const collator = new Intl.Collator("fr");
  for (const tag of [...tags].sort((a, b) => collator.compare(a, b))) {
    menu.addItem((item) => item.setTitle(`#${tag}`).setChecked(settings.timelineTagFilter === tag).onClick(async () => {
      settings.timelineTagFilter = tag;
      await ctx.saveSettings();
      ctx.rerender();
    }));
  }
  menu.addSeparator();
  for (const [value, label] of [
    ["siecle", t("board.options.scaleCentury")],
    ["annee", t("board.options.scaleYear")],
    ["mois", t("board.options.scaleMonth")],
    ["jour", t("board.options.scaleDay")],
    ["aucune", t("board.options.scaleNone")],
  ]) {
    menu.addItem((item) => item.setTitle(label).setChecked((settings.timelineScale || "annee") === value).onClick(async () => {
      settings.timelineScale = value;
      await ctx.saveSettings();
      ctx.rerender();
    }));
  }
  if (ctx.setDateDisplayFormat) {
    menu.addSeparator();
    addDateDisplayFormatSubmenu(menu, ctx.dateDisplayFormat ?? "long", ctx.setDateDisplayFormat, ctx.origin);
  }
}
