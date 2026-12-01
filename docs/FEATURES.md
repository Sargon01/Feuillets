# Feuillets — features by use

> [Français](FONCTIONNALITES.md) · **English** · [Documentation index](README.md)

## Professional projects and meetings

- Free projects for agendas, Research documents, minutes and decisions recorded in Markdown.
- Relative and custom date filters, sorted Outline, Timeline and chronological Continuous for finding and reading meetings.
- Individual export to desktop PDF or DOCX.

[Meeting management](MEETING-MANAGEMENT.md)

## Manuscript and structure

### Projects and existing-vault compatibility

- Fiction, Non-fiction and Free initialization presets; they provide starting values without blocking runtime capabilities;
- use or initialize an existing folder;
- `_Feuillets` auxiliary space with non-destructive legacy compatibility;
- initialization adapted to the active interface language (folders created in English or French) with safe language switching that never renames folders or rewrites project data;
- project-scoped goals, statuses, labels and favorite tags;
- statuses, labels and filters translated in the UI while preserving stable internal identities;
- YAML mapping for synopsis, summary, status, POV, label, goal, narrative thread, characters and date;
- several projects in one vault;
- export/import of a **portable `.feuil` project**, restoring supported project order and settings without changing the manuscript’s Markdown working format.

See [Portable `.feuil` project](PORTABLE-FEUIL-PROJECT.md).

### Binder

- quick drafts created under `_Feuillets/Drafts` (or `_Feuillets/Brouillons`), automatically named from their first non-empty line and kept outside whole-project compilation until promoted into the manuscript;
- guided move action to transfer drafts into any project folder or chapter with collision protection;
- create/rename/move;
- drag back to root;
- multi-select;
- title/content search;
- Persistent filters per view and reusable combinations per project. Menus group criteria by category and recognize legacy color label values.
- configurable sheet preview;
- optional per-sheet Markdown structure: H1 to H6 headings, direct navigation, collapsible branches, and subtle current-heading tracking;
- vertical movement of a complete section by its heading, plus subtree promotion/demotion from the menu or horizontal dragging, with ATX and Setext support;
- isolate a folder and navigate back upward/project-wide;
- open in Preview or Continuous;
- link an existing Research folder;
- single or **split view**: **Manuscript**, **Research**, **Workspaces** and **Vault** navigation on the left; the right pane remains the working Binder and reflects the active workspace.

### Continuous

- one continuous editor for several sheets;
- source Markdown files remain separate;
- protected boundaries;
- edits redistributed per file;
- file/folder/selection/project scope;
- Preview synchronization;
- no composite file on disk.
- properly rendered H1–H6 Markdown headings;
- context menu: Cut, Copy, Paste, footnotes, **Annotation…**, **Capture an idea** and **Reorder text**;
- reordering paragraphs or fragments contained within one paragraph, without crossing a sheet boundary;
- native Undo/Redo for the Continuous document.

### Reorder text

- available in the native Markdown editor and in Continuous;
- local editor mode: hover a paragraph, then drag and drop it;
- a selection contained within one paragraph can move as a fragment;
- visible insertion point, **Escape** to leave, one operation = one Undo step;
- exact Markdown preserved.

In the native Markdown editor, the context menu can offer **Footnote >**, **Annotation…**, **Capture an idea**, **Reorder text**, followed by **Feuillets: Split**, **Feuillets: Duplicate** and **Feuillets: Move…**, depending on context.

### Notebook

- Project, folder and individual sheet **Notebooks** created on demand. A sheet copy starts without a Notebook. Trashing the sheet leaves its Canvas available. The Binder Plan is unavailable in a sheet Notebook.
- real Obsidian Canvas, without a proprietary visual format;
- folder Notebook identity preserved across rename/move operations;
- a linked Research folder can share the same logical Notebook as its Binder folder;
- drag and drop from Binder or Research → real file card, without changing source Markdown;
- capture ideas and convert idea → sheet or Research;
- interactive **Binder Plan**: Refresh from Binder, prepare structure, then explicitly Apply to Binder;
- create/reorder sheets and folders from the Plan with validation before writes;
- **mindmaps** with children/siblings, reparenting, collapse, horizontal/vertical orientation and reorganize;
- explicit conversion of an older Idea Tree branch into a mindmap;
- core behavior independent from Advanced Canvas.

- Scapple-style free notes and single/multiple drag-to-connect; enriched relationships are not deleted by the single-note shortcut;
- frameless, outlined, rounded, colored or classic Canvas card appearances;
- text size, alignment and colors; selected-text bold, italic, strikethrough and single-paragraph inline underline;
- straight, curved or Map routing, solid/dashed/dotted lines, thickness, arrows, colors and adapted anchors;
- alignment, distribution, vertical justification and one-time stacking; persistent dynamic stacks and unstacking;
- **Notebooks** tab, contextual inspector, floating toolbar and creation defaults for future free elements only;
- explicitly global Binder Plan command: complete manuscript in the project Notebook.


See [Notebook — from ideas to manuscript](HOW-TO-NOTEBOOK.md).

### Cards, Outline, Story arcs and Timeline

- simplified Cards/Outline roles;
- hierarchical Outline with configurable columns and optional wrapping for long text;
- natural sorting only as fallback when no explicit order exists;
- Story arcs for narrative threads; the first and last occurrence of one thread can naturally serve as its opening or setup and resolution or payoff, while intermediate occurrences show its development. Feuillets does not automatically assign those roles or require separate narrative objects;
- when a thread appears for the first time, a pending resolution marker may be maintained toward the end of the project, then removed when a new real occurrence of the same thread appears; no named narrative role is assigned automatically;
- narrative/chronological Timeline.

In Outline, drag a column header, including **Sheet** or **Date**, to the insertion marker. Click the heading to sort sheets, or drag its right edge to resize the column. Right-click or touch and hold a header to open **Move left**, **Move right**, and **Reset column order**.

Each project remembers its column order, including when you hide and show columns. A workspace inherits its parent’s or project’s order until you customize it. Reset restores the default order for the current scope.

The Binder remains the working structure; the Board offers several readings of the same files. Threads can follow an object, promise, conflict or motif across several sheets without imposing one interpretation of the lanes.

### Document dates

The YAML `date` property accepts French, English and ISO forms in the same project. Examples include `44 av. J.-C.`, `circa March 15, 44 BCE`, `September 2026`, `15 September 2026 at 09:30` and `2026-09-15T09:30`. Outline and Timeline display dates in the interface language. English follows the regional system or browser preference when available. Open a date to edit its text or use the pickers, with an optional time and a **Today** shortcut. YAML text is preserved until you edit it.

In chronological order, a year comes before its months, and a month before its days. A date without a time precedes midnight on the same day. Ties follow Binder order. Missing dates, then unrecognised dates, follow valid dates in either Outline sort direction. Outline remembers the column, direction or Binder order for each project and workspace. Hiding a column suspends its sort until you show it again.

In the Binder, Board or Story arcs filter menu, combine **Date** with the criteria available in that view. Saved filters such as **This week** recalculate using the local calendar. Weeks follow regional conventions. Today, Yesterday and Tomorrow require a known day. Week, month and custom ranges include partial dates whose span overlaps the range. For example, `44 BCE` overlaps dates in March 44 BCE. A custom range accepts one or two inclusive historical, natural or ISO bounds. Filters compare civil days. Hours and minutes affect sorting. **Past** and **Upcoming** apply to spans wholly before or after today. Approximate dates retain their written precision. **No date** and **Unrecognised date** are separate choices.

## Workspaces and scopes

- folder isolation as a working scope without moving or copying files;
- any workspace folder can become an independent editorial work, including a work nested inside another work;
- each work can inherit the project composition or define its own front matter, contents, bibliography, appendices and manuscript structure;
- sheet, folder, selection or project scope depending on the action;
- supported local settings inherited from the parent, project or global settings;
- Research, Board, goals, workflow and typography can follow the working context;
- Project and Workspace remain distinct layers.

See [One project, multiple workspaces](WORKSPACES.md).

## Research and Context

### Sheet, notes and annotations

- project-type-aware synopsis/summary;
- working notes in Sheet panel;
- properties and footnotes;
- local Context;
- working annotations outside Markdown, highlighted, editable and removable through **Annotation…**.

### Research

- project-type categories;
- rationalized Sources/Bibliography;
- historical and bilingual roots (`Research` or `Recherche`) recognized;
- document and visual attachments supported in Research (PDF, Word, OpenDocument, spreadsheets, presentations, EPUB, images, Excalidraw drawings);
- direct external file import and manual reordering of Research folders and items;
- any existing vault folder can be linked to a Binder node;
- external linked folders visible in Research;
- linked files can open in a new tab or side by side;
- no automatic move/copy/rename from the Research entry point;
- free-form Markdown Research notes, with no required Character, Place or Event form;
- optional structured properties when useful.

### Context

- passage around the cursor brought closer to relevant Research;
- local, lexical and deterministic clues: titles, aliases, tags, documentary content and recognized chronological information;
- Character, Place, Object, Institution, Source or any other relevant documentation;
- a note’s chronology can help contextualize its state at a relevant date, without claiming general semantic understanding.

## Writing

- native Markdown editor kept as the working source;
- text width, typography, line spacing, indents, Focus Mode and writing aids;
- Continuous lets the author work across several sheets as one text while keeping the source files separate;
- real Markdown files remain the source despite visual settings.

### Search, correction and journal

- sheet/folder/selection/work/project search and replacement, with case/accent options, protections, preview and checked global restoration;
- local paragraph alignment, first-line indent and spacing exceptions stored outside Markdown;
- direct French correction in the editor and Continuous through optional Feuillets-Grammalecte; Continuous live checks focus on visible sheets;
- writing journal, daily statistics separated by project and an optional journal filename suffix without renaming existing entries.

See [Writing and correction](WRITING-AND-CORRECTION.md).

## Internal cross-references

- cursor insertion or linking selected text without replacing the source selection;
- targets: H1–H6 sections, captioned Markdown images, Markdown tables and recognized appendices;
- number, type and number, or title/caption; separate counters by type and context;
- dynamic Live Preview/Continuous values, subtle underline, tooltip and source text revealed for editing;
- human-readable text preserved for missing, ambiguous or excluded targets;
- resolution in Preview and Markdown/DOCX/ODT/EPUB/PDF/Pandoc package without updating Word fields or source mutation;
- independence from bibliographic CSL citations.

See [Cross-references](CROSS-REFERENCES-EN.md).

## Revision and collaboration

### Proofreading

Proofreading groups Text analysis, Collaborative review, DOCX Review and Compare a version.

### Comparison

- additions, deletions, replacements;
- move/cut-paste detection;
- `[…]` placeholders where one side has no visible text;
- passage restore;
- double-click recentering;
- previous/next navigation;
- Changes / Versions modes;
- optional linked scrolling.

### Collaborative review

- sheet/folder/project scope;
- portable `.feuillets` package;
- reviewer local working copy;
- anchored review notes;
- return to author;
- three-way analysis against current manuscript;
- apply/ignore/manual handling;
- note threads and further rounds;
- local archive.

## Edition and publication

### Edition and composition

- tab in the Feuillets panel;
- Composition and Layout modes;
- one First page entry in Composition;
- front matter;
- contents/table of contents/tables;
- bibliography and appendices;
- manuscript structure;
- composition resolved at the active editorial root, so one project can publish separate articles, course units, volumes or a complete series without duplicating source files;
- V2 templates shared with Preview/export;
- create/duplicate/rename custom templates;
- Ulysses and Word template import.

### Semantic roles and derived publishing

- 18 optional canonical roles; ordinary text does not require annotation;
- variants: same document with selected roles excluded;
- extractions: whole structural sections containing trigger roles;
- collections: selected role blocks with heading context;
- variants can combine with an extraction or collection;
- project-scoped configuration under **Composition → Manuscript**;
- no duplication of the source manuscript.

### Presentation

- 16:9 rendering of the same Markdown;
- `---` as slide separator;
- automatic FLOW / SPLIT / STACK composition;
- layout can account for text, images, callout groups and long quotations;
- non-projected `[!speaker-notes]`;
- compatible video including MP4;
- `classic`, `course`, `ivory`, `slate`, `dark` themes;
- optional Auto / flow / columns / image-left / image-right override stored outside Markdown.

### Layout

- Page: format, orientation, margins, mirror, columns, gutter, header/footer;
- Body: font, size, spacing, indent, hyphenation, profile;
- Headings: styles and page breaks;
- Blockquote: margins, color, italic, scene separator.

### Preview

- genuinely paginated document for a sheet, folder, selection or project;
- footnotes placed at the bottom of the page containing their first call, with space reserved during pagination;
- repeated calls without duplicate definitions and full-width footnotes below multi-column composition;
- known limitation: a single footnote taller than one usable page is not yet split;
- optional Pandoc/Zotero preview using the `.bib` resource resolved for the active workspace;
- **Raw citekeys**, **Author-date** (lightweight) or **Native CSL** display, with grouped/narrative citations and locators;
- Native CSL through the optional [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) companion in Live Preview, Reading Mode, Continu, paginated Preview and PDF/DOCX/EPUB/ODT, with note-aware stateful rendering in reading/composed outputs;
- source and compiled Markdown keep Pandoc syntax; unavailable or unsafe Native CSL processing preserves raw citations;
- `.bib` and `.csl` resources follow the active workspace’s associated Research folder; both are required for Native CSL;
- `[@` opens a searchable BibTeX picker supporting multiple references and locators;
- cited BibTeX entries can appear in Research and feed Feuillets’ simple bibliography;
- CSL bibliography in paginated Preview and PDF/DOCX/EPUB/ODT when enabled, preserving the provider’s supported structured layouts;
- **Pandoc package (.zip)** can bundle compiled Markdown, required `.bib` files, an optional CSL and local media for an external Pandoc run;
- Feuillets CSL runs locally in Obsidian and remains optional; Feuillets does not install, locate or run Pandoc, Zotero or Better BibTeX.

Citations connect Research sources to the manuscript. During compilation, Feuillets can limit the bibliography to sources actually cited within the compiled scope.

### Export

- compiled Markdown, DOCX, EPUB, ODT;
- desktop PDF through system printing;
- compact **Scope → Content → Format → Export** Edition toolbar;
- optional portable **Pandoc package (.zip)** for a final external CSL-based workflow;
- Content menu: full document, extraction or collection;
- automatically resolved output name with legacy compatibility;
- safe replacement across macOS case-only filename differences.

## Import / export

### Scrivener import

- Binder/Draft structure;
- RTF → Markdown text;
- compatible metadata;
- Research/resources;
- **persisted Scrivener Binder order**, independent of vault alphabetical sorting.

## Local, privacy and open formats

### Security and privacy

- no telemetry;
- no required remote service;
- imports are explicit user actions;
- collaborative review is explicit local file exchange;
- Obsidian APIs for vault writes;
- no Pandoc/external conversion executable is installed, located or run by Feuillets.

DOCX and ODT tables are native; ODT embeds supported local PNG/JPEG/GIF/SVG images. Per-format limits are explained in [Composition and export](COMPOSITION-AND-EXPORT.md).

## Automatic rewrite history

Optional local history groups each sheet’s real rewrites independently, with configurable inactivity, before/after word counts, signed deltas and comparison of retained states in Changes or Versions mode. Available in Journal, in collapsible sheet groups following Binder order, and in Sheet for the writing document; Proofreading keeps Compare a version for manual snapshots; excludes metadata-only changes and unchanged final bodies. Separate from manual snapshots, manuscript versions, ZIP backups and collaborative review. Excluded from `.feuil` sharing by default. [Details and recovery limits](REWRITE-HISTORY.md).

## Rewrite history and formatting marks

In **Settings → Interface → Appearance**, enable **Automatic history** (off by default), then write normally in Markdown or Continuous mode. Each sheet’s changes are grouped into interventions by a configurable inactivity period (10 minutes by default); before and after states are stored locally. A word-count change does not capture every rewording.

In **Journal**, expand sheet groups in Binder order and page through earlier interventions. In **Sheet**, open the current document’s history directly; in Continuous mode it follows the sheet under the cursor. Select an intervention to compare its before and after states, or **Compare to current** to compare its ending with the current text. Comparisons are read-only and passages can be selected and copied. The unsaved Markdown editor buffer is used when available; Continuous mode compares against the last saved state. Refreshes preserve navigation, focus and scrolling. Turning the option off keeps existing history, which is excluded from `.feuil` exports.

History lets you inspect successive steps; it is neither a guaranteed backup nor automatic restoration. **Manual snapshots** provide reference points and passage restoration; **manuscript versions** explore another editorial direction; **ZIP backups** protect against file loss. See the [history guide](REWRITE-HISTORY.md) for recovery limits.

In **Interface → Appearance**, **Show formatting marks**, or the **Show/hide formatting marks** command, displays spaces, tabs and paragraph-end marks in Markdown and Continuous editors. This optional display changes neither Markdown text nor Preview.

The editor context menu also offers **Show invisible characters** or **Hide invisible characters**.

## Editorial packets and submissions

- Independent composition and a separate template for each editorial note.
- Reusable packet configurations, composite or separate PDFs, and separate DOCX files.
- With [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) or later, prepare a submission with or without a letter, tailor it to the recipient, track it and archive sent versions.

## Export reliability

- Desktop PDF with preparation feedback and print-cycle cleanup tied to native dialog events.
- Basic PDF structure checks for editorial PDFs imported or detected in the expected destination.
- DOCX output with custom H1–H6 font families and correct handling of pathless front-matter segments when generating bookmarks.

[Composition and export](COMPOSITION-AND-EXPORT.md)
