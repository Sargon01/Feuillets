# Rewriting, backups and versions

> [Français](VERSIONNAGE-ET-SECURITE.md) · **English** · [Documentation index](README.md)

Feuillets keeps several mechanisms separate because they solve different problems.

## Rewrite history and formatting marks

In **Settings → Interface → Appearance**, enable **Automatic history** (off by default), then write normally in Markdown or Continuous mode. Each sheet’s changes are grouped into interventions by a configurable inactivity period (10 minutes by default); before and after states are stored locally. A word-count change does not capture every rewording.

In **Journal**, expand sheet groups in Binder order and page through earlier interventions. In **Sheet**, open the current document’s history directly; in Continuous mode it follows the sheet under the cursor. Select an intervention to compare its before and after states, or **Compare to current** to compare its ending with the current text. Comparisons are read-only and passages can be selected and copied. The unsaved Markdown editor buffer is used when available; Continuous mode compares against the last saved state. Refreshes preserve navigation, focus and scrolling. Turning the option off keeps existing history, which is excluded from `.feuil` exports.

History lets you inspect successive steps; it is neither a guaranteed backup nor automatic restoration. **Manual snapshots** provide reference points and passage restoration; **manuscript versions** explore another editorial direction; **ZIP backups** protect against file loss. See the [history guide](REWRITE-HISTORY.md) for recovery limits.

In a Markdown or Continuous editor, use **Show invisible characters** or **Hide invisible characters** in the editor context menu. The same preference is available in **Interface → Appearance** and in the command palette. It applies to writing editors immediately and survives a restart. Preview stays free of marks and the Markdown text is preserved.

## Backups

ZIP backups protect project files. An as-is folder is backed up within its own scope; a structured project around `Manuscrit` may cover the surrounding project folder. The backup destination is excluded from its own archive. The automatic backup writes nothing when the content is unchanged. Rotation keeps the latest archives (configurable count) and, with **Keep a history**, the last one of each of the 7 most recent backed-up days, then one per week for the 4 weeks before.

New ZIP backups also include active criteria and saved filters, including relative date criteria. After recovering the project files, open that project, make the ZIP available in the vault and run **Restore project filters from a ZIP backup**. Choose the archive and confirm replacement. Older ZIPs can still be used to recover files.

**Restore a backup into a new folder** (command palette or settings) recreates the whole project next to the original, without changing anything existing, with the Binder order and project settings. Older archives give back the files but not the manual folder order. Submission packets are not copied.

ZIP backups also include the Outline column order and sort for the project and its workspaces. To recover it, open the project and run **Restore column order and sorting from a ZIP backup**. Select a ZIP in the vault, then confirm.

To recover sheet Notebooks, extract the project files and open the restored manuscript. Put the ZIP in the vault and choose **Restore sheet notebook associations** from its context menu. If the ZIP is hidden, enable **Show all file types** in Obsidian. Restoration links the available Canvases to sheets whose contents match the archive and preserves existing associations. [Sheet Notebooks](HOW-TO-NOTEBOOK.md#a-sheets-notebook)

**Duplicate the active project with its resources** creates an independent project next to the original, including its resources and sheet Notebooks. Open the copy from the project manager.

## Snapshots

A snapshot marks a precise state of one sheet or the project before risky rewriting. It is a comparison/restoration point.

For a major rewrite, the recommended workflow is straightforward: **take a snapshot → rewrite normally → Compare a version → restore only the passages you need**. The snapshot does not block writing or replace the current file; it provides a reference state you can return to locally if the new direction does not work.

<a name="the-25-comparison-view"></a>

## Comparison

Compare a snapshot or a previous intervention against the current writing. Open the two states before recovering a passage. Keep project transfers and review packages distinct. [Portable project](PORTABLE-FEUIL-PROJECT.md) · [Rewrite history](REWRITE-HISTORY.md#automatic-rewrite-history)

The comparison view is now a real two-editor surface.

### Changes mode

It displays additions, deletions, replacements and **moves**, including cut/paste cases that can initially look like a deletion plus insertion.

Additions/deletions with no visible counterpart use a `[…]` marker. Moves receive stable numbering and direction markers.

You can move to previous/next difference, double-click a diff passage to recenter both views, restore a passage from a snapshot, close the action card, and enable/disable **linked scrolling**.

![The comparison highlights a passage moved between two states of the sheet.](media/4.1.1/en/comparison.png)

### Versions mode

**Versions** removes diff decorations so both states can be read as ordinary text. Switching mode never changes files.

## Manuscript versions

**Duplicate as new version** copies the manuscript into the versions area and preserves structural order. Research remains shared rather than duplicated.

## Working annotations

Annotations are not versions. They mark passages to revisit and stay outside Markdown.

See [Working annotations](WORKING-ANNOTATIONS.md).

## Collaborative review

Native reviewer returns reuse the comparison grammar but remain attached to a collaborative review session and its note threads.

See [Collaborative review](COLLABORATIVE-REVIEW.md).

## DOCX Review

Word feedback is a separate workflow: Feuillets analyzes tracked changes/comments and maps them back to Markdown when confidence is sufficient.

See [DOCX Review](HOW-TO-DOCX-REVISION.md).

## Which tool?

| Need | Tool |
|---|---|
| Regular safety net | ZIP backup |
| Mark one precise state | Snapshot |
| Understand changes | Comparison |
| Explore an alternative direction | New manuscript version |
| Leave a personal reminder | Working annotation |
| Exchange natively with a Feuillets reviewer | Collaborative review |
| Bring Word feedback back | DOCX Review |
