import { ChangeSet, Text } from "@codemirror/state";
import type { Editor } from "obsidian";

export type TextChangeEditor = Pick<Editor, "getValue" | "listSelections" | "posToOffset" | "offsetToPos" | "transaction">;

export interface TextChange { from: number; to: number; text: string }

export function applyTextEditorChanges(
  editor: TextChangeEditor, content: string, changes: readonly TextChange[], origin: string,
  selectionChanges = changes, keepSelectionAfterPrefix = false,
): void {
  if (editor.getValue() !== content) throw new Error("Editor changed since the replacement was planned");
  if (!changes.length) return;
  const changeSet = ChangeSet.of(changes.map(({ from, to, text }) => ({ from, to, insert: text })), content.length);
  const selectionMap = selectionChanges === changes ? changeSet
    : ChangeSet.of(selectionChanges.map(({ from, to, text }) => ({ from, to, insert: text })), content.length);
  const updated = changeSet.apply(Text.of(content.split("\n")));
  const position = (offset: number) => {
    const line = updated.lineAt(offset);
    return { line: line.number - 1, ch: offset - line.from };
  };
  const selections = editor.listSelections().map(({ anchor, head }) => {
    const from = editor.posToOffset(anchor);
    const to = editor.posToOffset(head);
    // Preserve direction and keep the original text selected when its length changes.
    const anchorAssoc = from === to ? 1 : from < to ? -1 : 1;
    const headAssoc = from === to ? 1 : from < to ? 1 : -1;
    return {
      from: position(selectionMap.mapPos(from, keepSelectionAfterPrefix && from === 0 ? 1 : anchorAssoc)),
      to: position(selectionMap.mapPos(to, keepSelectionAfterPrefix && to === 0 ? 1 : headAssoc)),
    };
  });
  editor.transaction({
    changes: changes.map(({ from, to, text }) => ({ from: editor.offsetToPos(from), to: editor.offsetToPos(to), text })),
    selections,
  }, origin);
  if (editor.getValue() !== updated.toString()) throw new Error("Editor rejected the replacement transaction");
}
