# Manage meetings with Feuillets

> [Français](GESTION-DES-REUNIONS.md) · **English** · [Documentation index](README.md)

A **Free** project can hold a team’s agendas, background documents and minutes. Each meeting lives in one Markdown sheet. Binder, Outline, Timeline and Continuous use those same files, with no meeting module or separate database.

## Create the project

Create a **Free** project called **Community Centre**. In the Binder, create one folder per working group and one sheet per meeting. The manuscript folder is called `Manuscript` even when it contains work documents.

```text
Community Centre/
├── Manuscript/
│   ├── Facilities committee/
│   │   ├── 2026-12-01 — Heating.md
│   │   └── 2026-12-08 — Quotes.md
│   └── Front desk group/
│       └── 2026-12-03 — Opening hours.md
└── _Feuillets/
    └── Research/
        └── Facilities committee/
            ├── Temperature readings.md
            └── Heating quote.pdf
```

In the Binder, open **Manage projects…** and set up statuses such as `To prepare`, `Minutes to review` and `Approved`, and labels such as `Decision` or `Information`. Choose tags that span groups, such as `meeting`, `budget` or `heating`. Add the values used below to your project so they are available in the filters.

## Prepare and complete the meeting sheet

Put this template in **Facilities committee**. To try the relative date filters, create three sheets dated today, before today and after today in your local calendar. The example uses a civil date with an optional time. For a meeting without a time, use `"2026-12-01"`.

```markdown
---
title: "Facilities committee — Heating"
date: "2026-12-01T09:30"
status: "To prepare"
label: "Decision"
tags:
  - meeting
  - heating
---

## Agenda

1. Review the temperature readings.
2. Compare the quotes.
3. Agree on the next step.

## Background documents

- [[Temperature readings]]
- [[Heating quote.pdf]]

## Notes and questions

- Does the quote cover the north room?
- What is the proposed lead time?

## Minutes

- Attendees:
- Points discussed:

## Decisions and follow-up

- Decision:
- Action, person responsible and due date:
```

`title`, `date`, `status`, `label` and `tags` are recognized properties. Decisions, owners and follow-up dates in this example are written in the body. After the meeting, complete the minutes and update the status. [Project and YAML properties](PROJECT-AND-YAML-PROPERTIES.md)

Keep background documents in **Research**. Use the Binder folder’s context menu to link its Research folder and find the committee’s documents without moving them. You can also [isolate the folder](WORKSPACES.md) to work with its sheets. [Research and linked folders](RESEARCH-AND-LINKED-FOLDERS.md)

From the sheet’s context menu, choose **Create notebook** to lay out questions, file cards and connections. Choose **Open notebook** to return to the same Canvas. Record final decisions in the Markdown sheet. [Sheet Notebooks](HOW-TO-NOTEBOOK.md#a-sheets-notebook)

## Find meetings and read minutes in order

- **Today** or **This week** under **Filters → Date** shows meetings in the corresponding local calendar period.
- **Past** and **Upcoming** stop on either side of today. A meeting today remains under **Today**, even if its scheduled time has passed.
- **Custom period…** takes one or two inclusive bounds. Try `2026-12-01` through `2026-12-08` for the worked example.
- Combine **Date** with the criteria available in the view and choose **Save current filters…**. For example, save “Minutes to review this week” with the status and **This week**. The relative criterion updates each week.
- In **Outline**, drag the headers to arrange **Date**, **Sheet**, status and label. Click **Date** to sort. Its context menu offers **Long**, **Short** and **ISO**. Times order meetings on the same day.
- Open **Timeline** to see dated sheets in context. To read the list from Outline, choose **Open filtered selection in Continuous**. In Continuous, choose **Chronological ascending** or **Chronological descending** under **Display order**.

Sorting and filters control what you see. Exports follow Binder order for items in the chosen scope. [Binder and navigation](BINDER-AND-NAVIGATION.md) · [Continuous mode](CONTINUOUS-MODE.md)

## Prepare a synthesis of several meetings

Use three sheets in a **Free** project, each with a date and time if needed. Link shared documentation to the project or a folder’s resources to its [workspace](WORKSPACES.md). Filter the two relevant meetings in Outline, then open the selection chronologically in Continuous. Write the synthesis in a separate sheet. If the notes already have `synthese` or `recommandation` blocks, a [Collection](CONTENT-VARIANTS-EXTRACTIONS-COLLECTIONS.md) can assemble them to support your drafting. Compose the report from the intended scope and open the output to check the title, sources, and appendices.

![The quay reopening report shown with Preview and linked documents.](media/4.1.1/en/report-and-sources.png)

## Export individual minutes

Choose **Compile this sheet…** from the sheet’s context menu. Check the sheet scope and choose **DOCX** or **PDF**. On desktop, save the PDF from the native print dialog. [Composition and export](COMPOSITION-AND-EXPORT.md)

Courrier is an optional companion for related correspondence. Feuillets currently has no external calendar sync, invitations or calendar reminders.
