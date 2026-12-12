# Project and YAML properties

> [Français](PROJET-ET-PROPRIETES-YAML.md) · **English** · [Documentation index](README.md)

**Manage projects…** configures the active project and can adapt its logical fields to YAML properties already used in an existing vault.

## Project-scoped settings

**Manage projects…** includes goals, statuses, labels, favorite tags, project information and YAML property mapping.

These settings belong to project management, not to a public **Project** tab in the Feuillets panel. Fiction, Non-fiction and Free are creation presets: they provide initial values but do not block runtime capabilities.

If a project does not define an override, Feuillets falls back to the historical global setting. Simply reading a project does not copy global defaults into project metadata.

## YAML mapping

Mappable logical fields are:

- synopsis;
- long summary;
- status;
- POV;
- label;
- goal;
- narrative thread;
- characters;
- date.

For example, a vault that already uses `State` can map **Status → State**.

## What is not mappable

Mapping only applies to the editorial metadata listed above. Structural/technical fields such as Binder order, compilation inclusion, file type, title, `short_title` and tags keep their own contracts.

This prevents a property mapping from silently changing project structure or repurposing a field with another meaning.

## Read priority

An explicit project mapping wins. Without one, Feuillets still recognizes the canonical property and safe historical aliases. It does not use fuzzy guessing that could silently pick the wrong property. A case variant is only used when it is unique; ambiguous configurations must be resolved explicitly rather than guessed.

## Non-destructive writes

Feuillets writes to the mapped or canonical property through Obsidian's frontmatter APIs. Changing the mapping **does not rename or migrate existing properties automatically**. Removing a mapping simply returns to canonical/historical resolution; it does not trigger a reverse migration.

## Scope

Mappings belong to the active project and are not meant to leak onto unrelated files from another project in the same vault.

## Date display format

For existing meeting notes that already use `meeting_date`, map that key to the logical **Date** property under **YAML properties**. Check Outline’s Date column before sorting. Display preferences inherit as described in [Workspaces](WORKSPACES.md).

In the **Board**, **Outline** (view options or right-click on the **Date** column header), and **Timeline**, you can choose how dates are displayed:

- **Long** (default): `28 August 2026` / `August 28, 2026` (following the active locale);
- **Short**: `28/08/26` (French and UK English) or `08/28/26` (US English), with optional times;
- **ISO**: `2026-08-28` (with optional times and a `~` marker for approximate dates).

Partial dates (`2026`, `08/2026`), historical dates (years outside `1950–2049` or with explicit `BC`/`AD` eras, never shortened to two digits), and approximate dates preserve their precision. This setting is purely visual: it never alters YAML properties, chronological sorting, or date filters, is stored per project and per workspace, and is preserved in `.zip` backups and `.feuil` packages.
