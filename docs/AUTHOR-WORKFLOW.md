# An author's workflow, from first word to export

> [Français](PARCOURS-AUTEUR.md) · **English** · [Documentation index](README.md)

This guide follows a project in its natural order. Every step remains optional: Feuillets provides an environment around the same Markdown files, not a required method.

## Think

Try the first two chapters of [Candide](DISCOVER.md), or start with three short Markdown scenes in a Fiction project. For a trilogy, give each volume its own folder. Open a [Notebook](HOW-TO-NOTEBOOK.md) and add a question about a scene, the corresponding sheet, and a Research card. Use an idea tree or Mindmap to explore branches. Send one idea to the manuscript when it is ready to draft.

Before writing, an author can keep ideas at project or folder level with the **Notebook**. The Canvas remains free-form; it can host a **Binder Plan**, files, links or **mindmaps**. An idea can later become a sheet or Research note when useful.

A project Notebook suits the overview; a Notebook attached to a folder focuses on one part of the manuscript. A linked Research folder can share the same logical Notebook. See [Notebook — from ideas to manuscript](HOW-TO-NOTEBOOK.md).

Capture ideas, style or stack free notes and connect dependencies. The **Notebooks** tab brings together contexts, the inspector and creation defaults. Dynamic stacking retains a relationship; a one-time stack only arranges notes. The project Binder Plan prepares the complete manuscript in the project Notebook; converting ideas into manuscript or Research remains an explicit decision.

## Organize

Select the first volume in the Binder. Use **Cards** to compare synopses and **Outline** to check dates and statuses for the same sheets. If the volume needs its own composition, make it an independent work. Use a workspace for local writing or Research settings and check which values the volume inherits. [Workspaces](WORKSPACES.md) · [From a short text to a series](FROM-SHORT-TEXT-TO-SERIES.md)

The **Binder** gives the manuscript a working structure: create, rename, move, search, filter and select sheets. A folder can be isolated for local work, then the author can return to its parent or the whole project; files are neither moved nor copied.

The **Board** reads the same structure through several modes: **Cards**, **Outline**, **Story arcs** and **Timeline**. Story arcs can follow narrative threads, characters or POV, arcs, statuses and labels according to supported properties. One thread can connect several sheets to follow an object, promise, conflict or motif without creating a separate documentation system. Its first and last occurrence can naturally serve as an opening or setup and its resolution or payoff, while intermediate occurrences show development; Feuillets does not automatically assign those roles.

In **Manage projects…**, goals, statuses, labels, favorite tags and YAML property mapping can be adapted to the existing vault. Split view adds navigation on the left without replacing the working Binder.

## Document

Give a character a Research sheet with a name, alias, and two dated states. Date the scene in which that character appears. Use **Timeline** to compare event order and narrative order, **Appearances** to inspect occurrences by chapter, and **Story arcs → Lanes** to see a thread. Enter that thread in another eligible sheet to observe the pending marker change. [Timeline and continuity](TIMELINE-AND-CONTINUITY.md)

**Research** accepts free-form Markdown notes: a character, place, event, object, institution, concept, source or any other useful documentation. Structured properties remain optional. An existing folder can be linked from the Binder without being moved.

**Context** examines the passage around the cursor and brings relevant Research notes closer using local, lexical and deterministic clues: titles, aliases, tags, documentary content and recognized chronological information. It is not limited to characters. A Character note can contain dated events; in a dated passage that mentions the character, its chronology can help check a presence, death or event that has already happened.

Workspaces keep this documentation at the relevant scale of a project part without creating a sub-project. See [One project, multiple workspaces](WORKSPACES.md).

**Citations** connect Research sources to the manuscript. The BibTeX/Pandoc path offers **Raw citekeys**, lightweight **Author-date** or **Native CSL** through the optional [Feuillets CSL](https://github.com/Sargon01/Feuillets-CSL) companion. Native CSL supports style-based citations and bibliographies in composed/native outputs while manuscript and compiled Markdown retain Pandoc syntax. The historical Source-sheet path remains separate. During compilation, Feuillets can limit the simple bibliography to sources actually cited within the compiled scope. See [BibTeX citations and Pandoc package](BIBTEX-CITATIONS-AND-PANDOC.md).

## Write

Open two scenes in Continuous, edit a passage, and reopen its individual sheet to check the edit. Enable **Reorder text** to move a paragraph or selected fragment within a sheet. Move the cursor near the character’s alias to check the Research sheet and dated state shown by [Context](HOW-TO-CONTEXT.md).

Write in the native Markdown editor: the files remain real Markdown files. Text width, typography, line spacing, indents, Focus Mode, find/replace, footnotes and citations adapt the working surface without taking away the flexibility of the format.

**Reorder text** lets you drag and drop a paragraph, or a selection contained within one paragraph. The insertion point is visible, **Escape** leaves this local mode and each move remains one Undo step that preserves exact Markdown.

When splitting the manuscript into files becomes awkward for writing, open a file, folder or selection in **Continuous**. Sheets remain separate, boundaries are protected and edits are written back to the corresponding files: no permanent composite file is created on disk. See [Continuous mode](CONTINUOUS-MODE.md).

For an internal reference such as “see image 2”, use [Cross-reference…](CROSS-REFERENCES-EN.md) at the cursor or on selected text. This does not replace CSL source citations. To rename a term across sheets, follow the preview and undo workflow in [Writing and correction](WRITING-AND-CORRECTION.md).

## Reread

Open Statistics on the chapter and check a nearby repetition, the chapter’s length in the manuscript, or rhythm you entered for scenes. Note an intended revision in the Journal. These data help locate work for the author to judge.

**Preview** reads a scope — sheet, folder, selection or project — as a composed, paginated document. It lets you check headings, images, tables, typography, templates and footnotes placed in the composition. The editor is for working on text, Continuous for working across several sheets as one text, and Preview for reading the result; none replaces the source files.

The **Notebook**, **Sheet** panel and **Research** panel remain available around the text when the author needs to return to notes, properties, annotations or sources.

## Revise

Before a substantial rewrite, take a snapshot or enable [automatic rewrite history](REWRITE-HISTORY.md#automatic-rewrite-history) for the next editing session. Once the intervention closes, open it from the Journal and compare it with the current text. Pick a passage to keep, then exchange a [.feuillets review](COLLABORATIVE-REVIEW.md) or inspect a [Word return](HOW-TO-DOCX-REVISION.md).

Revision can follow several levels:

1. annotate a passage or keep a working note;
2. take a **snapshot** before a major rewrite;
3. use **Compare a version** to distinguish additions, deletions, replacements and moves;
4. receive feedback through **Collaborative Review**;
5. handle a Word document with **DOCX Review**, comments and tracked changes;
6. decide, then restore one passage or apply changes.

Working annotations remain outside Markdown. These tools have distinct formats and purposes, even though they take part in the same revision work. See [Rewriting, backups and versions](REWRITING-BACKUPS-AND-VERSIONS.md).

**Compare a version** has **Changes** and **Versions** modes: additions, deletions, replacements and moves are distinguished, linked scrolling is optional and one passage can be restored without restoring the whole file.

**Proofreading** also includes **Text analysis**. **Collaborative Review** compares the sent text, the reviewer’s return and the current manuscript before a decision; **DOCX Review** handles Word comments and tracked changes while Markdown remains the source.

## Format

In **Edition**, **Composition** chooses content, First page, front matter, generated elements, bibliography, appendices and structure. **Layout** controls Page, Body text, Headings and Blockquote. Optional semantic roles can produce variants, extractions and collections without duplicating the manuscript.

Edition works beside the real Preview and shares its templates with exports. **16:9 Presentation** can also reuse the same Markdown when that format is relevant.

## Publish

Compose the selected volume, check the title page and the footnotes in [Preview](COMPOSITION-AND-EXPORT.md), then export and inspect the file in its destination reader. Follow the [submission workflow](EDITORIAL-SUBMISSIONS.md) to prepare an excerpt, pitch, and statement of intent. Your deliverable is the composed volume or excerpt, with the original project still in Markdown.

Export produces the supported formats — compiled Markdown, DOCX, EPUB, ODT and desktop PDF — from the selected scope. Preview helps check the document but is not required for export.

A project can start from an existing folder, a new Fiction, Non-fiction or Free project, or a Scrivener import. It remains a set of ordinary Markdown files and folders; ZIP backups, snapshots, comparison and versions complement one another without replacing a complete vault backup.

A project can also be exported or imported as a portable `.feuil` archive without converting the manuscript away from Markdown.
