import { StateEffect, StateField } from "@codemirror/state";
import { Decoration, EditorView, WidgetType } from "@codemirror/view";
import { editorInfoField } from "obsidian";

export type EditorCursorChange = {
  filePath: string;
  cursorOffset: number;
  view?: CursorEditorView;
  selectionSet?: boolean;
  focusChanged?: boolean;
  docChanged?: boolean;
};

export type EditorCursorListener = (change: EditorCursorChange) => void;

export type EditorCorrespondence = {
  path: string;
  caret?: number;
  from: number;
  to: number;
};

type CursorText = {
  lines: number;
  line(number: number): { number: number; from: number; length: number; text: string };
  lineAt(offset: number): { number: number; from: number; length: number; text: string };
  toString(): string;
};

type CursorEditorState = {
  doc: CursorText;
  selection: { main: { head: number; from: number; to: number; empty: boolean }; ranges: readonly unknown[] };
  field<T>(field: unknown, required?: boolean): T | undefined;
};

export type CursorEditorView = {
  state: CursorEditorState;
  dom: HTMLElement;
  scrollDOM: HTMLElement;
  hasFocus: boolean;
  coordsAtPos(offset: number): { top: number; bottom: number; left: number; right: number } | null;
  dispatch(spec: { selection?: { anchor: number }; effects?: unknown }): void;
};

type DecorationRange = { from: number; to: number };
type DecorationSet = { size: number };
type CorrespondenceEffect = {
  is(type: unknown): boolean;
  value: EditorCorrespondence | null;
};

const effects = StateEffect as { define<T>(): { of(value: T): unknown } };
const fields = StateField as {
  define<T>(spec: {
    create(): T;
    update(value: T, transaction: { docChanged: boolean; effects: CorrespondenceEffect[]; state: CursorEditorState }): T;
    provide(field: unknown): unknown;
  }): unknown;
};
const decorations = Decoration as {
  none: DecorationSet;
  mark(spec: { class: string }): { range(from: number, to: number): DecorationRange };
  widget(spec: { widget: WidgetType; side: number }): { range(at: number): DecorationRange };
  set(ranges: DecorationRange[], sort: boolean): DecorationSet;
};
const editorView = EditorView as {
  decorations: { from(field: unknown): unknown };
  scrollIntoView(offset: number, options: { y: "center"; x: "nearest" }): unknown;
  updateListener: { of(listener: (update: {
    view: CursorEditorView; state: CursorEditorState; selectionSet: boolean; focusChanged: boolean; docChanged: boolean;
  }) => void): unknown };
};

function filePathForCursorEditor(state: CursorEditorState): string | undefined {
  return state.field<{ file: { path: string } | null }>(editorInfoField, false)?.file?.path;
}

export function previewEditorScrollEffect(view: CursorEditorView, offset: number): unknown {
  const caret = view.coordsAtPos(offset);
  const visible = view.scrollDOM.getBoundingClientRect();
  if (caret && caret.bottom > visible.top && caret.top < visible.bottom
    && caret.right >= visible.left && caret.left <= visible.right) return undefined;
  return editorView.scrollIntoView(offset, { y: "center", x: "nearest" });
}

const setCorrespondence = effects.define<EditorCorrespondence | null>();

class CorrespondenceCaret extends WidgetType {
  toDOM(view?: CursorEditorView): HTMLElement {
    const caret = view?.dom.ownerDocument.createElement("span") ?? createSpan();
    caret.className = "cm-feuillets-preview-caret";
    caret.setAttribute("aria-hidden", "true");
    return caret;
  }
}

const word = decorations.mark({ class: "cm-feuillets-preview-word" });
const selection = decorations.mark({ class: "cm-feuillets-preview-selection" });
const caret = decorations.widget({ widget: new CorrespondenceCaret(), side: 1 });

export const editorCorrespondenceExtension = fields.define<DecorationSet>({
  create: () => decorations.none,
  update(value, transaction) {
    // Refuse to carry hints into a new document or over an edit.
    if (transaction.docChanged) value = decorations.none;
    for (const effect of transaction.effects) {
      if (!effect.is(setCorrespondence)) continue;
      const mark = effect.value;
      if (!mark || mark.path !== filePathForCursorEditor(transaction.state)) {
        value = decorations.none;
        continue;
      }
      const ranges: DecorationRange[] = [];
      if (mark.from < mark.to) ranges.push((mark.caret === undefined ? selection : word).range(mark.from, mark.to));
      if (mark.caret !== undefined) ranges.push(caret.range(mark.caret));
      value = decorations.set(ranges, true);
    }
    return value;
  },
  provide: (field) => editorView.decorations.from(field),
});

export function showEditorCorrespondence(view: CursorEditorView, mark: EditorCorrespondence | null): void {
  if (!view.dom.isConnected) return;
  const current = view.state.field<DecorationSet>(editorCorrespondenceExtension, false);
  if (!current || (!mark && !current.size)) return;
  view.dispatch({ effects: setCorrespondence.of(mark) });
}

export function createEditorCursorTrackingExtension(listener: EditorCursorListener) {
  return editorView.updateListener.of((update) => {
    if (!update.selectionSet && !update.focusChanged && !update.docChanged) return;
    const filePath = filePathForCursorEditor(update.view.state);
    if (!filePath) return;
    listener({
      filePath,
      cursorOffset: update.state.selection.main.head,
      view: update.view,
      selectionSet: update.selectionSet,
      focusChanged: update.focusChanged,
      docChanged: update.docChanged,
    });
  });
}
