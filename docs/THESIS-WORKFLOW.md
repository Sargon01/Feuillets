# From research material to a thesis chapter

[Français](PARCOURS-THESE.md) · [Documentation](README.md) · Feuillets 4.1.1

Prepare a chapter with a traceable citation, a captioned figure, a cross-reference, and an equation. The same workflow works for a dissertation or journal article.

## Organize your sources

Create a **Non-fiction** project or [adopt an existing Markdown folder](BINDER-AND-NAVIGATION.md). Prepare two sheets called “Methods” and “Results,” a short sample PDF, a local image, and a small `.bib` file if you use citation keys. For native CSL rendering, enable [Feuillets CSL 0.1.5](COMPANIONS-AND-INTEGRATIONS.md) and choose a compatible `.csl` style.

1. Put the PDF in **Research** or link its existing folder to the chapter. Open **References** and look up the attachment. For an eligible PDF, DOCX, or EPUB without a Source sheet, the picker can offer to create one. Complete its metadata and enter the page before inserting the citation. Verify the link to the original attachment. [Research and linked folders](RESEARCH-AND-LINKED-FOLDERS.md)
2. For BibTeX, choose the `.bib`, rendering mode, and, for native CSL, the `.csl` in the reference settings. For a thesis by publication, define [workspaces](WORKSPACES.md) per article if bibliographies differ. Check the effective resources in each workspace, including settings inherited from the project.
3. Type `[@` to pick a bibliography key and add a locator, as in `[@dupont2024, p. 12]`. Try `[@dupont2024; @lee2023]` if both keys exist. **Raw citekeys**, **Author-date**, and **Native CSL** control rendering. The source keeps its Pandoc notation. If a group stays raw, check the keys, locale, and style. [BibTeX citations and Pandoc package](BIBTEX-CITATIONS-AND-PANDOC.md)

## Write the notes, figures, and equations

1. Select both sheets in the **Binder** and open them in **Continuous**. Add a Markdown footnote such as `[^methods]` and check its definition and calls. For existing Pandoc inline notes `^[…]`, check Preview and the intended output. The quick Research index covers fewer note forms.
2. In the Markdown editor, give the image a caption. Use **Cross-reference…** to link “see the figure” to it. An existing Pandoc manuscript can use a figure anchor `{#fig:map}` and call `@fig:map`, or a section call `@sec:methods` with its corresponding anchor. [Internal cross-references](CROSS-REFERENCES-EN.md)
3. Preview both sheets, then an excerpt. Check the figure numbering, target availability, and table of illustrations if enabled. An internal cross-reference and a bibliographic citation resolve different targets. Check complex image syntax in the intended format.
4. Add a simple formula such as `$x=\\frac{a}{b}$`. Export to DOCX and open it in Word to check that a supported formula is editable as an equation. Check formulas in footnotes if your manuscript uses them. When conversion fails, Feuillets keeps the LaTeX if the source is available and reports the fallback. [Composition and export](COMPOSITION-AND-EXPORT.md#equations-in-word)

## Revise and deliver

1. Export the chapter from Feuillets as DOCX for a Word round trip. Ask the reviewer to turn on Track Changes. In **Proofreading → DOCX Review**, analyze the return, read the reasons behind the confidence labels, then decide change by change or by the proposed groups. Check the accepted changes in your Markdown. You can regenerate a revised DOCX. [Review a Word manuscript](HOW-TO-DOCX-REVISION.md)
2. In **Edition**, select the final scope, template, and composition elements. Review notes, figures, captions, references, and bibliography in Preview, then check in the destination reader. [Compatibility and limits](COMPATIBILITY-AND-LIMITS.md)
3. Deliver DOCX or, on desktop, PDF through the system print dialog. For an external workflow, export a **Pandoc package** containing the Markdown and resolved assets. Run Pandoc separately in your own environment.

**Result.** You have a composed chapter and the original Markdown files after export. Changes you explicitly accept during review become part of the manuscript.

## Previous validation

Two earlier validation exercises on builds leading up to 4.1.0 used separate thesis corpora. The scientific exercise checked the rendering of native equations and their preservation after saving a sample document in Word for Mac. The humanities exercise inspected composition outputs and OOXML for citations, notes, links, and illustrations. The corpora and test documents remain private. These observations apply to the scenarios and environments examined.
