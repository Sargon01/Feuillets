# How-to — Use Feuillets Context

> [Français](How-to-Contexte-Feuillets.md) · **English** · [Documentation index](README.md)

The **Context** section in the **Sheet** tab automatically surfaces information that may be useful around the passage you are currently writing.

It can find:

- characters, places, events or concepts mentioned in the passage;
- Research notes linked to the sheet or its folder;
- chronological information matching the sheet date;
- date/state inconsistencies;
- related documents through lexical overlap;
- references pinned for the active sheet.

Everything remains local in the Obsidian vault. Context does not use an online AI service.

## 1. Prepare Research

Create notes in **Research**, or link an existing documentary folder from anywhere in the vault to the manuscript.

A note can be found from its title, aliases, tags or content. A linked folder may remain completely outside the project: Feuillets stores the relationship without moving it.

See [Research and linked folders](RESEARCH-AND-LINKED-FOLDERS.md).

Research notes are not limited to imposed categories such as Character, Place or Event. Any relevant documentary file can participate in Context through its title, aliases, tags, content or structured information that Feuillets knows how to recognize. Recognition remains local, lexical and deterministic: Feuillets does not automatically understand arbitrary text or every semantic relationship.

## 2. Associate documentation with the manuscript

Feuillets can use several levels:

- Research linked directly to the sheet;
- effective Research for its folder or workspace;
- general project Research when relevant to the documentary scope.

Folder inheritance follows ancestors and never crosses to a sibling folder. See [One project, multiple workspaces](WORKSPACES.md).

Closer results have priority. **Full-content matching** is deliberately scoped to associated Research folders instead of continuously searching the entire documentary project for every paragraph.

## 3. Write normally

No special command is required. Feuillets mainly examines the passage around the cursor and refreshes results as you move through the text.

The goal is not to analyze the entire sheet all the time, but to bring useful information back when it is relevant.

## Context sections

### Pinned

A pinned note stays visible for the active sheet when you move to another paragraph. It is not repeated in other sections.

### Passage references

A note can be recognized from its title, an alias, a tag or an explicit reference present in the text.

### Related documents

Feuillets can match the passage against notes inside associated Research folders. Matching remains lexical and predictable: several meaningful shared terms or a distinctive phrase are normally required; one generic word is not enough.

Feuillets does not automatically assume that different words are synonyms. Use aliases or wording that actually occurs in your notes when deterministic retrieval matters.

## Chronological context

Date the sheet and supply dated facts in Research. Context can show a nearby event, age, or the latest dated state at or before the scene year. To try it, put `**1890** : First crossing` and `**1895** : Returns home` in a character sheet, date the scene to 1893, and position the cursor near the character’s name or alias.

The active checks flag characters before birth or after death, an explicit `anachronisme` property, and mentions before the date supplied in `validFrom` or a recognized alias. The panel does not check `validTo`. These rules use your project facts and the manuscript stays as written.

Use [Appearances and Timeline](TIMELINE-AND-CONTINUITY.md) to find occurrences or verify context across the whole chapter.

![The Context panel shows Iris as an apprentice on the date of the scene.](media/4.1.1/en/dated-context.png)

## Open a note without losing the manuscript

Context entries can be previewed or opened depending on their type. In Research, a Markdown file from an **external linked folder** can also be opened in a new tab or **side by side**.

The external folder remains outside Feuillets administration: linking it does not automatically enable rename, delete or move actions.

## Why does a note not appear?

Check that:

- the cursor is in the relevant passage;
- the title, an alias, a tag or several meaningful terms match;
- the folder is linked when you expect full-content matching;
- the sheet and Research dates are recognized;
- the note is not already under **Pinned**.

## Tips

- Use precise note titles.
- Add genuinely useful aliases.
- Prefer a few descriptive tags to a giant keyword list.
- Put important information in the note body: related-document matching reads real content.
- Link an existing folder instead of moving all your documentation when your vault already has a useful structure.

## What Feuillets actually does

Context reads local Markdown and project properties. It combines explicit references, aliases, tags, linked folders, lexical overlap, dates and pinning. It does not rewrite the manuscript and does not invent semantic relationships absent from your data.

> **The passage calls its documentation; the writer decides what is actually useful.**
