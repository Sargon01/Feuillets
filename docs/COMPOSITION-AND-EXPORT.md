# Composition and export

> [Français](COMPOSITION-ET-EXPORT.md) · **English** · [Documentation index](README.md)

## Writing is not layout

Feuillets separates the comfortable editor appearance from the composition of the document meant to be read, printed or sent.

## Compose an existing document

Start with a revised file, a cover or illustration, and a draft title page. If the project contains several works, open the work you intend to export and check the scope displayed by **Edition**.

1. Choose a file, folder, selection, work, or project as applicable to the export.
2. In **Composition**, include the title page, front matter, tables, bibliography, and appendices you need.
3. Choose a template in **Layout** and check body and title fonts. Import supported settings from Word or Ulysses if appropriate.
4. Use **Preview** to adjust the title page and inspect the page breaks, drop caps, and image-caption placement.
5. Check references, footnotes, cover cropping, and any numbering that depends on the selected scope.
6. Export and open the file in its destination reader. For a transfer of the whole working project and its supported assets, use [`.feuil`](PORTABLE-FEUIL-PROJECT.md). [Format matrix](COMPATIBILITY-AND-LIMITS.md#composition-outputs)

## Editorial folder and submissions

For a first submission, follow the [guided workflow](EDITORIAL-SUBMISSIONS.md) from manuscript to tracking.

In the Binder, open **Editorial folder** using the folder and cog icon. Open a note in the central editor. **Composition** and **Layout** on the right apply to that note. Each note has its own settings, separate from the manuscript.

Choose a template and settings for each note in Edition. Feuillets alone can compose, save and duplicate a packet configuration, produce its documents. [Courrier 0.2.0](https://github.com/Sargon01/Courrier/releases/tag/0.2.0) or later, when enabled, handles the form, the letter created from the Markdown template and submission tracking. An older build may offer the individual attachment picker. Starting from an existing letter requires Courrier support for copying that letter. Send the files yourself.

1. Click **Compose packet**. Select and order the documents, then choose a **Composite PDF**, **Separate PDFs**, or **Separate DOCX** files. The manuscript or an excerpt and the author and title header are optional. Save the configuration to reopen, edit, or duplicate it.
2. Use **Preview** for working exports. Saving the first output creates the working folder. Change the filename to keep both outputs, or confirm replacement. An existing DOCX is copied as a separate attachment.
3. With Courrier active, choose **Prepare a submission** using one of these routes.

   - **From the generic letter.** Enable **Letter template**. Courrier starts a new letter with the project’s cover-letter text for you to tailor to the selected recipient.
   - **From an existing Courrier letter.** Select it in the document list. Courrier keeps its layout and fills in the recipient. Confirm to create an independent copy. The source letter remains available for future submissions. Selecting a tracked letter opens its existing record.
   - **Without a letter.** Turn off **Letter template**, leave Courrier letters unselected, and add the documents you need. Courrier creates a tracking record for the recipient or portal.

4. In **Submission tracking**, click the recipient to open their record. The action menu opens **Preview and export**, the outgoing folder, and the archived version. On desktop, choose **Print or save as PDF** to produce a PDF. Use the native dialog to select the displayed filename and destination. Feuillets detects a file saved directly in the outgoing folder. Use **Import PDF** to select a file saved elsewhere.
5. After sending the files, choose **Mark as sent**. Courrier checks and copies the packet into sent versions, then records the sent and follow-up dates. **Duplicate submission** reuses the configuration for another recipient.

Cancelling the Courrier form returns to the composer. Cancelling the print dialog leaves the PDF pending. The native dialog controls saving, the destination, and print settings. For a composite packet, check each part’s paper size and margins in the resulting PDF because the print dialog and driver affect them. If you delete a source or move it outside the editorial area, the configuration continues to show it. Restore the source or remove it from the composition before generating the packet.

Feuillets checks the basic structure of PDFs imported or found at the expected path and flags invalid or truncated files. This check does not verify page contents. A `.feuil` archive carries editorial documents and configurations within the project. Transfer Courrier settings, address book and external resources separately. [Portable project](PORTABLE-FEUIL-PROJECT.md)

## Edition tab

The **Edition** tab contains the document-production surfaces, including **Composition** and **Layout**. It works with the real **Preview** and the export bar.

There are only two modes:

- **Composition**;
- **Layout**.

Export is no longer a third tab. Edition groups **Scope**, **Content**, **Format**, **Export** and **Refresh Preview** in the top bar.

## Composition

The Composition home page summarizes the document:

- **Manuscript content** — choose included sheets;
- **Content variants** — keep the document while hiding selected roles;
- **Content extractions** — keep whole sections containing selected roles;
- **Content collections** — gather selected role blocks with heading context;
- **First page** — content and presentation;
- **Front matter**;
- generated contents/table of contents and tables;
- bibliography and appendices;
- manuscript structure and footnote-related options.

Subpages return to Composition without opening a new Obsidian view.

## Roles, variants, extractions and collections

Optional **semantic roles** describe what a passage does — for example `definition`, `questions`, `solution`, `preuve`, `source`, `synthese` or `recommandation`.

They do not replace Markdown headings or ordinary text. A project can ignore them entirely.

When useful, Composition can define:

- a **variant**: same document, selected roles hidden;
- an **extraction**: whole structural sections containing selected roles;
- a **collection**: selected role blocks with heading context.

A variant can combine with an extraction or collection. Extraction and collection are alternative derivation modes.

See [Semantic roles](SEMANTIC-ROLES.md) and [Content variants, extractions and collections](CONTENT-VARIANTS-EXTRACTIONS-COLLECTIONS.md).

## First page

There is one owner for **First page** in Edition: **Composition → First page**.

It combines content/inclusion with first-page presentation exceptions and uses the same template model and miniature as the rest of the layout pipeline.

## Full-page cover

In **Edition → Composition → Before manuscript → Front matter**, choose an image from the vault. Feuillets enables the cover with **Fill**, which preserves proportions and crops from the center when needed. **Fit** centers the whole image and leaves white bands when the proportions differ. You can turn the cover off, replace the image or remove it.

The cover applies to the complete project or book in Preview, PDF and DOCX. It precedes the other front matter, follows the template’s page size and orientation, and counts as a document page with no visible folio. In a two-up PDF it occupies one logical page. If the image becomes unavailable, the remaining pages are still available. EPUB and ODT omit this full-page cover. Physical edge-to-edge printing requires a paper size and borderless mode supported by the printer and its driver.

A `.feuil` archive carries the setting and its image when the file is accessible. Folder-based ZIP backups include images stored within the project at their original paths.

![The second volume’s cover occupies a full page in Preview.](media/4.1.1/en/full-page-cover-poster.png)

## Illustration layout

In Preview and PDF, oversized illustrations can be scaled down proportionally to fit with their captions. If the illustration and caption fit on an empty page, Feuillets moves them at their original size. DOCX adjusts illustrations to the template geometry and preserves formatted captions and supported local images in footnotes.

![Paginated Preview keeps the survey map and its caption on the same page.](media/4.1.1/en/figure-caption.png)

## Equations in Word

Inline (`$…$`) and display (`$$…$$`) Markdown formulas export as editable Word equations when conversion is supported, including in footnotes. If conversion fails, the DOCX keeps the LaTeX formula as text when its source is available or shows an explicit placeholder.

## Layout

Categories are:

- **Page** — format, orientation, margins, mirrored margins, columns, gutter, header and footer;
- **Body text** — font, size, line spacing, alignment, indents, spacing, hyphenation, profile and French typography at export;
- **Headings** — heading-level styles, spacing and page breaks;
- **Blockquote** — quotations, indents/margins, color, italic and scene separator.

Controls that do not apply are hidden, such as gutter with one column or header details when the header is disabled.

## V2 templates

Preview and exports share the same template model. You can use built-ins, create/duplicate templates, rename/delete custom templates, import Ulysses styles, or import Word `.docx`/`.dotx` templates for representable properties.

### Drop caps

In **Layout → Body text → Paragraphs**, turn on **Drop caps** and choose H1, H2 or both. A **dropped** initial spans 2 to 5 lines. A **raised** initial sits on the first line’s baseline and extends above it. Its size follows the body font size and line spacing.

For **short paragraphs**, **Automatic** reduces the drop height to the available lines or uses a raised initial for a single-line paragraph. You can also choose **Raised**, **Small caps** or **No drop cap**. **Dialogue openings** marked by an em dash or en dash use small caps by default. Small caps style the first three words and keep the initial capital and dash at their usual size. Openings with quotation marks alone follow the regular prose settings.

The initial inherits the body font and color. Clear the Font field or reset the color to restore inheritance. The enlarged letter can have 0 to 36 pt of horizontal spacing. Applying an opening treatment removes the first-line indent for that paragraph. **No drop cap** retains the usual indent. V2 templates retain these settings when duplicated or transferred as a template file. A .feuil exchange also carries independent editorial document templates.

A run of headings that includes a selected level gives the first prose paragraph a single drop cap. This applies to Markdown headings and headings generated during composition. Subheadings and blank paragraphs leave the drop cap pending. A scene divider or manual page break ends that sequence. A selected heading after a break can start a new one.

Front matter, lists, tables, blockquotes, captions, generated bibliographies, footnotes and technical blocks use their normal text size. Opening quotes and dialogue dashes keep their reading size. Latin, Greek and Cyrillic initials support drop caps, including combining accents. Right-to-left and other writing systems keep their usual typesetting. If an opening cannot fit with its drop cap on an empty page, Preview and PDF typeset the paragraph at normal size.

Opening treatments appear in **Preview**, **PDF** and **DOCX**. Preview and PDF measure lines within the template’s column. DOCX estimates the line count using the font, first-line indent and column width in the Word document. A paragraph close to a line boundary can receive a different treatment in Word. DOCX uses a native frame for a dropped initial, a larger baseline-aligned character for a raised initial, and Word’s Small Caps run property. Word and Ulysses style imports leave the setting off. EPUB, ODT and Markdown export the complete text. Source Markdown sheets stay intact.

## Scope

Composition can target one sheet, a folder and descendants, a file/folder selection, or the whole project. Descendants are deduplicated when both a parent folder and child are selected.

## Export

On desktop, **Preparing PDF…** is shown while the document is composed before the native dialog opens. Feuillets waits for the print cycle to finish before releasing the rendering, without receiving confirmation of the saved file. Automatic PDF bookmarks are unavailable. DOCX output respects custom font families for H1–H6, and pathless front-matter segments retain their type during bookmark generation.

The compact toolbar follows **Scope → Content → Format → Export**.

- **Scope** chooses the files involved.
- **Content** chooses the full document, an extraction or a collection.
- **Format** chooses the output format.
- **Export** runs the operation with the current choices.

Scope uses the same `CompileScope` model as the rest of the pipeline: sheet, folder, selection or project.

### Composition inside an independent work

A folder declared as a **work** becomes an editorial root. In its context, project scope means that work rather than the containing series or collection. Preview and export use the same boundary.

The work initially inherits the main project Composition. Customizing it creates a local composition without rewriting the parent: structure roles and numbering, first page, front matter, generated contents, bibliography, appendices and output choices remain attached to the correct work. Resetting the local composition returns to inheritance.

Before export starts, Feuillets saves any pending Continuous edits, then exports from the real source files. If those writes cannot be secured, export does not start. Opening Preview is not required before exporting.

## Output name

The manuscript file name is no longer a normal visible Edition control. Feuillets resolves a name from context/preset while preserving historical `compileFileName` values for compatibility.

Output writing also handles case collisions on macOS, so an existing `Manuscrit.md` can be updated even if an old setting requests `manuscrit.md`.

## Two A5 pages on A4

In **Layout**, choose an **A5** template. In the page format and orientation settings, choose **2 × A5 on A4 — successive pages** for consecutive pages or **2 × A5 on A4 — same page ×2** for two copies. Check the system dialog and resulting PDF. [Slides and handouts](PRESENTATION-EN.md#print-slides-and-handouts) use a separate Presentation setting.

## Preview and formats

Preview is the visual reference before export and shares composition/template/pagination logic where relevant.

It accepts a sheet, folder, selection or project scope. For a large scope, Feuillets may show an initial portion quickly and then complete the full document; the final rendering replaces the provisional preview. Export always uses the complete requested scope, and Preview is never required for export.

### Paginated footnotes

In paginated Preview and PDF, Feuillets assigns each note definition to the page containing its **first call**. Footnote height is measured and reserved during pagination, reducing the body area available on pages that contain notes.

Repeated calls remain visible in the text without reserving the definition again. In multi-column composition, the body keeps its columns while the footnote area spans the full width below them. Source Markdown and its `[^1]` markers are not rewritten.

A single footnote taller than the usable height of one page is not yet split across pages. This limitation does not affect ordinary or multi-paragraph notes that fit within the available area of a page.

[See the footnotes in the Composition demonstration](https://sargon01.github.io/feuillets-site/#demo-composition)

### BibTeX citations and Pandoc package

A workspace can resolve a `.bib` file, and optionally a CSL style, from its associated Research folder. The active sheet uses its own association first, then its physical ancestor folders: sibling workspaces are never included. Type `[@` to search the catalog and insert one or more citekeys with optional locators.

Choose **Raw citekeys**, **Author-date** or **Native CSL** under **Citations and bibliography**. Author-date keeps Feuillets’ lightweight rendering; Native CSL requires the optional [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) companion, a `.bib` bibliography and a `.csl` style. Native CSL renders citations, including note-aware styles, in paginated Preview and PDF/DOCX/EPUB/ODT, and can include a CSL bibliography when enabled in Composition. Missing or unsafe CSL results leave raw syntax visible. The Research panel and simple Feuillets bibliography remain available. Compiled Markdown always keeps semantic Pandoc citations.

Choose **Pandoc package (.zip)** for an independent external Pandoc/citeproc workflow, including university or journal styles. It remains available alongside Native CSL. The archive contains the compiled `manuscript.md`, `pandoc.yaml`, only the bibliographies needed by the compiled scope, the applicable CSL and copied local media. Feuillets never runs Pandoc; process the archive with your own Pandoc installation or workflow. See [BibTeX citations and Pandoc package](BIBTEX-CITATIONS-AND-PANDOC.md).

Native output: compiled Markdown, DOCX, EPUB, ODT and desktop PDF through the system print dialog. Source Markdown is never replaced by the export artifact.

When an extraction or collection is selected, Markdown export intentionally remains a source export; content derivations apply to the document-format publishing pipeline.

For a guided example, see [Tutorial — publish several outputs from one source](SEMANTIC-PUBLISHING-TUTORIAL.md).

## Internal references, images and tables

[Internal cross-references](CROSS-REFERENCES-EN.md) to sections, captioned images, tables and appendices resolve against the files and ranges actually retained. Targets excluded by scope or content derivation leave human-readable reference text. Reference counters are separate from page numbers and hierarchical heading numbering. Compiled Markdown resolves these references while preserving bibliographic Pandoc citekeys.

Portable images use `![Caption](path)`; resources from several chapters resolve relative to their own source files, including repeated image filenames. Caption/resource actions are described in [Writing and correction](WRITING-AND-CORRECTION.md).

- **DOCX** retains Markdown tables as Word tables, with headers, empty cells, simple alignment and supported inline formatting.
- **ODT** produces native tables and embeds resolved local PNG, JPEG, GIF and SVG images, with proportional dimensions and captions. This exporter does not embed WebP; missing or unsupported media are reported.
- **EPUB** is reflowable: page breaks and metrics depend on the reader.
- **PDF** follows desktop paginated rendering and system printing; an equivalent mobile export is not provided.

Exported references are text, not recalculating Word fields. Tables and media do not guarantee identical layouts across Word, LibreOffice, Pages and ebook readers. Check the document in its destination application. Historical [validation reports](validation/cross-reference-export-finish.md) identify what was actually tested.

## Template imports and Edition stability

Ulysses import concerns **styles** `.ulstyle` / `.ulss`, not complete library import. A Word `.docx` / `.dotx` template supplies properties representable by Feuillets templates, without guaranteeing reproduction of every Word feature. Scrivener project import is a separate desktop workflow.

Automatic Edition refreshes preserve the current subpage, fields and usable focus. Preview can follow reading/caret context without reopening; check scope and template before exporting nonetheless.
