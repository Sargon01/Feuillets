# Feuillets

**Version française: [README-fr.md](README-fr.md)**

**Website: https://sargon01.github.io/feuillets-site/**

> Documentation for **Feuillets 4.1.0**. [Release notes](CHANGELOG.md#410)

Compose a [full-page cover](docs/COMPOSITION-AND-EXPORT.md#full-page-cover), export [editable equations to Word](docs/COMPOSITION-AND-EXPORT.md#equations-in-word), and use [Pandoc references to figures and sections](docs/CROSS-REFERENCES-EN.md#pandoc-cross-references).

## Write, organize and publish your projects in Obsidian.

Feuillets starts with your Markdown files. Write a book, prepare a meeting or put together a submission while keeping the source documents in your vault. You can adopt an existing folder and organize its documents your own way.

- **Literary and academic writing and research.** Structure a manuscript, write in Continuous and document your sources. [An author’s workflow](docs/AUTHOR-WORKFLOW.md)
- **Document-based and professional projects.** Organize working documents, prepare meetings and find minutes by date. [Meeting management](docs/MEETING-MANAGEMENT.md)
- **Composition, publication and editorial submissions.** Compose a standalone sheet or a complete packet. Use [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) or later to track submissions. [Composition and export](docs/COMPOSITION-AND-EXPORT.md)

**Local Markdown · No account · No telemetry · No lock-in · GPL-3.0**

| Organize | Write | Finish |
|---|---|---|
| **Binder** | **Continuous** | **Preview → Edition → Export** |

**New to Feuillets?** Create the built-in **Candide demo project** and discover the core workflow in a few minutes — no setup and no personal files required. [Start here](docs/DISCOVER.md).

> **Text before system.**

![Organize a manuscript with the Feuillets Binder](docs/feuillets-classeur.gif)

## A manuscript remains Markdown

Feuillets keeps Markdown as the manuscript and builds the author’s working environment around it.

The manuscript remains a collection of ordinary Markdown files and folders in your Obsidian vault. Feuillets does not convert the project into a proprietary format, and it does not maintain another version of the book in a parallel database.

An existing folder can become a Feuillets project without moving, renaming or converting its personal files. The same Markdown files are used by the Binder, Board, Continuous mode, Preview, proofreading and Edition. Each view provides a different way to work with the same source.

## One manuscript, several ways to work

Feuillets is an environment around the manuscript rather than a collection of unrelated views:

- the **Binder** helps structure and navigate;
- the **Board** offers Cards, Outline, Story arcs and Timeline;
- **Continuous** mode lets you write or reread several sheets as one text;
- **Preview** lets you read the manuscript as a composed document;
- **Proofreading** helps compare, review and restore work;
- **Edition** prepares the final document.

These are different working environments around the same files, not different copies of the book.

## Work locally without splitting the project

A Binder folder can become the active workspace. This creates neither a sub-project nor a copy: the author keeps the continuity of the project while some tools can adopt a local context, including Research, Notebook, Board, goals, workflow and writing typography. When a local setting is absent, supported inheritance continues through the parent, the project and global defaults.

**The project provides continuity; the workspace provides context.** See [One project, multiple workspaces](docs/WORKSPACES.md).

## One author workflow

Feuillets can accompany a long-form project through a continuous workflow:

```text
Think → organize → document → write → reread → revise → format → publish
```

- **Think** with Notebook, plans and mindmaps.
- **Organize** with Binder, Cards, Outline, Story arcs, Timeline and narrative threads.
- **Document** with Research, linked folders, citations, bibliography and Context.
- **Write** with the native Markdown editor, writing typography, Continuous mode, goals and Focus Mode.
- **Reread and revise** with Preview, annotations, snapshots, comparison, restoration, collaborative review and DOCX Review.
- **Format and publish** with Edition, Composition, Layout, templates, footnotes, bibliography and Markdown, DOCX, EPUB, ODT, PDF or Pandoc-package export, with 16:9 Presentation when relevant.

Not every project needs every step. Feuillets keeps the whole chain available while letting each author choose the parts that fit the work.

## No imposed writing method

Feuillets provides tools without imposing a narrative model. You can use only the Binder and the editor, start a quick draft, build a fiction project with narrative threads and Timeline, develop documentary work with Research and citations, prepare a course or essay, organize a trilogy as independent works inside one project, or keep a folder of independent texts.

Properties and metadata remain optional and adaptable to the project. Fiction, Non-fiction and Free are creation presets, not requirements for how a manuscript must be written.

## From one sheet to a manuscript

A sheet may remain an article, short story, column or standalone chapter. Several sheets may become a collection. A long project can progressively add:

- a hierarchical **Binder**;
- **Cards**, **Outline**, **Story arcs** and **Timeline**;
- a project, folder or sheet **Notebook** workshop with free notes, connections, an inspector, styles, stacks and mind maps. The project Binder Plan opens in the project Notebook;
- project **Research**;
- **working annotations**;
- **Continuous** mode, to write several sheets as one manuscript;
- snapshots, versions, backups and comparisons;
- native **collaborative review**;
- **DOCX Review** for Word feedback;
- the **Edition** tab for Composition and Layout;
- optional **semantic roles** for variants, extractions and collections without duplicating the manuscript;
- a 16:9 **Presentation** rendering from the same Markdown;
- Markdown, DOCX, EPUB, ODT and PDF export.
- a portable **Pandoc package (.zip)** when an external academic workflow needs a CSL-formatted result.

See [From a short text to a series](docs/FROM-SHORT-TEXT-TO-SERIES.md).

## Start with an existing folder

Any existing vault folder can become a Feuillets project **without moving, renaming or converting personal files**.

Feuillets can also create **Fiction**, **Non-fiction** and **Free** projects. New project structures follow the active interface language (such as `Manuscript` and `Research` in English, or `Manuscrit` and `Recherche` in French). Auxiliary spaces live under `_Feuillets` when needed: Research, Resources, Edition, Journal, Snapshots, Backups and Output. Switching interface language never renames existing folders or alters user content. Historical paths remain recognized without destructive migration.

![Start a Feuillets project](docs/creer-premier-projet.gif)

## Write

A sheet remains open in Obsidian's native Markdown editor. Feuillets can add controlled width, typography, paragraph indents, line spacing, typography helpers, manuscript-wide find/replace, footnotes, citations, typewriter scrolling and **Focus Mode**.

Use **Reorder text** to enter a local editor mode: drag a paragraph, or a selection contained within one paragraph, to a visibly marked insertion point. Press **Escape** to leave the mode; each move is one Undo step and preserves the exact Markdown.

![Write with controlled typography and Focus Mode](docs/feuillets-concentration.png)

## Organize with the Binder

The **Binder** is primarily for finding and moving text. It can:

- create, rename and move folders and sheets;
- multi-select;
- search and filter;
- isolate one folder and return to the full project;
- open a file, folder or selection in **Preview**;
- open a folder or scope in **Continuous** mode;
- link an existing Research folder from anywhere in the vault;
- switch between the **single Binder** and **split view**.
- optionally show a sheet’s H1 to H6 Markdown structure, navigate its headings, and move, promote or demote a complete section with its descendants.

In split view, the left pane reflects the current navigation layers: **Manuscript**, **Research**, **Workspaces** and **Vault**. The right pane remains the working Binder and reflects the active workspace; it keeps the same rows, menus, selections and interactions as single view.

See [Binder and navigation](docs/BINDER-AND-NAVIGATION.md).

## Continuous mode: several files, one editable manuscript

**Continuous** mode assembles a file, folder, selection or project into **one continuous editor**. Sheet boundaries remain visible and protected; edits are redistributed to the corresponding source Markdown file.

It can also filter the active scope (status, label, POV, progress, tag, relative or custom date periods, and saved filters) and display sheets in three orders: **Binder order** (default), **Chronological (oldest first)**, or **Chronological (newest first)**. Reordering is display-only: it never alters Binder order, files on disk, or export compilation order. A filtered or date-sorted selection can also be opened directly in Continuous mode from the **Outline**.

It also supports **Reorder text** within each sheet: paragraphs or fragments contained in one paragraph can be moved, but never across a sheet boundary.

No composite manuscript is created on disk and no batch of Obsidian tabs is opened. Continuous and Preview can stay synchronized on the same scope.

![Write several Markdown files as one editable manuscript in Continuous mode](docs/feuillets-continu.gif)

See [Continuous mode](docs/CONTINUOUS-MODE.md).

## Several views of the same files

| Need | View |
|---|---|
| Navigate | Binder |
| Reorganize visually | Cards |
| Inspect information | Outline |
| Follow narrative threads | Story arcs |
| Check event order | Timeline |
| Write several sheets together | Continuous |
| Read the composed document | Preview |
| Explore ideas for a project, folder or sheet | Notebook |

These views do not create parallel databases: they show the same files from different angles. In the **Board**, **Outline** (including the **Date** column header context menu), and **Timeline**, dates can be displayed in **Long** (`28 August 2026` / `August 28, 2026`, default), **Short** (`28/08/26` / `08/28/26`), or **ISO** (`2026-08-28`) format, including optional times while preserving partial, historical, and approximate dates without truncating historical years; this preference is display-only, stored per project and workspace, and preserved in `.zip` backups and `.feuil` packages. The **Notebook** is a visual workshop for free notes, relationships and mind maps at project, folder or sheet level. Create a sheet Notebook from the sheet’s context menu. The project Binder Plan targets the complete manuscript in the project Notebook and changes the Binder only through explicit application.

See [Notebook — from ideas to manuscript](docs/HOW-TO-NOTEBOOK.md).

![Multiple views: Story arcs, Outline, Timeline and Cards](docs/feuillets-mosaique-narrative.png)

## Right-hand panel

Feuillets now groups seven public tabs in the right panel:

| Tab | Purpose |
|---|---|
| **Sheet** | Synopsis, summary, working notes, properties, annotations, footnotes and Context |
| **Research** | Documentation, characters, places, events, sources, bibliography and linked folders |
| **Journal** | Writing journal and tracking |
| **Edition** | Composition, Layout and editorial documents |
| **Statistics** | Sheet, selection and project statistics |
| **Proofreading** | Text analysis, collaborative review, DOCX Review and snapshot comparison |
| **Notebooks** | Notebook contexts, selection inspector, tools and creation defaults |

Project configuration is opened from **Manage projects…**, where project information, goals, Source-sheet citation style, YAML properties, statuses, labels and tags are configured.

## Research that adapts to an existing vault

Feuillets recognizes its usual Research roots, but you can also **link any existing vault folder** to a Binder folder or sheet. Linked folders appear in the Research panel without being moved, copied or renamed. Their files can be opened in a new tab or side by side, while rename, move, duplicate and trash actions remain unavailable from this external linked-folder entry point.

See [Research and linked folders](docs/RESEARCH-AND-LINKED-FOLDERS.md).

## Notebook: capture, connect and develop the manuscript

Notebook is a visual workshop in native Canvas: frameless or styled notes, file cards, typography, straight/curved/Map connections, colors and arrows. Drag a free note onto another to connect them, or connect several notes to one destination. The inspector, floating toolbar and menus offer tools appropriate to the selection.

Align, distribute or stack notes. A one-time stack arranges them once; a dynamic stack retains a relationship and follows height changes. Default styles apply to future free cards and connections without transforming existing or structural elements.

Find project and folder Notebooks under **Notebooks**. Add sheets, develop a mind map, and convert chosen ideas into manuscript or Research files. **Create or update the project Binder Plan** works on the complete manuscript in the project Notebook, before **Apply to binder**. Advanced Canvas remains optional.

[Follow the Notebook workflow](docs/HOW-TO-NOTEBOOK.md).

## Cross-references and editing tools

**Cross-reference…** inserts a reference or links selected text to a section, captioned image, table or appendix. Live Preview and Continuous show contextual values with a subtle underline and tooltip; Markdown retains human-readable text. Preview and exports resolve references within the retained composition. These references are separate from bibliographic CSL citations and do not require the CSL companion.

Multi-sheet search/replace provides scope selection, occurrence navigation, Markdown protection, preview and dedicated global undo. Local paragraph settings complement the template; live language checking can use Feuillets-Grammalecte.

See [Cross-references](docs/CROSS-REFERENCES-EN.md) and [Writing and correction](docs/WRITING-AND-CORRECTION.md).

## Project YAML property mapping

In **Manage projects… → YAML properties**, Feuillets can map its logical fields to properties already used in your vault: synopsis, summary, status, POV, label, goal, narrative thread, characters and date.

Mapping performs no destructive migration. Feuillets adapts to existing properties instead of requiring them to be renamed.

See [Project and YAML properties](docs/PROJECT-AND-YAML-PROPERTIES.md).

## Working annotations

A manuscript selection can receive a free-form annotation. The passage is highlighted in the editor, the annotation can be read, edited or deleted, and a central list lets you find annotations again.

Annotations remain **outside Markdown** and are never exported.

See [Working annotations](docs/WORKING-ANNOTATIONS.md).

## Proofreading and comparison

Before a major rewrite, take a **snapshot** of the sheet or project. Rewrite normally, then use **Compare a version** to confront the current state with that snapshot. The comparison view helps identify additions, deletions, replacements and moves, and can restore a precise passage without rolling back the whole text.

Proofreading separates several needs:

- built-in **Text analysis** and optional linguistic providers;
- native **Collaborative review** through `.feuillets` packages;
- **DOCX Review** for tracked changes and comments from Word;
- **Comparison** with a snapshot or another state.

The comparison view distinguishes additions, deletions, replacements and moves. Cut/paste operations can be recognized as moves. **Changes** mode is for handling differences; **Versions** mode removes diff decorations for side-by-side reading. Linked scrolling is optional.

![Comparison view with changes detection](docs/feuillets-comparaison.png)

See [Rewriting, backups and versions](docs/REWRITING-BACKUPS-AND-VERSIONS.md).

## Collaborative review

Feuillets can create a `.feuillets` package for one sheet, one folder or the whole project. The reviewer imports it into Feuillets, works on a local copy, adds notes and returns a package. The author imports that return, compares it with both the sent text **and** the current manuscript, then applies, ignores or handles each proposal manually.

The exchange can continue for several rounds without exposing the rest of the vault.

See [Collaborative review](docs/COLLABORATIVE-REVIEW.md).

## Edition: Composition and Layout

The **Edition** tab contains the document-production surfaces:

- **Composition**: manuscript content, First page, front matter, contents/table of contents, tables, bibliography, appendices and structure;
- **Layout**: Page, Body text, Headings and Blockquote.

The **First page** has one owner only: Composition. Its presentation uses the same template model as Preview and export.

Edition groups **Scope**, **Content**, **Format** and **Export**, alongside Preview refresh. The Content menu selects the full document, an extraction or a collection. Notes in the **Editorial folder** can have their own templates. The packet composer assembles the selected documents, and Courrier can track submissions. [Editorial folder and submissions](docs/COMPOSITION-AND-EXPORT.md#editorial-folder-and-submissions)

![Preview, compose and export a manuscript with Feuillets Edition](docs/feuillets-edition-apercu.gif)

See [Composition and export](docs/COMPOSITION-AND-EXPORT.md).

## Semantic publishing and Presentation

Feuillets can optionally annotate selected passages with **semantic roles** such as definition, question, solution, evidence, source, summary or recommendation. Roles are never mandatory — a novel, essay or article can ignore them completely.

Those roles can then drive, without duplicating source text:

- a **content variant** that hides selected roles while keeping the document;
- a **content extraction** that keeps whole structural sections located through roles;
- a **content collection** that gathers role blocks themselves with heading context.

The same Markdown can also be rendered as a 16:9 **Presentation**. Slides are separated with `---`, layout remains automatic whenever possible, and `[!speaker-notes]` are not projected.

See [Semantic roles](docs/SEMANTIC-ROLES.md), [Content variants, extractions and collections](docs/CONTENT-VARIANTS-EXTRACTIONS-COLLECTIONS.md), [Presentation](docs/PRESENTATION-EN.md) and the [publishing tutorial](docs/SEMANTIC-PUBLISHING-TUTORIAL.md).

## Preview and export

**Preview** is the real paginated document used to judge composition. It can represent one sheet, one folder, a selection or the whole project.

### Paginated footnotes

In paginated Preview and PDF, a footnote is composed at the bottom of the page containing its first call. Its height is reserved during pagination, so body text is reduced or moved to the next page instead of overlapping the note. Repeated calls do not duplicate the note definition. In multi-column layouts, footnotes remain full-width below the columns.

The source remains ordinary Markdown (`[^1]`); only the displayed marker is smoothed in the composed document. Current limitation: a single footnote taller than the usable height of one page is not yet split across pages.

### BibTeX citations and Pandoc package

Open **Research → References** and use the settings button to choose the applicable `.bib` bibliography, `.csl` style and citation rendering mode. **Manage projects → Citation format** also exposes the project-level bibliography and CSL style; project resources remain separate from resources explicitly associated with child workspaces. At the project root, these settings apply to the project; in a workspace, they can inherit from the project or parent workspace, or use local overrides. Type `[@` in a sheet to choose references and locators. The three rendering modes are **Raw citekeys**, **Author-date** (Feuillets’ lightweight renderer) and **Native CSL**, which uses the optional [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) companion running locally in Obsidian.

Native CSL renders citations in Live Preview, Reading Mode, Continu, paginated Preview and PDF/DOCX/EPUB/ODT exports. It supports note-based styles with document citation state and CSL bibliographies in Preview and those exports. An unknown citekey leaves only its entire cluster in raw syntax; other valid citations continue rendering. Global engine or resource failures preserve raw syntax throughout the document. Manuscript and compiled Markdown keep semantic Pandoc citations. The simple Feuillets bibliography and **Pandoc package (.zip)** remain available; the package contains `manuscript.md`, `pandoc.yaml`, required `.bib` files, the applicable CSL and local media for an independent external workflow. Feuillets remains usable without the companion and never installs or launches Pandoc. The companion is optional for Feuillets, but **Native CSL** requires **Feuillets CSL**, installed and enabled separately; **Author-date** does not require it. See [BibTeX citations and Pandoc package](docs/BIBTEX-CITATIONS-AND-PANDOC.md).

For companion update order, version compatibility and mandatory CI checks, see [Feuillets / CSL integration](docs/CSL-INTEGRATION.md). Full isolation of cited incompatible, ambiguous or cyclic references requires both corrected plugins; update Feuillets first.

Native formats:

- **compiled Markdown**;
- **DOCX**;
- **EPUB**;
- **ODT**;
- **PDF** through the desktop system print dialog.
- **Pandoc package (.zip)** for an optional external Pandoc run.

V2 templates are shared by Preview and exports. Templates can be created, duplicated, renamed, or imported from Ulysses styles and Word templates when properties can be represented.

![Preview with pagination and formatting](docs/feuillets-apercu.png)

## Import from Scrivener

On desktop, Feuillets can import a Scrivener project and recover compatible Binder structure, text, useful metadata, Research and resources. **Scrivener Binder order is now persisted explicitly**, independent of vault alphabetical sorting.

![Import Scrivener with full structure preservation](docs/feuillets-import-scrivener.png)

See [Import a Scrivener project](docs/IMPORT-SCRIVENER-EN.md).

## Freedom, privacy and security

- ordinary Markdown and folders;
- local operation;
- no telemetry;
- no manuscript upload to a Feuillets service;
- no Pandoc or external conversion executable is installed, located or run by Feuillets;
- collaborative review transported through `.feuillets` files explicitly exchanged by users;
- desktop Scrivener import is an explicit user action;
- GPL-3.0 source.

See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md).

## Installation

### Community Plugins

1. Open **Settings → Community plugins**.
2. Search for **Feuillets**.
3. Select **Install**, then **Enable**.

Feuillets requires Obsidian 1.13.0 or newer.

### Manual installation

Download `main.js`, `manifest.json` and `styles.css` from the [latest GitHub release](https://github.com/Sargon01/Feuillets/releases/latest) and place them in:

```
<your vault>/.obsidian/plugins/feuillets/
```

Then enable it in **Settings → Community plugins → Installed plugins**.

## Ecosystem

Feuillets is designed to work independently, and also pairs well with:

- **[Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL)** — Optional native Citation Style Language engine for BibTeX/Pandoc citations and CSL bibliographies.
- **[Feuillets-Grammalecte](https://github.com/Sargon01/Feuillets-Grammalecte)** — Optional local French spelling and grammar checking, with live correction in the editor and Continuous mode and additional review support in Proofreading.
- **[Courrier](https://github.com/Sargon01/Courrier)** — Optional editorial submissions and correspondence workflow. Feuillets’ DOCX export and review do not require it.
- **[Advanced Canvas](https://github.com/Sargon01/Advanced-Canvas)** — Enhanced Canvas features for Notebook and research visualization.

![Feuillets ecosystem](docs/feuillets-ecosysteme.png)

## Interface and languages

Feuillets supports French and English interfaces out of the box, with English serving as the technical fallback. New project templates and default folder names reflect the active Obsidian interface language, while switching language never renames existing project folders, files or metadata.

## Documentation

- **[Historical 3.0.2 notes](docs/RELEASE-3.0.2.md)** · [Français](docs/VERSION-3.0.2.md)
- Complete documentation index: [docs/README.md](docs/README.md).

> **Feuillets — write first, build later.**

### Automatic rewrite history

Enable **Automatic history** in Appearance to retain per-sheet rewrite interventions in Markdown and Continuous mode (10-minute inactivity by default). The Journal tab groups interventions in collapsible sheet entries following Binder order, with remembered expansion, counts and latest dates. Expand a sheet for dates, before/after word counts, signed changes and the existing comparator. Sheet opens the history of the writing document and also compares retained states with the current text. Proofreading retains Compare a version for manual snapshots. Local history is excluded from `.feuil` sharing; manual snapshots and backups keep their roles. See [behavior and recovery limits](docs/REWRITE-HISTORY.md).

## Rewrite history and formatting marks

In **Settings → Interface → Appearance**, enable **Automatic history** (off by default), then write normally in Markdown or Continuous mode. Each sheet’s changes are grouped into interventions by a configurable inactivity period (10 minutes by default); before and after states are stored locally. A word-count change does not capture every rewording.

In **Journal**, expand sheet groups in Binder order and page through earlier interventions. In **Sheet**, open the current document’s history directly; in Continuous mode it follows the sheet under the cursor. Select an intervention to compare its before and after states, or **Compare to current** to compare its ending with the current text. Comparisons are read-only and passages can be selected and copied. The unsaved Markdown editor buffer is used when available; Continuous mode compares against the last saved state. Refreshes preserve navigation, focus and scrolling. Turning the option off keeps existing history, which is excluded from `.feuil` exports.

History lets you inspect successive steps; it is neither a guaranteed backup nor automatic restoration. **Manual snapshots** provide reference points and passage restoration; **manuscript versions** explore another editorial direction; **ZIP backups** protect against file loss. See the [history guide](docs/REWRITE-HISTORY.md) for recovery limits.

In **Interface → Appearance**, **Show formatting marks**, or the **Show/hide formatting marks** command, displays spaces, tabs and paragraph-end marks in Markdown and Continuous editors. This optional display changes neither Markdown text nor Preview.
