# Feuillets

[Français](README-fr.md) · [Official website](https://sargon01.github.io/feuillets-site/)

## Text before system

Feuillets brings writing, structure, research, revision, and editorial production together in Obsidian. Start with a folder of Markdown files or the built-in **Candide** demo. Use the same files to draft a book, compose a thesis chapter, prepare a lesson, or reread meeting minutes before writing a report.

Go to [installation](#installation), [try Candide](docs/DISCOVER.md#discover-feuillets-in-five-minutes-with-candide), or browse the [guides](docs/README.md).

**Feuillets 4.4.0** introduces **Active Reading** across both external and in-vault documents: floating preview and side-by-side panes for external PDFs (with manual page bookmarking and automatic `#page=N` resume on desktop), one-click **Open with its reading sheet** placing the PDF on the left and its editable Source sheet on the right, bidirectional right-click navigation from Source sheets (including Continuous), and full Source-sheet parity for linked vault libraries using Obsidian’s native PDF viewer. [Release notes](CHANGELOG.md#440) · [Research and linked folders](docs/RESEARCH-AND-LINKED-FOLDERS.md) · [Compatibility and limits](docs/COMPATIBILITY-AND-LIMITS.md)

## Choose a workflow

| Your situation | First step | Result and guide |
|---|---|---|
| **Literary writing.** You are preparing a novel or trilogy. | Open Candide or your own scenes in the Binder. | From Notebook ideas to a revised and composed manuscript. [Write a novel or trilogy](docs/AUTHOR-WORKFLOW.md) |
| **Academic writing and research.** You are writing a thesis, dissertation, or article. | Link a source folder to the chapter. | A chapter with citations, notes, figures, references, and equations. [Write a thesis chapter](docs/THESIS-WORKFLOW.md) |
| **Teaching.** You need an exercise, an answer key, and slides. | Write a lesson and mark the questions and solutions. | A student sheet, answer key, extracts, and handout from the same Markdown. [Publish from one source](docs/SEMANTIC-PUBLISHING-TUTORIAL.md) |
| **Professional and documentary work.** You need to reread meeting records before writing a report. | Open the folder as a Free project and date the minutes. | A chronological selection and a report with a synthesis you write. [Organize a work folder and meetings](docs/MEETING-MANAGEMENT.md) |
| **Composition and publishing.** Your text is ready for several formats. | Open the document, folder, or work you want to compose. | A deliverable checked in its destination format. [Compose and export](docs/COMPOSITION-AND-EXPORT.md) |
| **Editorial submissions.** You are preparing a packet for a recipient. | Open the Editorial folder and prepare an excerpt, pitch, or statement of intent. | A packet to send, with integrated tracking if Courrier is enabled. [Prepare a submission](docs/EDITORIAL-SUBMISSIONS.md) |

## From folder to final document

1. **Organize.** The [Binder](docs/BINDER-AND-NAVIGATION.md) shows folders and headings inside each sheet. Switch between **Cards** and **Outline** to inspect the same text by synopsis, date, or status. The [Notebook](docs/HOW-TO-NOTEBOOK.md) brings ideas and documents together on a Canvas and can turn an idea into a sheet.
2. **Write and document.** Select sheets and open them in [Continuous](docs/CONTINUOUS-MODE.md) to edit them in one view. Edits go back to each source. Link your [Research](docs/RESEARCH-AND-LINKED-FOLDERS.md). [Context](docs/HOW-TO-CONTEXT.md) surfaces sheets and passages associated with names, aliases, or tags near the cursor. The same dates support [timeline and continuity work](docs/TIMELINE-AND-CONTINUITY.md).
3. **Revise.** Inspect repetitions or chapter balance, take a snapshot, or enable [automatic rewrite history](docs/REWRITE-HISTORY.md#automatic-rewrite-history). Compare two states before restoring a passage. Exchange a [collaborative review package](docs/COLLABORATIVE-REVIEW.md) or process a [DOCX return](docs/HOW-TO-DOCX-REVISION.md) in Word and Feuillets.
4. **Compose.** Choose the scope, content, template, and format. Use Preview to check title pages, captions, notes, and references. Export produces an output from the existing sources. [Composition and export](docs/COMPOSITION-AND-EXPORT.md)

![Candide’s first chapter in the Binder, Markdown editor, and paginated Preview.](docs/media/4.1.1/en/candide.png)

**Demonstrations** · [Organize the Binder (GIF)](docs/media/4.1.1/en/binder.gif) · [Edit two chapters in Continuous](https://sargon01.github.io/feuillets-site/#demo-continuous) · [Compose a paginated document](https://sargon01.github.io/feuillets-site/#demo-composition)

## Work from the same sources

- **Start with your own writing.** Adopt a folder as it is. Fiction, Non-fiction, and Free offer starting layouts and properties. [YAML mapping](docs/PROJECT-AND-YAML-PROPERTIES.md) lets you reuse supported fields in existing notes.
- **Change the scope.** A volume can have its own composition, and a [workspace](docs/WORKSPACES.md) can inherit settings and resources from the project. Works and workspaces apply to existing folders.
- **Produce several outputs.** Optional semantic roles let you hide solutions on a student worksheet, include them in an answer key, and collect definitions for revision. [Presentation](docs/PRESENTATION-EN.md) uses the lesson for slides and handouts.

### Active Reading and documentary resources

Feuillets puts **text before system** and is not a document management system: it **centralizes workflows without centralizing data**. Whether a document lives in Project Research, Workspace Research, a linked vault library, or an external folder on your computer, your original libraries stay untouched and uncopied while becoming directly usable in the context of your projects, workspaces, and sheets.

- **External documentary resources (desktop)**: from **Research → Folders** or the Binder’s Research menu, link external folders or files, drag and drop from your system file manager, or register a **reusable documentary root**. Browsing is on demand and read-only (OS metadata files such as `.DS_Store` and `Thumbs.db` are hidden without touching disk).
- **Integrated external PDF consultation (desktop)**: hover or focus an external PDF to use the same **eye preview button** as internal PDFs (floating preview powered by Chromium’s native PDF viewer over a temporary Blob URL systematically revoked on close or unload), or choose **Open side by side** from its menu. Clicking the filename still opens the original in your system app. A discreet **bookmark** action in the PDF header lets you save a page number locally per document and automatically reopen at `#page=N` across restarts.
- **Active Reading (internal and external parity)**: choose **Open with its reading sheet** (`book-open`) on any PDF—internal or external—to place the PDF on the left and its editable **Source sheet** on the right (reusing existing panes without overwriting unrelated open drafts, creating from your `Sources.md` template when none exists, or picking when several are linked). Right-clicking a PDF link inside a Source sheet (Source, Live Preview, Reading view, or Continuous) opens the PDF on the left while keeping your Source sheet on the right. Internal PDFs always use Obsidian’s native PDF viewer, and new Source sheets for linked documents are always created in the active project or workspace’s canonical `Sources` folder.

**Known limits:** Chromium’s public Web APIs do not expose the current page of an external PDF, so page memory requires saving the page manually for automatic `#page=N` resume; internal PDFs rely on Obsidian’s native PDF viewer (honoring `#page=N` subpaths in links). Unknown external roots may require one-time absolute path entry, read permissions may need renewal after restarting Obsidian, and `file:///` links in Source sheets point to local absolute paths. Out-of-vault browsing and viewing are desktop-only; on mobile, Source sheets and internal PDF Active Reading remain available while external browsing commands are hidden. See [Research and linked folders](docs/RESEARCH-AND-LINKED-FOLDERS.md#active-reading-and-external-documentary-resources).

## Outputs, exchange, and companions

Export **Markdown, PDF, DOCX, EPUB, ODT**, or a [Pandoc package](docs/BIBTEX-CITATIONS-AND-PANDOC.md#use-a-pandoc-package) for an external workflow. PDF uses system printing on desktop. Check [compatibility](docs/COMPATIBILITY-AND-LIMITS.md) for covers, drop caps, equations, note rendering, and mobile limitations.

A [`.feuil`](docs/PORTABLE-FEUIL-PROJECT.md) file transfers a project and supported assets. A [`.feuillets`](docs/COLLABORATIVE-REVIEW.md) file exchanges asynchronous review texts in a readable ZIP. Local Markdown remains the working format. Feuillets runs locally and offline, with no Feuillets account or telemetry. [Privacy](PRIVACY.md)

| Optional companion | What it adds |
|---|---|
| [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) | Local CSL rendering from compatible BibTeX citations and bibliographies. |
| [Feuillets Grammalecte](https://github.com/Sargon01/Feuillets-Grammalecte) | French language checking and linguistic analysis on desktop. |
| [Courrier](https://github.com/Sargon01/Courrier) | Letters and contacts, integrated submission preparation and tracking. |

See [installation and integrations](docs/COMPANIONS-AND-INTEGRATIONS.md). You can also [import a Scrivener 3 project](docs/IMPORT-SCRIVENER-EN.md) on desktop or [bring in supported settings from a Word template or an Ulysses style](docs/COMPOSITION-AND-EXPORT.md#template-imports-and-edition-stability).

## Installation

Feuillets 4.4.0 requires **Obsidian 1.13.0 or later**.

### Community plugins

Open **Settings → Community plugins → Browse**, search for **Feuillets**, then install and enable it. [Obsidian listing](https://community.obsidian.md/plugins/feuillets)

### Manual installation

Download `main.js`, `manifest.json`, and `styles.css` from the [4.4.0 release](https://github.com/Sargon01/Feuillets/releases/tag/4.4.0). Place the three files in `.obsidian/plugins/feuillets/` in your vault, reload Obsidian, and enable Feuillets under Community plugins.

## Documentation

[Discover](docs/DISCOVER.md) · [Learn and explore](docs/README.md) · [Compatibility and limits](docs/COMPATIBILITY-AND-LIMITS.md) · [Official website](https://sargon01.github.io/feuillets-site/) · [Security](SECURITY.md)

<details>
<summary>Earlier section links</summary>

- <a name="write-organize-and-publish-your-projects-in-obsidian"></a>[Write, organize and publish your projects in Obsidian.](#choose-a-workflow)
- <a name="a-manuscript-remains-markdown"></a>[A manuscript remains Markdown](#work-from-the-same-sources)
- <a name="one-manuscript-several-ways-to-work"></a>[One manuscript, several ways to work](#choose-a-workflow)
- <a name="work-locally-without-splitting-the-project"></a>[Work locally without splitting the project](docs/WORKSPACES.md)
- <a name="one-author-workflow"></a>[One author workflow](docs/AUTHOR-WORKFLOW.md)
- <a name="no-imposed-writing-method"></a>[No imposed writing method](docs/PHILOSOPHY.md)
- <a name="from-one-sheet-to-a-manuscript"></a>[From one sheet to a manuscript](#from-folder-to-final-document)
- <a name="start-with-an-existing-folder"></a>[Start with an existing folder](docs/DISCOVER.md#start-with-your-own-writing)
- <a name="write"></a>[Write](docs/WRITING-AND-CORRECTION.md)
- <a name="organize-with-the-binder"></a>[Organize with the Binder](docs/BINDER-AND-NAVIGATION.md)
- <a name="continuous-mode-several-files-one-editable-manuscript"></a>[Continuous mode: several files, one editable manuscript](docs/CONTINUOUS-MODE.md)
- <a name="several-views-of-the-same-files"></a>[Several views of the same files](docs/FEATURES.md)
- <a name="right-hand-panel"></a>[Right-hand panel](docs/WRITING-INTERFACE.md)
- <a name="research-that-adapts-to-an-existing-vault"></a>[Research that adapts to an existing vault](docs/RESEARCH-AND-LINKED-FOLDERS.md)
- <a name="notebook-capture-connect-and-develop-the-manuscript"></a>[Notebook: capture, connect and develop the manuscript](docs/HOW-TO-NOTEBOOK.md)
- <a name="cross-references-and-editing-tools"></a>[Cross-references and editing tools](docs/CROSS-REFERENCES-EN.md)
- <a name="project-yaml-property-mapping"></a>[Project YAML property mapping](docs/PROJECT-AND-YAML-PROPERTIES.md)
- <a name="working-annotations"></a>[Working annotations](docs/WORKING-ANNOTATIONS.md)
- <a name="proofreading-and-comparison"></a>[Proofreading and comparison](docs/REWRITING-BACKUPS-AND-VERSIONS.md)
- <a name="collaborative-review"></a>[Collaborative review](docs/COLLABORATIVE-REVIEW.md)
- <a name="edition-composition-and-layout"></a>[Edition: Composition and Layout](docs/COMPOSITION-AND-EXPORT.md)
- <a name="semantic-publishing-and-presentation"></a>[Semantic publishing and Presentation](docs/SEMANTIC-PUBLISHING-TUTORIAL.md)
- <a name="preview-and-export"></a>[Preview and export](docs/COMPOSITION-AND-EXPORT.md#preview-and-formats)
- <a name="paginated-footnotes"></a>[Paginated footnotes](docs/COMPOSITION-AND-EXPORT.md)
- <a name="bibtex-citations-and-pandoc-package"></a>[BibTeX citations and Pandoc package](docs/BIBTEX-CITATIONS-AND-PANDOC.md)
- <a name="import-from-scrivener"></a>[Import from Scrivener](docs/IMPORT-SCRIVENER-EN.md)
- <a name="freedom-privacy-and-security"></a>[Freedom, privacy and security](PRIVACY.md)
- <a name="ecosystem"></a>[Ecosystem](docs/COMPANIONS-AND-INTEGRATIONS.md)
- <a name="interface-and-languages"></a>[Interface and languages](docs/WRITING-INTERFACE.md)
- <a name="automatic-rewrite-history"></a>[Automatic rewrite history](docs/REWRITE-HISTORY.md#automatic-rewrite-history)
- <a name="rewrite-history-and-formatting-marks"></a>[Rewrite history and formatting marks](docs/REWRITE-HISTORY.md)

</details>
