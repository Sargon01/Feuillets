import { isolateHistory } from "@codemirror/commands";
import { ChangeSet, EditorSelection, Text } from "@codemirror/state";
import type { Editor } from "obsidian";
import type { FrenchTypographyEdit } from "../utils/core.js";
import { planManualTypography } from "../utils/manual-typography.js";

interface SelectionOffsets { anchor: number; head: number }
interface NativeTypographyView {
  state: {
    doc: Text;
    readOnly: boolean;
    selection: { ranges: readonly SelectionOffsets[]; mainIndex: number };
  };
  dispatch(spec: {
    changes: ChangeSet;
    selection: EditorSelection;
    annotations: unknown;
    userEvent: string;
  }): void;
}

function mapSelections(edits: readonly FrenchTypographyEdit[], selections: readonly SelectionOffsets[]) {
  let delta = 0;
  const mappedEdits = edits.map(({ from, to, insert }) => {
    const newFrom = from + delta;
    delta += insert.length - (to - from);
    return { from, to, newFrom, newTo: to + delta, delta };
  });
  const map = (offset: number, assoc: number) => {
    let low = 0;
    let high = mappedEdits.length;
    while (low < high) {
      const middle = (low + high) >>> 1;
      const { from, to } = mappedEdits[middle];
      if (to < offset || (to === offset && (from < to || assoc > 0))) low = middle + 1;
      else high = middle;
    }
    const edit = mappedEdits[low];
    if (edit && offset >= edit.from) return offset === edit.from || assoc < 0 ? edit.newFrom : edit.newTo;
    return offset + (mappedEdits[low - 1]?.delta ?? 0);
  };
  return selections.map(({ anchor, head }) => {
    // At a shared boundary a spacing insertion belongs to the punctuation
    // on its right, so adjacent selections remain distinct.
    const assoc = anchor === head ? 1 : -1;
    return { anchor: map(anchor, assoc), head: map(head, assoc) };
  });
}

export function applyManualTypography(editor: Editor): boolean {
  const cm = (editor as Editor & { cm?: NativeTypographyView }).cm;
  if (cm?.state.readOnly) return false;
  const before = cm?.state.doc;
  const source = before?.toString() ?? editor.getValue();
  const selections = cm?.state.selection.ranges ?? editor.listSelections().map(({ anchor, head }) => ({
    anchor: editor.posToOffset(anchor), head: editor.posToOffset(head),
  }));
  const edits = planManualTypography(source, selections.map(({ anchor, head }) => ({
    from: Math.min(anchor, head), to: Math.max(anchor, head),
  })));
  if (!edits.length) return false;
  const changes = ChangeSet.of(edits, source.length);
  const mapped = mapSelections(edits, selections);

  if (cm) {
    cm.dispatch({
      changes,
      selection: EditorSelection.create(mapped.map(({ anchor, head }) => EditorSelection.range(anchor, head)),
        cm.state.selection.mainIndex),
      annotations: isolateHistory.of("full"),
      userEvent: "feuillets.typography",
    });
    return cm.state.doc !== before;
  }

  const updated = changes.apply(Text.of(source.split("\n")));
  const position = (offset: number) => {
    const line = updated.lineAt(offset);
    return { line: line.number - 1, ch: offset - line.from };
  };
  editor.transaction({
    changes: edits.map(({ from, to, insert }) => ({
      from: editor.offsetToPos(from), to: editor.offsetToPos(to), text: insert,
    })),
    selections: mapped.map(({ anchor, head }) => ({ from: position(anchor), to: position(head) })),
  }, "feuillets-typography");
  return editor.getValue() !== source;
}
