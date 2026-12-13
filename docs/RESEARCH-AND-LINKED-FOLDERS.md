# Research and linked folders

> [Français](RECHERCHE-ET-DOSSIERS-ASSOCIES.md) · **English** · [Documentation index](README.md)

**Research** gathers documentation useful to the manuscript without requiring an encyclopedia-like structure. It can use Feuillets’ usual Research folders, recognized legacy locations, and existing folders elsewhere in the vault.

## Research root

When a Research root needs to be created, new projects use the name matching the active interface language: `_Feuillets/Research` in English or `_Feuillets/Recherche` in French. Existing project folders and historical forms remain recognized as they are; switching interface language never renames folders on disk.

## Linking an existing folder

From the Binder, a folder or sheet can be linked to **any existing vault folder**. The linked folder:

- stays in its original location;
- is not copied or renamed;
- may live outside the active project;
- appears in the Research panel under linked folders.

A folder linked to several Binder nodes does not need to be duplicated in the interface.

## External linked folders: reading and navigation

A linked folder outside the project’s managed Research space is treated as an external documentary source. Feuillets can display its tree and files, but does not take over its administration.

For a linked Markdown file, navigation actions include:

- **Open in new tab**;
- **Open side by side**.

Structural write actions remain unavailable from this entry point: Feuillets does not rename, duplicate, trash or drag these external files.

## Internal Research folders

Folders actually managed inside the project’s Research space keep their normal tools for creation, organization, rename, duplicate, trash and move where the operation is allowed.

This distinction prevents a simple link from turning an existing documentary folder into a Feuillets-managed folder.

## Attachments and file import

To cite an eligible local attachment, start in **References**. If an eligible PDF, DOCX, or EPUB has no Source sheet yet, the picker can offer to create one. Check the title, author, attachment, and page before inserting the citation. [Thesis workflow](THESIS-WORKFLOW.md) · [BibTeX citations and Source sheets](BIBTEX-CITATIONS-AND-PANDOC.md)

Research is not limited to Markdown notes. It supports a wide variety of documentary and visual attachments:

- **Documents**: PDF, Word (`.doc`, `.docx`), OpenDocument (`.odt`), rich text (`.rtf`);
- **Spreadsheets**: Excel (`.xls`, `.xlsx`), OpenDocument (`.ods`), tabular data (`.csv`, `.tsv`);
- **Presentations and e-books**: PowerPoint (`.ppt`, `.pptx`), OpenDocument (`.odp`), EPUB;
- **Visuals and drawings**: images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.svg`) and Excalidraw drawings.

The quick add menu (`+`) and row actions let you import external files directly into a Research folder or create subfolders. You can also manually reorder Research folders and items to structure your sources as you see fit.

## Project, Workspace, and Free projects

Without an isolated workspace, Research keeps its **Project** behavior and shows the project’s shared documentation.

When a folder is isolated, the **Workspace** scope can be consulted separately from the Project scope. It uses the active folder’s effective Research:

- a direct folder association;
- otherwise an association inherited from an ancestor;
- if no valid local or inherited Research folder exists, Project Research is the fallback for the Workspace view.

Research from a sibling folder is never supplied to the current workspace. Inheritance follows ancestors and does not cross branches. Project and Workspace remain separate layers: two categories with the same name are not physically merged.

In **Free projects**, Research harmonizes the root display: when a folder already appears under **Project Research**, it is not duplicated under **Linked Research**. The underlying associations remain intact and stay visible whenever you isolate a workspace. Two distinct folders that merely share the same name are never conflated.

The major sections—**Project Research**, **Workspace Research** (when it has a header), and **Linked Research**—can all be collapsed and expanded by clicking their entire header. Collapse state is persisted independently per project, workspace, and scope. Progressive indentation with vertical guides distinguishes major sections, top-level folders, subfolders, documents, and Markdown sheets consistently across internal and external folders.

See [One project, multiple workspaces](WORKSPACES.md).

## External documentary resources (outside the vault)

Feuillets is not a document management system: its philosophy is to **centralize workflows without centralizing data**. Your archive folders, PDF corpora, course materials, or working documents remain where they live on your computer—never copied into the vault and never taken over by the plugin—while becoming directly accessible in the context of your projects, workspaces, and sheets.

### Linking an external folder or document

On Obsidian desktop, you can link a folder or single document located outside the vault:

- from **Research → Folders**, via the folder menu, to link it to the active project, workspace, or sheet;
- from the **Binder’s Research menu**, to link a resource to a specific folder or sheet;
- by **drag and drop** from your system file manager (Finder, File Explorer…) directly into **Research → Folders**.

### Reusable documentary roots and drag and drop

An external folder can be registered as a **reusable documentary root**. Once stored on this device:

- you can browse it from the folder menu and link any of its subfolders or documents without re-entering paths;
- when dropping an item from your file manager, Feuillets automatically resolves its relative path whenever it belongs to an already known root;
- tree browsing is on demand and read-only: Feuillets never reads file contents while browsing, never downloads or transmits them, and never modifies originals.

Opening a document hands its local URL to Obsidian and the operating system (which may cause your system to download a cloud-only file on demand).

### Source sheets linked to external documents

To take notes on, summarize, or cite an external document, the document menu works with ordinary Markdown **Source sheets** in the project’s contextual Research folder:

- open Source sheets already associated with the document;
- create a new Source sheet from the project’s Sources template;
- append the document to the open or most recently used Source sheet in that project.

Each Source sheet remains a plain Markdown file containing the `external_documents` YAML property and a standard `file:///` link to the original.

### Reauthorization, detaching, and permanently forgetting roots

- **Renew access after restart**: permissions granted through the Web File System Access API may need renewal after restarting Obsidian. Use the resource menu to renew access in one click, fix a path, or relocate a moved root.
- **Detach**: removes only the link between the external resource and the current context (project, workspace, or sheet). Original files and Markdown notes remain untouched.
- **Permanently forget a root**: available from existing menus (including for a root that is no longer linked to any context), this removes the locally saved path and IndexedDB handle on this device. If the root still has active associations, Feuillets informs you and asks for confirmation before removing them. Original files and Markdown Source sheets are never deleted.

### Known limitations of external resources

- **Initial path entry for an unknown root**: for security reasons, Web APIs available inside Obsidian do not expose the absolute path of a newly selected or dropped external folder or file. For an unknown root, Feuillets may prompt once for its absolute path; once that root is remembered, its subfolders and documents resolve automatically.
- **Permission renewal**: read permission on an external folder may need to be renewed after restarting Obsidian.
- **Absolute links**: local paths and `file:///` links written into Source sheets are absolute and device-specific; if a file moves, the Markdown link may need updating.
- **Desktop only**: external resource browsing relies on desktop Web APIs. On mobile, Markdown Source sheets remain available while external browsing commands are hidden.

## Workspaces in split view

In Binder split view, **Research** represents the project’s shared layer and **Workspaces** groups Research roots explicitly linked to Binder folders.

**Workspaces** is a virtual navigation group. It does not create a physical folder, move or copy Research folders, or merge their contents with Project Research. A linked folder can therefore remain physically under the Research root while appearing in this group.

## Linked Research and Context

Links also feed **Context** in the Sheet panel. Documentation associated closely with a sheet or chapter can provide explicit references and content matches without forcing the material into `_Feuillets/Recherche`.

See [Context](HOW-TO-CONTEXT.md).

## Research and Vault in Binder split view

Binder split view also provides lightweight **Vault** navigation. The two mechanisms serve different purposes:

- **Linked Research** = documentation explicitly related to the manuscript and usable by contextual tools;
- **Vault** = free navigation for consulting any other vault document.

Browsing Vault never creates a Research link automatically.
