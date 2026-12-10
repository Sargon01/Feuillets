import assert from "node:assert/strict";
import { test } from "node:test";
import { applyManualTypography } from "../src/services/manual-typography-editor.js";
import { frenchTypography } from "../src/utils/core.js";
import { planManualTypography } from "../src/utils/manual-typography.js";
import { createSearchEditor } from "./search-editor-helper.js";

function transform(source, selections) {
  const edits = planManualTypography(source, selections);
  let result = "";
  let pos = 0;
  for (const { from, to, insert } of edits) {
    result += source.slice(pos, from) + insert;
    pos = to;
  }
  return result + source.slice(pos);
}

test("manual typography preserves source syntax with historical rules in prose", () => {
  const technical = [
    "$f'(x)$", "$$f'(x)\\text{quoi?}$$", "\\(f'(x)\\)", "\\[f'(x)\\]",
    "\\begin{align}\nf'(x) &= 0\n\\end{align}",
    "$$\nf'(x) = 0\n\nf'(y) = 0\n$$", "\\[\nf'(x) = 0\n\nf'(y) = 0\n\\]",
    "\\begin{align}\nf'(x) &= 0\n\nf'(y) &= 0\n\\end{align}",
    "@fig:mitosis", "@sec:intro", "[@{sec:mitosis.1}]", "[^note:1]", "{#sec:intro}",
    "[[L'aube|L'heure?]]", "![[L'aube.png|L'heure?]]",
    "\\label{sec:intro}", "\\custom[opt:val]{L'aube...?}", "https://exemple.fr",
    "https://exemple.fr/L'aube?a=oui&b=non", "<https://exemple.fr/L'aube>",
    "guide/L'aube.md", "../guide/L'aube.md", "C:\\guide\\L'aube.md", "L'aube.md",
    "<!-- L'aube: quoi? -->", "`` `L'aube?` ``", "\\!\\?\\'\\.",
    "mot\\ ! et mot\\\u00a0?",
  ];
  assert.equal(transform(technical.join("\n\n")), technical.join("\n\n"));
  const markdown = [
    "# L'aube? {#sec:intro .titre data-info=\"L'aube: quoi?\"}",
    "[L'aube](<guide/L'aube.md> 'Titre: quoi?'){#link:a title=\"L'aube\"}",
    "![\"L'aube?\"](../L'aube.png \"L'aube\") {#fig:mitosis width=30% alt=\"L'aube...\"}",
    "Une [légende de l'aube][L'aube] et [L'aube][] puis [L'aube].",
    "Un [rappel de l'aube][clé:inconnue] et [clé:inconnue][].",
    "<span data-title=\"L'aube?\">L'aube...</span>",
    "   ::: {.citation data-title=\"L'aube\"}",
    "L'aube!",
    "   :::",
    "",
    "[L'aube]: </L'aube.md> \"L'aube?\"",
    "",
    "[^note:1]: L'aube... puis `f'(x)`, et [l'autre](/L'aube.md).",
    "    L'autre?",
  ].join("\n");
  const expected = [
    "# L’aube ? {#sec:intro .titre data-info=\"L'aube: quoi?\"}",
    "[L’aube](<guide/L'aube.md> 'Titre: quoi?'){#link:a title=\"L'aube\"}",
    "![« L’aube ? »](../L'aube.png \"L'aube\") {#fig:mitosis width=30% alt=\"L'aube...\"}",
    "Une [légende de l’aube][L'aube] et [L'aube][] puis [L'aube].",
    "Un [rappel de l’aube][clé:inconnue] et [clé:inconnue][].",
    "<span data-title=\"L'aube?\">L’aube…</span>",
    "   ::: {.citation data-title=\"L'aube\"}",
    "L’aube !",
    "   :::",
    "",
    "[L'aube]: </L'aube.md> \"L'aube?\"",
    "",
    "[^note:1]: L’aube… puis `f'(x)`, et [l’autre](/L'aube.md).",
    "    L’autre ?",
  ].join("\n");
  assert.equal(transform(markdown), expected);
  assert.deepEqual(planManualTypography(expected), []);
  assert.equal(transform("«  \nL'aube..."), "«  \nL’aube…");
  assert.equal(transform("«  \r\nL'aube..."), "«  \r\nL’aube…");
  assert.equal(transform("$$\nf'(x)\n$$ {#eq:intro}\n\nL'aube..."), "$$\nf'(x)\n$$ {#eq:intro}\n\nL’aube…");
});

test("manual typography protects BOM/CRLF YAML and incomplete Markdown fences", () => {
  const yaml = "\uFEFF---\r\ntitre: \"L'aube...\"\r\n# quoi?\r\n---\r\n";
  for (const fence of ["~~~lang", "````lang", "> ```lang", "    function() {"]) {
    const code = fence.startsWith(">") ? "\r\n> const a = 'quoi?';" : "\r\n    const a = 'quoi?';";
    const before = yaml + "L'aube...\r\n\r\n" + fence + code;
    const after = yaml + "L’aube…\r\n\r\n" + fence + code;
    assert.equal(transform(before), after);
    assert.deepEqual(planManualTypography(before, [{ from: 6, to: yaml.length - 7 }]), []);
    assert.deepEqual(planManualTypography(before, [{ from: before.indexOf("'quoi"), to: before.length }]), []);
    assert.deepEqual(planManualTypography(after), []);
  }
  assert.equal(transform("---\r\ntitle: L'aube...\r\n...\r\nPuis l'aube..."), "---\r\ntitle: L'aube...\r\n...\r\nPuis l’aube…");
});

test("guillemets can span protected syntax without replacing any of it", () => {
  const before = "Il dit: \"`x' ?`\", puis \"$f'(x)$\" et \"[L'aube](a.md \"titre: l'aube\")\".";
  const after = "Il dit : « `x' ?` », puis « $f'(x)$ » et « [L’aube](a.md \"titre: l'aube\") ».";
  assert.equal(transform(before), after);
  assert.deepEqual(planManualTypography(after), []);
  for (const token of ["`x' ?`", "$f'(x)$", "(a.md \"titre: l'aube\")"]) {
    const i = before.indexOf(token);
    assert.ok(planManualTypography(before).every(({ from, to }) => to <= i || from >= i + token.length));
  }
  const open = before.indexOf('"');
  assert.deepEqual(planManualTypography(before, [{ from: open, to: open + 4 }]), []);
});

test("partial selections are clipped against syntax parsed from the whole document", () => {
  const before = "L'aube... `const x = 'a?';` et $f'(x)$ puis [[L'aube]] [L'autre](<L'autre.md>). Enfin...";
  for (const protectedText of ["const x = 'a?';", "f'(x)", "L'aube]]", "<L'autre.md>"]) {
    const from = before.indexOf(protectedText);
    assert.deepEqual(planManualTypography(before, [{ from, to: from + protectedText.length }]), []);
  }
  const from = before.indexOf("'a?';");
  const to = before.lastIndexOf("L'autre") + 4;
  const expected = before.replace("[L'autre]", "[L’autre]");
  assert.equal(transform(before, [{ from, to }]), expected);
  const reference = "[L'aube] montre [L'autre].\n\n[L'aube]: /aube\n";
  assert.equal(transform(reference, [{ from: 0, to: reference.indexOf("\n") }]), "[L'aube] montre [L’autre].\n\n[L'aube]: /aube\n");
});

test("manual typography matches historical literary dialogue and is stable on punctuation runs", () => {
  const prose = [
    "— L'aube... Vous dites: \"Je m'en vais\" ?",
    "— Vous partez déjà? Vraiment!\n— C'est l'heure; on nous attend.",
    "«  L'orage tenait bon  », songea-t-elle.\n\nIl inclina la tête (...).",
    "\"Elle regarda l'eau.\nLe jour se levait\", écrivit-il.",
  ];
  for (const text of prose) {
    assert.equal(transform(text), frenchTypography(text, false));
    assert.deepEqual(planManualTypography(transform(text)), []);
  }
  const punctuation = "Quoi?! Quoi ?! Mais...!";
  assert.equal(transform(punctuation), "Quoi ?! Quoi ?! Mais… !");
  assert.deepEqual(planManualTypography(transform(punctuation)), []);
});

test("the source parser preserves a pathologically dense inline block and edits neighboring prose", () => {
  const dense = "[L'aube](".repeat(2000);
  assert.equal(transform("L'aube...\n\n" + dense + "\n\nL'autre?"), "L’aube…\n\n" + dense + "\n\nL’autre ?");
});

function expectTypography(source, expected) {
  assert.equal(transform(source), expected);
  assert.deepEqual(planManualTypography(expected), []);
}

test("LaTeX reads delimiters outside opaque Markdown spans and leaves link labels readable", () => {
  const cases = [
    ["\\emph{mot} [l'autre](<mon dossier/L'aube> \"Titre: quoi?\")", "[l'autre]", "[l’autre]"],
    ["Voir \\LaTeX [l'édition](<dossier/L'édition> \"Note: l'édition?\")", "[l'édition]", "[l’édition]"],
    ["\\cite{key} [l'autre](<mon dossier/L'aube> \"Titre: quoi?\")", "[l'autre]", "[l’autre]"],
    ["\\cite[opt:val]{key} ![l'autre](<mon dossier/L'aube> 'Titre: quoi?')", "[l'autre]", "[l’autre]"],
    ["\\foo{a `} 'quoi?'`\n\nL'aube...", "L'aube...", "L’aube…"],
    ["\\foo{`} 'quoi?'`  L'aube?}\tPuis l'autre!", "Puis l'autre!", "Puis l’autre !"],
    ["\\begin{equation} `\\end{equation}` f'(x) \\end{equation} L'aube...", "L'aube...", "L’aube…"],
    ["\\cite{key}[^note:1]`L'aube?`$f'(x)$ puis l'autre.", "l'autre.", "l’autre."],
    ["\\foo[opt:a][opt:b]{L'aube?} Puis l'autre?", "Puis l'autre?", "Puis l’autre ?"],
    ["\\foo [l'autre][clé]\n\n[clé]: /aube", "[l'autre]", "[l’autre]"],
  ];
  for (const [source, prose, corrected] of cases) expectTypography(source, source.replace(prose, corrected));
});

test("Obsidian comments are opaque before block parsing and guillemet pairing", () => {
  const opaque = [
    "%%\n{\"key\": \"val\", \"note\": \"L'aube?\"}\n[status:: 'draft']\n%%",
    "%% TODO: vérifier \"chapitre 1 %%",
    "%%\n```js\nL'aube!\n$$\n\\begin{equation}\n%%",
    "%% [L'aube](<guide/L'aube.md>) `un délimiteur de code",
  ];
  const prose = 'Il dit "bonjour" à l\'aube.';
  const corrected = "Il dit « bonjour » à l’aube.";
  for (const comment of opaque.slice(0, -1)) expectTypography(comment + "\n\n" + prose, comment + "\n\n" + corrected);
  expectTypography(prose + "\n\n" + opaque[3], corrected + "\n\n" + opaque[3]);
  expectTypography("L'aube %% \"l'heure?\" %% l'autre...", "L’aube %% \"l'heure?\" %% l’autre…");
  expectTypography("%% \"l'heure?\" %% L'aube...", "%% \"l'heure?\" %% L’aube…");
  expectTypography("%%\r\nnote: \"l'heure?\"\r\n%% L'aube...", "%%\r\nnote: \"l'heure?\"\r\n%% L’aube…");
  for (const code of ["`%% 'quoi?'`", "```js\n%% 'quoi?'\n```", "    %% 'quoi?'", "\\%%"]) {
    expectTypography(code + "\n\n" + prose, code + "\n\n" + corrected);
  }
  const comments = opaque[2] + "\n\n```js\n%% 'autre?'\n```\n\n" + opaque[1];
  expectTypography(comments + "\n\n" + prose, comments + "\n\n" + corrected);
  const midParagraph = "L'aube\nEt %% début\n\n```js\n%%\n\n```js\n%% 'autre?'\n```\n\n";
  expectTypography(midParagraph + prose, midParagraph.replace("L'aube", "L’aube") + corrected);
});

test("indented Python and SQL blocks trigger source parsing without other Markdown markers", () => {
  const python = "    x = 'quoi?'\n    y = \"bonjour!\"\n    z = a ... b";
  const sql = "\tSELECT 'quoi?';";
  for (const code of [python, sql]) {
    expectTypography("Voici un extrait Python :\n\n" + code + "\n\nEt l'aube?",
      "Voici un extrait Python :\n\n" + code + "\n\nEt l’aube ?");
  }
  expectTypography("L'aube...\n    puis l'autre?", "L’aube…\n    puis l’autre ?");
});

test("display math closes on nonempty lines and stays within the Markdown container", () => {
  for (const [math, lead] of [
    ["$$\nx = 1$$", ""],
    ["\\[\nf'(x) \\]", ""],
    ["\\begin{equation}\nf'(x) \\end{equation}", ""],
    ["\\begin{alignat}{2}\nf'(x)\\\\\n\nf'(y) \\end{alignat}", ""],
    ["> $$\n> f'(x)\n>\n> f'(y)$$\n>", "> "],
    ["- $$\n  f'(x)\n\n  f'(y)$$", "- "],
    ["1. \\[\n   f'(x)\n\n   f'(y) \\]", "2. "],
  ]) expectTypography(math + "\n\n" + lead + "L'aube...", math + "\n\n" + lead + "L’aube…");

  const valid = "$$\nf'(x) = 0\n$$";
  const fence = "```js\nconst a = 1;\n$$\nconst b = 'quoi?';\n```";
  const comment = "%%\n$$\n\\end{equation}\n```\n%%";
  expectTypography("$$\nx = 1$$\n\nL'aube...\n\n" + valid, "$$\nx = 1$$\n\nL’aube…\n\n" + valid);
  expectTypography("$$\nx = 1$$\n\n" + fence + "\n\n" + comment + "\n\nL'aube...",
    "$$\nx = 1$$\n\n" + fence + "\n\n" + comment + "\n\nL’aube…");
  const orphan = "$$\nf'(x)...";
  expectTypography(orphan + "\n\nL'aube...\n\n" + valid, orphan + "\n\nL’aube…\n\n" + valid);
  expectTypography(orphan + "\n\n" + fence + "\n\nL'aube...", orphan + "\n\n" + fence + "\n\nL’aube…");
  expectTypography(orphan + "\n\n" + comment + "\n\nL'aube...\n\n" + valid,
    orphan + "\n\n" + comment + "\n\nL’aube…\n\n" + valid);
  expectTypography(orphan + "\n" + valid + "\n\nL'aube...", orphan + "\n" + valid + "\n\nL’aube…");
  expectTypography(orphan + "\n\n$$\n\nf'(y)\n\n$$\n\nL'aube...",
    orphan + "\n\n$$\n\nf'(y)\n\n$$\n\nL’aube…");
  const validComment = "$$\nf'(x) = 0\n" + comment + "\nf'(y) = 0\n$$";
  expectTypography(validComment + "\n\nL'aube...", validComment + "\n\nL’aube…");
});

test("Markdown container marks inside a complete display leave its entire mathematical body opaque", () => {
  const displays = [
    "$$\nf(x) = n!\n- k! + f'(x)\n$$",
    "$$\nf(x) = a\n+ b' + n!\n$$",
    "$$\nf(x) = a\n* b' + n!\n$$",
    "$$\nf(x)\n> g'(x) + n!\n$$",
    "\\[\nf(x) = a\n- b' + n!\n\\]",
    "\\begin{align}\na &= b \\\\\n- f'(x) + n! &= 0\n\\end{align}",
    "$$\nf'(x)\n1. k! + x'\n$$",
    "$$\nf'(x)\n\n1. k! + x'\n+ a' + a!\n* b'\n> c'\n- d' + d!\n$$",
    "\\begin{gather}\n    f'(x) = 0\n\n    g'(x) = 0\n  h'(x) = 0\n\\end{gather}",
    "\\begin{alignat}{2}\n    f'(a) &= 0\n\n- f'(b) + b! &= 1 \\end{alignat}",
    "$$\nf'(x)\n\n- k! + f'(x)$$",
    "$$\nf'(x)\n\n- k! + f'(x)\n  g'(x)$$",
    "$$\nf'(x)\n\n- k! + f'(x)\n  $$",
    "\\[\nf'(x)\n\n> g'(x) + n! \\]",
  ];
  for (const display of displays) expectTypography(display + "\n\nL'aube...", display + "\n\nL’aube…");
});

test("nested displays use the actual list and quote prefixes on their closing lines", () => {
  const quote = "> $$\n> f'(x) = a\n> - g'(x) = 0\n> $$";
  expectTypography(quote + "\n>\n> L'aube...", quote + "\n>\n> L’aube…");
  const item = "  $$\n  f'(x) = a\n  - g'(x) + n!\n  $$";
  expectTypography("- Calcul :\n" + item + "\n\n- L'aube...", "- Calcul :\n" + item + "\n\n- L’aube…");
  const nested = ">      $$\n>      f'(x) = a\n>\n>      > g'(x) + n!\n>      1. h'(x) + m!$$";
  expectTypography("> - Résultat :\n>   1. Détail :\n" + nested + "\n>\n>      L'aube...",
    "> - Résultat :\n>   1. Détail :\n" + nested + "\n>\n>      L’aube…");
});

test("real sibling containers and fenced code remain barriers when the opener is orphaned", () => {
  const items = "- \\[\n  f'(x) = n!\n- L'aube...\n  \\]\n\nEt l'autre?";
  expectTypography(items, "- \\[\n  f'(x) = n!\n- L’aube…\n  \\]\n\nEt l’autre ?");
  const quotes = "> \\begin{gather}\n> f'(x) = n!\n\nL'aube...\n\n> \\end{gather}\n> Et l'autre?";
  expectTypography(quotes, "> \\begin{gather}\n> f'(x) = n!\n\nL’aube…\n\n> \\end{gather}\n> Et l’autre ?");
  const orphan = "$$\nf'(x) = n!";
  const comment = "%%\n$$\n\\end{align}\nL'autre?\n%%";
  const fence = "```js\n$$\nconst x = 'quoi?';\n\\]\n```";
  const indented = "    $$\n    z = 'quoi?';";
  const paired = "$$\nf'(x)\n\n- f'(y) + n!$$";
  const rest = "\n\n" + fence + "\n\n" + indented + "\n\n" + comment + "\n\n" + paired + "\n\n" + paired;
  expectTypography(orphan + rest + "\n\nL'aube?", orphan + rest + "\n\nL’aube ?");
  const child = "- $$\n  g'(x) = n!\n  $$";
  expectTypography(orphan + "\n\nL'aube...\n\n" + child + "\n\nEt l'autre?",
    orphan + "\n\nL’aube…\n\n" + child + "\n\nEt l’autre ?");
  const childLikeEnd = "$$\nf'(x)\n\n- g'(x) + n!\n  $$";
  expectTypography(childLikeEnd + "\n\nL'aube...\n\n" + childLikeEnd + "\n\nEt l'autre?",
    childLikeEnd + "\n\nL’aube…\n\n" + childLikeEnd + "\n\nEt l’autre ?");
});

test("a partial selection across Markdown-looking math edits only the selected surrounding prose", () => {
  const math = "$$\nf'(x)\n\n1. k! + x'\n* b'\n> c'\n- d' + d!\n$$";
  const source = "Hors sélection...\n\nPuis l'aube?\n\n" + math + "\n\nEt l'autre? Hors sélection...";
  const start = source.indexOf("Puis ");
  const end = source.lastIndexOf(" Hors sélection...");
  const inner = source.indexOf("1. k!");
  assert.equal(transform(source, [{ from: start, to: inner + 5 }]), source.replace("Puis l'aube?", "Puis l’aube ?"));
  const expected = source.replace("Puis l'aube?", "Puis l’aube ?").replace("Et l'autre?", "Et l’autre ?");
  assert.equal(transform(source, [{ from: start, to: end }]), expected);
  assert.deepEqual(planManualTypography(expected, [{ from: start, to: end + 2 }]), []);
});

test("standalone image fallback protects the full path while Markdown images retain titles and sizing", () => {
  const images = [
    "![L'aube](figures/Capture d'écran 2026.png)",
    "![L'aube](<figures/Capture d'écran 2026.png> \"Titre: quoi?\"){#fig:intro width=320px height=240px}",
    "![[Capture d'écran 2026.png|320x240]]",
    "![L'aube](capture.png 'Titre: quoi?') {width=70%}",
    "![L'aube](figures/Capture d'écran %% 2026.png)",
  ];
  for (const image of images) {
    expectTypography(image, image.replace("[L'aube]", "[L’aube]"));
    const from = image.indexOf("(") + 1;
    assert.deepEqual(planManualTypography(image, [{ from, to: image.length }]), []);
  }
  const nextLine = "![L'aube](figures/Capture ` d'écran 2026.png)\n\nEt l'aube...";
  expectTypography(nextLine, "![L’aube](figures/Capture ` d'écran 2026.png)\n\nEt l’aube…");
});

test("a selection can cross adjacent LaTeX, image, comment, math and code spans", () => {
  const lines = [
    "Hors sélection... L'aube!", "\\foo{opt:val} [l'édition](<dossier/L'édition> \"Note: quoi?\") %% 'quoi?' %%",
    "", "![L'autre](figures/Capture d'écran 2026.png)", "",
    "$$", "f'(x)$$", "", "    code = 'quoi?'", "", "Et l'aube? Hors sélection...",
  ];
  const source = lines.join("\n");
  const from = source.indexOf("l'édition");
  const to = source.indexOf(" Hors sélection...", source.lastIndexOf("Et "));
  const expected = source.replace("[l'édition]", "[l’édition]").replace("[L'autre]", "[L’autre]").replace("Et l'aube?", "Et l’aube ?");
  assert.equal(transform(source, [{ from, to }]), expected);
  assert.deepEqual(planManualTypography(expected, [{ from, to: to + 1 }]), []);
});

test("the editor fallback applies one transaction and maps reversed and multiple selections", () => {
  const original = "L'aube... puis $f'(x)$ et Quoi? Encore...";
  const end = original.indexOf(" puis");
  const quoi = original.indexOf("Quoi?");
  const ranges = [{ anchor: end, head: 0 }, { anchor: quoi, head: quoi + 5 }, { anchor: original.length, head: original.length }];
  const editor = createSearchEditor(original, ranges);
  assert.equal(applyManualTypography(editor), true);
  assert.equal(editor.getValue(), "L’aube… puis $f'(x)$ et Quoi ? Encore...");
  assert.equal(editor.transactions.length, 1);
  assert.deepEqual(editor.state.selection.ranges.map(({ anchor, head }) => ({ anchor, head })), [
    { anchor: end - 2, head: 0 }, { anchor: quoi - 2, head: quoi + 4 },
    { anchor: original.length - 1, head: original.length - 1 },
  ]);
  assert.equal(applyManualTypography(editor), false);
  assert.equal(editor.transactions.length, 1);
  assert.equal(editor.undo(), true);
  assert.equal(editor.getValue(), original);
  assert.equal(editor.redo(), true);
  assert.equal(editor.getValue(), "L’aube… puis $f'(x)$ et Quoi ? Encore...");
  const adjacent = createSearchEditor("Quoi?", [{ anchor: 0, head: 4 }, { anchor: 5, head: 4 }]);
  assert.equal(applyManualTypography(adjacent), true);
  assert.deepEqual(adjacent.state.selection.ranges.map(({ anchor, head }) => ({ anchor, head })), [
    { anchor: 0, head: 4 }, { anchor: 6, head: 4 },
  ]);
});
