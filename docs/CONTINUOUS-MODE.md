# Continuous mode

> [Français](MODE-CONTINU.md) · **English** · [Documentation index](README.md)

**Continuous** mode lets you write across several sheets as one manuscript without merging the source files.

## Principle

Open a file, folder, selection or Binder scope. Feuillets builds one continuous document in **a single CodeMirror editor**.

Every sheet remains a separate Markdown file. Boundaries are visible and protected; edits are redistributed to the corresponding source file.

![Two Candide chapters open in one Continuous editor.](media/4.1.1/en/continuous-poster.png)

[Edit two chapters in Continuous](https://sargon01.github.io/feuillets-site/#demo-continuous)

## What Continuous avoids

- no technical composite file in the vault;
- no duplicated manuscript;
- no batch of dozens of Obsidian tabs;
- no proprietary document format.

## Opening Continuous

Use the Binder or the Outline to open a folder or scope continuously. A selection can form a common scope, and folder isolation can narrow the working context before opening or exporting. From the **Outline** (Filter menu or Outline options), you can also open the current scope — including its active filter and chronological date sort — directly in Continuous mode.

## Chronological order and filtering

The **Filter sheets** and **Display order** commands are available from the **Continuous context menu** (right-click in the editor), the **native tab menu** (right-click on the tab), and the view header actions when shown:

- **Display order**: **Binder order** (default), **Chronological ascending** or **Chronological descending**, reusing the shared comparator from Outline and Timeline (partial dates, times, historical dates; undated or invalid-date sheets placed at the end in Binder order).
- **Filters**: shared criteria (status, label, POV, progress, tag, dynamic relative date filters such as *Today*, *This week*, *Past*, *Upcoming*, custom ranges) and project saved filters.

Changing the display order is **display-only**: it never alters Binder order, source files, or export compilation order. When unfiltered and in Binder order, Continuous keeps its clean distraction-free layout; whenever a filter or chronological order is active, a compact status strip shows the active state, sheet count, and a quick reset action. When no sheets match, an explicit empty state lets you adjust or clear the filter.

Preferences (order and filters) are persisted per project and independently per declared workspace, and preserved across `.zip` backups and `.feuil` exports/imports. Changing filters or display order flushes unsaved edits first (aborting without data loss on conflict); committed property changes refresh the selection once pending Continuous writes settle. The reset in the strip clears the filters and keeps the display order.

## Editing

From a [meeting folder](MEETING-MANAGEMENT.md), filter a date range in Outline and open the filtered selection in Continuous. Switch to chronological order. Binder order remains the same. Edit the minutes and reopen the source file to see where the change was saved.

Open the sheet in the native Markdown editor to use Layout options, image paste handling, or key-driven typography options. [Compatibility and limits](COMPATIBILITY-AND-LIMITS.md)

The complete continuous document is genuinely editable. Sheet boundaries cannot be deleted or moved as ordinary text. Changes inside a segment are saved back to that segment's source file.

Markdown headings from H1 to H6 render properly in Continuous. Its own context menu offers Cut, Copy, Paste, footnotes, **Annotation…**, **Capture an idea** and **Reorder text**.

### Reorder text

**Reorder text** enters a local editor mode. Hover a paragraph to drag and drop it, or move a selection contained within one paragraph as a fragment. The insertion point is shown visually; press **Escape** to leave the mode, and each move is a single Undo step.

Exact Markdown is preserved. In Continuous, a paragraph or fragment remains in its source sheet: no move crosses a sheet boundary. Undo/Redo remain those of the Continuous document.

## Continuous and Preview

Continuous can work beside **Preview** on the same scope. Updated source bodies are reflected in Preview and scope/navigation synchronization is preserved without creating a new Preview every time.

## Good uses

- reread and correct a whole chapter;
- write across scene boundaries;
- inspect transitions;
- work on a collection or selection;
- keep Binder structure while regaining the feeling of one long document.

## References, citations and correction

**Cross-reference…** works at the cursor or on selected text. Resolved values follow the Continuous scope; placing the cursor inside reveals human-readable source text. Dotted marks and tooltips identify valid references without making them clickable links. After an external change to a source not locally modified, stale marks are removed; recompose the scope to load new content. See [Cross-references](CROSS-REFERENCES-EN.md).

Bibliographic Pandoc citations remain separate: `[@` and **Research → References → Cite** use the current sheet’s context. Insertion follows the selected parenthetical or footnote mode; a citation already inside a note stays there. Frontmatter and sheet boundaries remain protected. See [BibTeX and CSL citations](BIBTEX-CITATIONS-AND-PANDOC.md).

Optional live language checking can follow sheets actually visible. For global search/replace, open a Markdown sheet and close Continuous views containing targets before application or restoration. See [Writing and correction](WRITING-AND-CORRECTION.md).
