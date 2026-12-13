# Companions and integrations

[Français](COMPAGNONS-ET-INTEGRATIONS.md) · [Documentation](README.md) · Feuillets 4.1.1

You can write, structure, review, and compose a project with Feuillets alone. Enable a companion in the vault when its part of the workflow is needed.

## Choose and install a companion

Open **Settings → Community plugins → Browse**, search for the exact name, install, and enable the plugin. For manual installation, follow the companion README and use its release files. CSL and Grammalecte require Feuillets to be active. Courrier can also run on its own for correspondence and contacts.

| Companion | When to use it | Workflow available without it |
|---|---|---|
| **Feuillets CSL 0.1.5** | Apply a CSL style to citations and the bibliography. Select the resources and **Native CSL** mode in Feuillets. Bundled locales are `fr-FR` and `en-US`. [Directory](https://community.obsidian.md/plugins/feuillets-csl) · [Repository](https://github.com/Sargon01/Feuillets-CSL) | Source sheets, lightweight author-date rendering, and the Pandoc package remain available. Native CSL can leave calls raw when the provider or resources are unavailable. |
| **Feuillets Grammalecte 1.1.2** | Check French spelling and grammar and use local linguistic analysis on desktop. [Directory](https://community.obsidian.md/plugins/feuillets-grammalecte) · [Repository](https://github.com/Sargon01/Feuillets-Grammalecte) | Text metrics, repetition views, and the other review tools remain available in Feuillets. |
| **Courrier 0.2.2** | Manage letters, correspondence profiles, and contacts or track an editorial submission. The Courrier interface is in French. [Directory](https://community.obsidian.md/plugins/courrier) · [Repository](https://github.com/Sargon01/Courrier) | The Editorial folder prepares and assembles the files. Integrated preparation and tracking require Courrier, including submissions without a letter. |

[Compatibility and limits](COMPATIBILITY-AND-LIMITS.md) · [BibTeX citations](BIBTEX-CITATIONS-AND-PANDOC.md) · [Writing and correction](WRITING-AND-CORRECTION.md) · [Submissions](EDITORIAL-SUBMISSIONS.md)

## Work with other tools

- **Canvas** is the native format for the [Notebook](HOW-TO-NOTEBOOK.md). **Advanced Canvas** can contribute context menus. Feuillets Notebooks and Mindmaps run on Canvas without it.
- **Excalidraw** can create a drawing from Research when installed. Research can also hold notes, Canvas files, Bases, and attachments. [Research and linked folders](RESEARCH-AND-LINKED-FOLDERS.md)
- **Zotero** can supply a BibTeX export. Feuillets can read certain properties on sheets created with ZotFlow. Direct Zotero synchronization belongs outside this workflow. **Pandoc** can take the exported package as input and run the conversion in your environment.
- **Word** lets you read and review DOCX, update fields, and edit converted equations. **PowerPoint** and specialist language tools such as **Antidote** can complement a workflow that needs their presentation or analysis features.
- **Scrivener 3** is an import source on desktop. An **Ulysses** style or a **Word** template can supply supported layout properties. [Import Scrivener](IMPORT-SCRIVENER-EN.md) · [Template imports](COMPOSITION-AND-EXPORT.md)

## Technical contracts

The [architecture guide](ARCHITECTURE.md#compagnons-et-contrats) identifies the citation API, the linguistic provider, and the Courrier bridge. The [CSL contract](https://github.com/Sargon01/Feuillets-CSL/blob/main/docs/engine-contract.md) describes requests, responses, and fallbacks.
