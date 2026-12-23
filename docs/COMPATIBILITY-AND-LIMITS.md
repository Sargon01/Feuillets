# Compatibility and limits

[Français](COMPATIBILITE-ET-LIMITES.md) · [Documentation](README.md) · Feuillets 4.6.1

## Platforms

Feuillets 4.6.1 requires Obsidian 1.13.0 or later. Mobile availability below follows from the manifests and code paths. That availability does not establish a device test result. The [validation reports](README.md#archives-et-notes-de-version--archives-and-release-notes) identify the environments and scenarios that were actually observed.

| Platform | Workflow and constraints |
|---|---|
| macOS | Desktop supports Binder, Continuous, Composition, DOCX Review, Scrivener import, and PDF through printing. Earlier validation records cover specific Obsidian scenarios and some DOCX scenarios in Word for Mac. |
| Windows | The same desktop workflow is available in the code. Check DOCX rendering in your suite and the Windows print dialog settings. These documents do not report a full Windows validation run. |
| Linux | The same desktop workflow is available in the code. Check equations, fields, and styles in your chosen DOCX reader, especially for files destined for Word. The print dialog and driver determine print capabilities. |
| iOS | The code allows Binder, Continuous, Research, Preview, and non-print exports. In **DOCX Review**, select a file already in the vault. External resource browsing outside the vault (commands hidden; Markdown Source sheets remain accessible), Scrivener import, Grammalecte, and PDF printing for the manuscript or Editorial folder are unavailable. Printing from Presentation depends on the WebView. No physical iOS run is documented here. |
| Android | The same scope is inferred, with Android-specific gestures and file pickers. Menus, Canvas manipulation, external file locations, and Presentation printing still need device checks. External resource browsing outside the vault is unavailable (Markdown Source sheets remain accessible). No physical Android run is documented here. |

### Active Reading and external documentary resources

Browsing and integrated viewing of external folders and PDFs (outside the vault) are available on **Obsidian desktop only**, using standard Web APIs (`FileSystemFileHandle.getFile()`, temporary Blob URLs revoked on close, and `<embed type="application/pdf">`, with no Node.js and no private Electron APIs). They are subject to the following limits:

- **External PDF reading memory**: because Chromium’s public Web APIs do not expose the current page of the built-in viewer, saving a page is manual (bookmark action) while restoring it on reopen (`#page=N`) is automatic. For internal vault PDFs, Feuillets uses Obsidian’s native PDF viewer exclusively.
- **Initial path entry**: for an unknown root, Web APIs do not expose the absolute path of a newly selected or dropped folder or file; one-time manual path entry may be required. Once the root is stored, its subfolders and documents resolve automatically.
- **Permission renewal**: read access granted to an external folder may need to be reauthorized after restarting Obsidian.
- **Absolute links**: local paths and `file:///` links written in Source sheets are absolute and device-specific; moving a file may require updating the link.
- **Mobile**: out-of-vault browsing and viewing commands are hidden on mobile, while Markdown Source sheets and Active Reading on internal vault PDFs remain fully available.

See [Research and linked folders](RESEARCH-AND-LINKED-FOLDERS.md#active-reading-and-external-documentary-resources).

Text reordering in Continuous stays within one sheet. Boundaries protect the source files. Use the native Markdown editor for the **Layout** commands, image paste handling, and key-driven typography options that are specific to that editor. See [Continuous mode](CONTINUOUS-MODE.md) before a global replacement or restoration.

## Composition outputs

| Format | Cover, drop caps, and images | Notes, equations, and page structure |
|---|---|---|
| PDF | Full-page cover and drop caps. Pagination can keep a figure with its caption and shrink a large image to fit. Check cropping and complex images in Preview and the PDF. | Pages, footnotes, mirror margins, and template-controlled headers and footers. A very long note can exceed usable page height. The composed contents list does not receive Preview page numbers. Uses desktop system printing. |
| DOCX | Full-page cover and drop caps are supported. Titles can use template fonts. Figures and captions are converted where the structure and image format allow. Check complex Pandoc image attributes or galleries and image formats that need a fallback. | Native footnotes and editable Word equations when convertible. Unsupported equations retain LaTeX where available. Word calculates pagination. Update its table-of-contents fields. Mirror margins and odd/even headers or footers do not have paginated Preview parity. |
| EPUB | Reflowable text and supported images or captions. Full-page cover and drop caps are omitted. | Notes in the exported flow, with supported links. Navigation points to the main flow. Page breaks and running furniture depend on the reader. |
| ODT | Styles, tables, and compatible local images. Full-page cover and drop caps are omitted. | OpenDocument notes. Check layout and navigation in the target reader. Mirror margins, exact Preview pagination, and native Word equations are not guaranteed in ODT. |
| Markdown | Compiled text with the scope’s selected content and links or retained syntax according to the export mode. | Pagination, cover, and headers depend on whichever renderer opens the file. |
| Pandoc package | Archive containing Markdown, settings, and resolved bibliographic and media assets. | Your Pandoc installation produces the final document. Check resources and any citation report. |

Physical borderless printing depends on the paper, device, and driver. **Two A5 pages on A4** and [Presentation handouts](PRESENTATION-EN.md) are separate options. Presentation offers two, four, or six slides per page. Check paper size and scaling in the system dialog.

Feuillets protects supported technical syntax during compilation and typography operations. Built-in Pandoc cross-reference compatibility covers `fig:` and `sec:`. Native references also cover eligible tables and appendices. Image, citation, or equation conversion depends on the syntax and output format. A Pandoc citation locator containing a nested Markdown link may stay raw in composition. [Composition and export](COMPOSITION-AND-EXPORT.md) · [Cross-references](CROSS-REFERENCES-EN.md) · [Citations](BIBTEX-CITATIONS-AND-PANDOC.md)

### Markdown and Pandoc images

For a DOCX figure, prefer a local JPEG, PNG, GIF, or BMP. A Markdown image such as `![Map](map.png){#fig:map width=50%}` can retain its attribute block during compilation. Figure identifiers support [cross-references](CROSS-REFERENCES-EN.md#pandoc-cross-references). Preserving the syntax does not guarantee that Word applies every attribute. Open the DOCX to check size, caption, and figure order, especially for multiple images on one line or a caption containing a link. Full-page covers follow a separate conversion pipeline.

### Local layout directives (`layout.json`)

Accessible by right-click (**Layout**) from both the Markdown editor and Preview without altering the Markdown source:

- **Image width, alignment, and placement (`image-layout`)**: reproduced in Preview/PDF and DOCX (borderless 2-column native table for *Image left* / *Image right*). Images nested inside semantic blocks support width and alignment across all formats (including `{width=N%}` in the Pandoc package). In ODT and EPUB, width and alignment are applied and side-by-side placement cleanly falls back to a vertical block.
- **Side-by-side semantic block pairing (`pair-with-next`)**: reproduced as 2 equal top-aligned columns in Preview/PDF (automatic vertical fallback without content loss on page overflow) and DOCX (borderless 2-column native table, without `cantSplit` when a pair exceeds one page). In ODT, EPUB, Markdown, and Pandoc, both blocks cleanly fall back in Markdown order with no marker leakage.
- **Collective answer spaces (`[!questions]`)**: *Automatic*, *None*, *Uniform line count*, and *Uniform height* modes reproduced in Preview, PDF, DOCX, ODT, and EPUB (without erasing individual settings).
- **Semantic block framing (`block-frame` and `semanticRoleFrames`)**: *No frame*, *Simple frame*, and *Filled frame* modes (respecting semantic colors and monochrome print mode) reproduced in Preview/PDF, DOCX (native frame without `cantSplit`, merged into the cell when paired side by side), ODT, and EPUB. Tall blocks exceeding a full page remain splittable without silent truncation.
- **Keep with next block (`keep-with-next`)**: honored in Preview/PDF (with safe fallback to normal flow when the group exceeds a page), DOCX (`<w:keepNext/>`), ODT (`fo:keep-with-next="always"`), and EPUB (`break-after: avoid`).
- **PDF height overflow**: when an indivisible block exceeds the usable page height, a native notification reports the affected pages during PDF export.

## Companions

| Feuillets alone | With the companion enabled |
|---|---|
| Source sheets, BibTeX, lightweight author-date rendering, Pandoc package. | **Feuillets CSL 0.1.5** renders CSL styles and bibliographies locally. Bundled locales are `en-US` and `fr-FR`. Citations can remain raw if required resources or the locale are unavailable. |
| Text statistics, literary analysis, collaborative review, and DOCX Review. | **Feuillets Grammalecte 1.1.3** provides French language checking and linguistic analysis on desktop. |
| Standalone documents, packet composer, files to send, desktop PDF and DOCX. | **Courrier 0.2.2** provides letters, contacts, and integrated submission tracking, with or without a letter. You send the files yourself. Courrier PDF printing is unavailable on mobile. |

The [companion and integrations guide](COMPANIONS-AND-INTEGRATIONS.md) covers installation, optional Advanced Canvas and Excalidraw use, and bibliographic inputs from external tools.

## Transfer and preservation

| Format | What it carries and when to use it |
|---|---|
| [`.feuil`](PORTABLE-FEUIL-PROJECT.md) | Transfer and re-import a project. Includes its tree and supported metadata and assets, including Notebooks, works, explicitly linked Research folders, and accessible cover images. Global settings, automatic rewrite history, backups, and separately stored Courrier settings or contacts need separate handling as applicable. |
| [`.feuillets`](COLLABORATIVE-REVIEW.md) | Exchange text for asynchronous review and its return. A readable ZIP archive. SHA-256 fingerprints check the integrity of the baseline texts. The format does not encrypt the text or authenticate the sender. |
| [Backup ZIP](REWRITING-BACKUPS-AND-VERSIONS.md#backups) | Keep a project copy for recovery with the metadata recorded by the backup feature. Check which source files and settings you need for restoration. |
| [Pandoc package](BIBTEX-CITATIONS-AND-PANDOC.md) | Hand over a compiled manuscript and assets to an external conversion workflow. |

## Interpreting signals and internal features

- **Context** matches sheets and passages by names, aliases, tags, and text. Dated states are compared by year. The [Context guide](HOW-TO-CONTEXT.md) covers active birth, death, explicit anachronism, and `validFrom` alerts. The date engine’s `validTo` handling is not wired to this panel.
- Internal regex and automatic case-preservation options are not controls in the search bar. The composition index is a reserved slot. Relation blocks support older Notebook files. Enter the [`genealogy`](TIMELINE-AND-CONTINUITY.md#genealogy-markdown-block) processor syntax in a Markdown note. A dedicated command and export parity have not been established.
- Documentation distinguishes behavior inferred from code, cases present in the test suite, and validation actually performed. Evidence from one environment covers its stated formats and platforms.

[Privacy](../PRIVACY.md) · [Security](../SECURITY.md)
