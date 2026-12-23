# Binder and navigation

> [Français](CLASSEUR-ET-NAVIGATION.md) · **English** · [Documentation index](README.md)

The **Binder** is the manuscript’s working structure. It is used to find text, move sheets, open a folder in Continuous mode, or inspect hierarchy without turning the Obsidian vault into a parallel database.

## A sheet’s Markdown structure

From the Binder, you can show or hide a sheet’s Markdown structure. H1 to H6 headings then appear below the sheet as a view of its real file structure. When the structure is hidden, the sheet preview continues to follow the usual preview setting.

Click a heading to navigate directly to it in the editor. Branches can collapse, while the Binder subtly marks the current heading or, when it is hidden inside a collapsed branch, its nearest visible ancestor, without expanding the branch. Dragging a heading vertically between headings of the same level in the same file moves its section together with all of its descendants. **Promote** and **Demote**, available from the heading or through horizontal dragging, change the level of the entire subtree. Operations beyond the H1/H6 limits are refused. Both ATX and Setext headings are supported.

## Single view and split view

Feuillets provides two presentations of the same Binder.

### Single view

Single view displays the Binder across the full width. Its normal interactions remain available: folders, sheets, multi-selection, search, filters, isolation, drag and drop, and Continuous opening.

### Split view

**Split view** adds a navigation pane on the left; the pane on the right remains the working Binder and reflects the active workspace.

The left pane contains the project’s navigation layers:

- **Manuscript** — project folders only, following real Binder order;
- **Research** — the project’s physical shared Research layer;
- **Workspaces** — Research roots linked to Binder folders, grouped virtually;
- **Vault** — lightweight access to other vault folders and files.

**Research** and **Workspaces** do not merge any folders. A Research folder can be physically under Project Research and still be shown under **Workspaces** when it is linked to a Binder folder. The **Workspaces** group does not create a folder in the vault.

The separator is resizable. Returning to single view gives the full width back to the Binder.

## Manuscript: see structure at a glance

The **Manuscript** area shows folders and subfolders without repeating Markdown files. It is meant for quickly reading a structure such as:

```text
Front
Part 1
  Chapter 1
  Chapter 2
Part 2
  Chapter 3
```

Clicking a folder line selects it as the display root and, if it has subfolders, toggles collapse/expand. Folders without subfolders can only be selected. Clicking a folder does not automatically isolate it or open Continuous mode. Working actions remain in the Binder on the right.

## Vault: consult documents without leaving Feuillets

The **Vault** area lets you browse vault documents without switching to Obsidian’s File Explorer.

It is deliberately limited to navigation. Depending on the file, you can:

- open it;
- open it in a new tab;
- open it side by side.

This area is not a second vault administration interface: there is no create, rename, delete, move or drag-and-drop workflow. Opening a document from **Vault** does not add it to the manuscript, compilation, Binder selection or Continuous mode.

## Isolating a folder

**Isolate this folder** temporarily narrows the Binder to one manuscript branch and defines the active workspace. Several Feuillets surfaces can follow this same scope: Binder, Board in its Cards, Outline, Arcs and Timeline modes, Research and the folder’s Notebook when one exists.

Isolation is a scope inside the project: it does not change the project folder, create a sub-project or move any file. You can then return to the parent or full project.

Split view does not change this mechanism: the left pane is for navigation, while isolation remains an explicit Binder action. See [One project, multiple workspaces](WORKSPACES.md).

## Opening in Continuous

A manuscript folder can be opened in **Continuous** to work across several sheets in one editor. The composition still relies on the real Markdown files and their Binder order.

See [Continuous mode](CONTINUOUS-MODE.md).

## Multi-selection

The Binder can select several sheets or folders for operations that accept a multi-item scope. This selection belongs to the Binder on the right; browsing **Manuscript** or **Vault** on the left does not silently replace it.

## Search and filters

Binder search can cover titles and, depending on the setting, sheet contents. The filter menu groups choices by category. Combine date with status, label or progress.

Each project restores its active filters when you switch projects, reopen a view or restart Obsidian. Binder criteria are independent of the Board and Outline. The Board menu also offers POV and tags. Story Arc keeps its own criteria and saved filters. Historical YAML values for colour labels are recognised in both languages.

In **Filters**, choose **Save current filters…** to name the combination. Select it under **Saved filters** to apply it in one click. A check mark indicates an exact match with the current criteria. Results follow the sheets’ metadata. When a value becomes unavailable, the menu flags it and keeps the saved combination.

Use **Manage saved filters…** to rename a combination, update it with the current criteria or delete it. Replacing criteria requires confirmation. Reset clears the active filters, and the Binder also has an action to clear search and filters together.

These tools concern the manuscript. They do not turn the **Vault** area into a global vault search engine.

## Binder, Outline and Continuous

These surfaces solve different needs:

| Need | Tool |
|---|---|
| Navigate, select and move files | Binder |
| Read hierarchy at a glance | Split view → Manuscript |
| Inspect synopsis, statuses and other columns | Outline |
| Write across several sheets as one text | Continuous |

The Binder remains the real structure. Outline and Continuous are other ways of working with the same files.

![Candide’s chapters in Outline, with their synopses and dates.](media/4.1.1/en/outline.png)

Open **Outline** with its button in the Binder. Use **View options → Custom properties** to show an existing YAML key, or choose **New property…** to name a column and pick its type. Editing a cell saves its value in the sheet. You can adjust column visibility, order, and width for the project or the active workspace.

Folder rows display the recursive word total of their descendant sheets in the **Words** column (including when folders are collapsed or filters are active, excluding folder notes) and expose their folder-note metadata: **synopsis** or **summary** (following the project planning field), **status**, **label**, **tags**, and **custom properties**. Edits stay in sync with **Board**, and a missing folder note is created only when you explicitly enter a value.

## Quick drafts

**New quick draft** opens an immediately editable Markdown file under `_Feuillets/Drafts` (or `_Feuillets/Brouillons` depending on project structure). The first non-empty body line supplies its automatic filename. Drafts stay outside whole-project compilation until they are promoted into the manuscript, while a draft can still be previewed or exported on its own.

A dedicated context menu action (or drag and drop) lets you easily move drafts into any project folder or chapter using a guided modal with filename collision protection. Moving a draft promotes it to ordinary manuscript content without overwriting existing files.

See [From a short text to a series](FROM-SHORT-TEXT-TO-SERIES.md).

## Open an existing folder

In **Manage projects…**, open an existing folder and choose to use it as it is. Feuillets uses that scope without moving or renaming its files. Initialization can add auxiliary folders. In the Binder, expand a file to check its headings, then open two sheets in [Continuous](CONTINUOUS-MODE.md). [Start with your own writing](DISCOVER.md#start-with-your-own-writing)

## Progress indicators and numbering

The Binder display menu offers label stripes, a status dot and progress bars. More detailed metadata remains available in Cards and Outline: a historical settings key does not mean an indicator still appears on every Binder row.

**Numbering…** in this menu opens the global project composition’s structure settings even while the Binder displays an isolated folder. It does not directly renumber files on disk or define cross-reference counters.

**Copy contents** copies a sheet without requiring you to open it and select all its text. For textual search/replace in one or several chapters, follow [Writing and correction](WRITING-AND-CORRECTION.md). To arrange ideas and file cards, open [Notebook](HOW-TO-NOTEBOOK.md).
