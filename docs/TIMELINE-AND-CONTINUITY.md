# Timeline and continuity in a project

[Français](CHRONOLOGIE-ET-COHERENCE.md) · [Documentation](README.md) · Feuillets 4.1.1

**Outline**, **Story arcs**, and **Timeline** read the same sheets as the **Binder**. The properties you enter feed different views. Interpret their results alongside the manuscript and Research files.

## Relate events to the manuscript

1. In a Fiction project, date two scenes whose narrative order differs from event order. In **Board → Timeline**, switch from narrative to chronological order. Research milestones can appear alongside sheets. Open a milestone to consult its source.
2. Compare an exact date, a partial date such as `1895`, and an approximate date such as `circa 1895`. Check how they are displayed and ordered in your project. Precision depends on the value entered. In a professional folder, enter dates and times for meetings on the same day. Continuous can sort the display while keeping Binder order. [Meeting management](MEETING-MANAGEMENT.md)
3. Remapped date properties still work. A recognized `Chronologie.md` or `Chronology.md` file in Research can supply milestones when it follows the importer’s expected structure. If you run the extraction and split command, check the proposed blocks before proceeding. [Project and YAML properties](PROJECT-AND-YAML-PROPERTIES.md)

![Timeline shows scenes and research milestones in date order.](media/4.1.1/en/timeline-poster.png)

## Follow names, dated states, and threads

- In a Research sheet, enter the name and aliases. In a dated scene, position the cursor near an alias to check **Context**. A state written as `**1890** : First crossing` can surface according to the scene year. Active alerts cover character birth and death and an explicit anachronism or a mention before an availability date. [Use Context](HOW-TO-CONTEXT.md)
- Open **Appearances** from a supported sheet. Inspect the distribution by chapter and open an occurrence to verify it. Results depend on recognizable forms such as names, links, and tags. A missing result leaves the passage open to interpretation.
- In **Story arcs**, open **Lanes** grouped by **Thread**. In a test project, add a fresh thread to the first of three scenes. Feuillets can copy it as pending to the last eligible manuscript sheet. When you enter the same thread on the middle scene, the marker on the last sheet is removed. The mechanism tracks properties. You decide whether the text resolves the thread.

## Genealogy Markdown block

Type an advanced `genealogy` block in a note. The Feuillets Markdown processor detects cycles and draws an SVG graph in Obsidian’s rendered view. Try a simple case in Reading view.

````markdown
```genealogy
Iris [1870–1940] + Noah [1868–1932] -> Ada
```
````

Use `+` or `~` for a union and `->` or `=>` for biological or adoptive relationships. Enter the block in Markdown. Export parity has not been established. [Compatibility and limits](COMPATIBILITY-AND-LIMITS.md)
