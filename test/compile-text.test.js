import test from "node:test";
import assert from "node:assert/strict";
import {
  footnotePrefixFor,
  stripWikilinks,
  applyCompileTransforms,
  collectMarkdownReferenceKeys,
  renumberCompiledFootnotes,
} from "../src/utils/compile-text.js";

test("stripWikilinks : garde la cible d'un lien simple", () => {
  assert.equal(stripWikilinks("Il croisa [[Aurélien]] au détour."), "Il croisa Aurélien au détour.");
});

test("stripWikilinks : l'alias prime sur la cible", () => {
  assert.equal(stripWikilinks("[[Personnages/Aurélien|le vieil homme]] entra."), "le vieil homme entra.");
});

test("stripWikilinks : l'ancre de titre est jetée", () => {
  assert.equal(stripWikilinks("voir [[Notes#Chapitre 3]] ici"), "voir Notes ici");
  assert.equal(stripWikilinks("voir [[Notes#Chapitre 3|là]] ici"), "voir là ici");
});

test("stripWikilinks : un embed d'image reste intact", () => {
  const md = "Une illustration :\n\n![[carte-du-royaume.png]]\n";
  assert.equal(stripWikilinks(md), md);
});

test("stripWikilinks : embed et lien voisins", () => {
  assert.equal(
    stripWikilinks("![[img.png]] puis [[Lieu|la cité]]"),
    "![[img.png]] puis la cité"
  );
});

test("compilation preserves bracketed citations at the start of inline Pandoc notes", () => {
  const input = "Texte^[[@moureau_plume_2006]]. Puis ^[[-@bolter_remediation:_2000]]. [[Dossier|alias]] ![[image.png]] [[@page]]";
  const expected = input.replace("[[Dossier|alias]]", "alias").replace("[[@page]]", "@page");
  assert.equal(applyCompileTransforms(input, "fiche"), expected);
  assert.equal(renumberCompiledFootnotes([expected])[0], expected);
  assert.equal(stripWikilinks(String.raw`\^[[@page]]`), String.raw`\^@page`);
});

test("stripWikilinks : plusieurs liens sur la même ligne", () => {
  assert.equal(
    stripWikilinks("[[A]] et [[B|bé]] et [[C]]"),
    "A et bé et C"
  );
});

test("stripWikilinks : un alias vide n'affiche rien", () => {
  // `|` présent mais vide : l'alias existe et vaut "", il prime donc
  assert.equal(stripWikilinks("avant [[Cible|]] après"), "avant  après");
});

test("stripWikilinks : les espaces autour du texte conservé sont rognés", () => {
  assert.equal(stripWikilinks("[[  Cible  ]]"), "Cible");
  assert.equal(stripWikilinks("[[Cible|  alias  ]]"), "alias");
});

test("stripWikilinks : du texte sans lien est inchangé", () => {
  const md = "Un paragraphe ordinaire, avec [des crochets] simples.";
  assert.equal(stripWikilinks(md), md);
});

test("footnotePrefixFor : retire l'extension et normalise les séparateurs", () => {
  assert.equal(footnotePrefixFor("Manuscrit/Ch1/Scene 1.md"), "Manuscrit-Ch1-Scene-1");
  assert.equal(footnotePrefixFor("a.MD"), "a");
  assert.equal(footnotePrefixFor(""), "");
});

test("footnotePrefixFor : deux feuillets distincts donnent des préfixes distincts", () => {
  const a = footnotePrefixFor("Ch1/Scene 1.md");
  const b = footnotePrefixFor("Ch1/Scene 2.md");
  const c = footnotePrefixFor("Ch2/Scene 1.md");
  assert.equal(new Set([a, b, c]).size, 3);
});

test("footnotePrefixFor : LIMITE CONNUE — aveugle aux accents", () => {
  /* Deux noms ne différant QUE par des caractères accentués aux mêmes
     positions produisent le même préfixe, donc un mélange des notes de bas de
     page des deux feuillets. Cas rare, documenté dans compile-text.js. Ce
     test fige le comportement ACTUEL : s'il casse, c'est que la limite a été
     corrigée — mettre à jour l'assertion, pas la contourner. */
  assert.equal(footnotePrefixFor("Ch1/Scène é.md"), footnotePrefixFor("Ch1/Scène è.md"));
  // en revanche des accents à des positions différentes ne collisionnent pas
  assert.notEqual(footnotePrefixFor("Ch1/Côte.md"), footnotePrefixFor("Ch1/Coté.md"));
});

test("applyCompileTransforms : renumérote les notes dans l'espace du feuillet", () => {
  const out = applyCompileTransforms("Un texte[^1].\n\n[^1]: La note.", "Ch1-S1", false);
  assert.ok(!/\[\^1\]/.test(out), `la note ne doit plus être « 1 » nu : ${out}`);
  assert.ok(out.includes("Ch1-S1"), `le préfixe doit apparaître : ${out}`);
});

test("applyCompileTransforms : deux feuillets ne partagent pas leurs notes", () => {
  const src = "Texte[^1].\n\n[^1]: Note.";
  const a = applyCompileTransforms(src, "Ch1-S1", false);
  const b = applyCompileTransforms(src, "Ch1-S2", false);
  assert.notEqual(a, b);
});

test("applyCompileTransforms : la typographie française est optionnelle", () => {
  const src = 'Il dit "bonjour" !';
  const sans = applyCompileTransforms(src, "p", false);
  const avec = applyCompileTransforms(src, "p", true);
  assert.equal(sans, src);
  assert.notEqual(avec, src);
  assert.match(avec, /[«»]/, "guillemets français attendus");
});

test("applyCompileTransforms : wikiliens retirés même avec la typographie active", () => {
  const out = applyCompileTransforms("Voir [[Lieu|la cité]] au loin.", "p", true);
  assert.ok(!out.includes("[["), `wikilien résiduel : ${out}`);
  assert.ok(out.includes("la cité"));
});

test("applyCompileTransforms : un embed survit à la chaîne complète", () => {
  const out = applyCompileTransforms("![[carte.png]]", "p", true);
  assert.equal(out, "![[carte.png]]");
});

test("compile typography changes captions and prose while preserving image syntax and escaped characters", () => {
  const cases = [
    ["(figures/intro/cycle.png)", ""],
    ['(figures/intro/cycle.png "Titre (court)")', ""],
    ["(../../figures/intro/cycle.png)", "{#fig:cycle}"],
    [String.raw`(<../../L'aube (nord)/cycle !.png> "Un \"titre\"")`, ' {#fig:cycle width="50%" data-note="a } b"}'],
    [String.raw`(figures/cycle\(nord\).png 'Titre')`, ""],
    ["(https://example.invalid/cycle.png?size=2)", ""],
    ["(figures/absente.png)", ""],
  ];
  for (const [destination, suffix] of cases) {
    const source = `L'aube !\n\n![L'aube "vue" \\! (nord)]${destination}${suffix}\n\nL'après-midi ?`;
    assert.equal(applyCompileTransforms(source, "sheet", false), source);
    assert.equal(
      applyCompileTransforms(source, "sheet", true),
      `L’aube\u202f!\n\n![L’aube «\u202fvue\u202f» \\! (nord)]${destination}${suffix}\n\nL’après-midi\u202f?`,
    );
  }
});

test("compile typography preserves link titles, autolinks, reference destinations and wikilink embeds", () => {
  const markdown = [
    `[L'aube !](https://example.invalid/a?x=1 "Une note") puis ![[L'aube !.png|200]]`,
    '<https://example.invalid/a?x=1>',
    '[source]: https://example.invalid/a?x=1 "Un titre"',
    "~~~\n![L'aube](x.png \"Titre\")\n~~~",
  ].join("\n\n");
  assert.equal(applyCompileTransforms(markdown, "sheet", true), markdown.replace("[L'aube !]", "[L’aube\u202f!]"));
});

test("full, collapsed and shortcut references preserve keys with typography enabled", () => {
  const source = [
    `[L'aube !][A?] puis ![L'aube !][A?]`,
    '[A?][] puis ![A?][]',
    '[a?] puis ![A?]',
    '[A?]: /url "Titre"',
  ].join("\n\n");
  assert.equal(applyCompileTransforms(source, "sheet", true), source.replaceAll("L'aube !", "L’aube\u202f!"));
  assert.equal(applyCompileTransforms(source, "sheet", false), source);
});

test("technical image and link spans survive wikilink removal and both footnote passes", () => {
  const tail = '(<figures/plan [[v2]] [^rep].png> "Titre [[v2]] [^rep]")';
  const suffix = '{#fig:plan data-note="[[interne]] [^rep]"}';
  const technical = `![Vue]${tail}${suffix}\n\n[Plan][A?]\n\n[A?]: <doc [[v2]] [^rep].md> "Titre [^rep]"`;
  const source = technical + "\n\n[[lieu|L'aube]] ![^rep]\n\n[^rep]: La note.";
  for (const enabled of [false, true]) {
    const after = applyCompileTransforms(source, "sheet", enabled);
    const prose = enabled ? "L’aube\u202f!" : "L'aube !";
    assert.equal(after, technical + `\n\n${prose}[^sheet-rep]\n\n[^sheet-rep]: La note.`);
    assert.deepEqual(renumberCompiledFootnotes([after]), [technical + `\n\n${prose}[^1]\n\n[^1]: La note.`]);
  }
});

test("malformed repeated destinations remain editable while valid nested destinations still keep their syntax", () => {
  const incomplete = '![a]('.repeat(16000) + 'x.png)';
  const valid = `![L'aube !](figures/a(b(c)).png "Titre ?"){#fig:volet}`;
  assert.equal(
    applyCompileTransforms(incomplete + "\n\n" + valid, "sheet", true),
    incomplete + "\n\n" + valid.replace("L'aube !", "L’aube\u202f!"),
  );
});

test("wikilinks in a readable link label are removed while its destination and title remain protected", () => {
  const source = `[L'aube ! [[lieu|ici]]](<guide [[édition]].md> "Titre [[note]]")`;
  assert.equal(applyCompileTransforms(source, "sheet", true), `[L’aube\u202f! ici](<guide [[édition]].md> "Titre [[note]]")`);
});

test("Pandoc non-breaking spaces in prose and French guillemets are converted cleanly", () => {
  const source = "Force de 700\\ pN et «\\ Texte cité\\ » puis «\\\u00a0objects\\\u00a0» !";
  assert.equal(
    applyCompileTransforms(source, "sheet", false),
    "Force de 700\u00a0pN et «\u00a0Texte cité\u00a0» puis «\u00a0objects\u00a0» !",
  );
  assert.equal(
    applyCompileTransforms(source, "sheet", true),
    "Force de 700\u00a0pN et «\u00a0Texte cité\u00a0» puis «\u00a0objects\u00a0»\u202f!",
  );
});

test("legitimate backslashes, Markdown escapes, hard breaks, and paths are preserved", () => {
  const source = [
    "Un antislash échappé \\\\ suivi d'espace, et \\*étoile\\* ou \\!point.",
    "Chemin C:\\Users\\Alice\\Doc.md et saut dur\\\nLigne suivante.",
  ].join("\n\n");
  assert.equal(applyCompileTransforms(source, "sheet", false), source);
  assert.equal(
    applyCompileTransforms(source, "sheet", true),
    source.replace("d'espace", "d’espace"),
  );
});

test("technical identifiers, colon citekeys, and LaTeX commands survive French typography", () => {
  const source = [
    "Voir (@fig:cycle), (@sec:sac), [@smith:2020] et @doi:10.1234/abc : exact.",
    "Et aussi @smith:2020: une suite !",
    "\\label{sec:sac}",
    "\\includepdf[pages=-]{dir/my\\ file.pdf}",
    "\\clearpage",
    "\\centerline{\\itshape «\\ Le rêve\\ »}",
  ].join("\n\n");
  const expected = [
    "Voir (@fig:cycle), (@sec:sac), [@smith:2020] et @doi:10.1234/abc\u202f: exact.",
    "Et aussi @smith:2020\u202f: une suite\u202f!",
    "\\label{sec:sac}",
    "\\includepdf[pages=-]{dir/my\\ file.pdf}",
    "\\clearpage",
    "\\centerline{\\itshape «\u00a0Le rêve\u00a0»}",
  ].join("\n\n");
  assert.equal(applyCompileTransforms(source, "sheet", true), expected);
});

test("inline and display math expressions are protected while currency dollars stay prose", () => {
  const source = [
    "Dérivée $f'(x) = a:b + n! + x\\ y$ et coût de 10 $ à 20 $ : simple !",
    "$$\nf'(x) = a:b + x\\ y\n- y = 0\n$$",
    "En ligne $$g'(t) = t:2 + t\\ u$$ puis «\\ fin\\ ».",
    "Échappé \\$a' : b\\$ ici.",
  ].join("\n\n");
  const expected = [
    "Dérivée $f'(x) = a:b + n! + x\\ y$ et coût de 10 $ à 20 $\u202f: simple\u202f!",
    "$$\nf'(x) = a:b + x\\ y\n- y = 0\n$$",
    "En ligne $$g'(t) = t:2 + t\\ u$$ puis «\u00a0fin\u00a0».",
    "Échappé \\$a’\u202f: b\\$ ici.",
  ].join("\n\n");
  assert.equal(applyCompileTransforms(source, "sheet", true), expected);
});

test("destinations, titles, and code blocks protect backslash-space while captions convert it", () => {
  const source = [
    '![Légende «\\ vue\\ »](<figures/a\\ b.png> "Titre\\ court"){#fig:cycle}',
    '[Lien «\\ ici\\ »](https://example.invalid/a:b?x=1 "Titre\\ lien")',
    "Code `a\\ b` et bloc :",
    "```\n«\\ brut\\ » et $f'(x)$ et @fig:cycle\n```",
  ].join("\n\n");
  const expected = [
    '![Légende «\u00a0vue\u00a0»](<figures/a\\ b.png> "Titre\\ court"){#fig:cycle}',
    '[Lien «\u00a0ici\u00a0»](https://example.invalid/a:b?x=1 "Titre\\ lien")',
    "Code `a\\ b` et bloc\u202f:",
    "```\n«\\ brut\\ » et $f'(x)$ et @fig:cycle\n```",
  ].join("\n\n");
  assert.equal(applyCompileTransforms(source, "sheet", true), expected);
});

test("incomplete math preserves later prose and inline display", () => {
  const dollars = "$a ".repeat(16000) + "\n\n";
  const cases = [
    [dollars + "L'aube : «\\ oui\\ » !", dollars + "L’aube\u202f: «\u00a0oui\u00a0»\u202f!"],
    ["$$\n\nL'aube : «\\ oui\\ » !", "$$\n\nL’aube\u202f: «\u00a0oui\u00a0»\u202f!"],
    ["$$\nEn ligne $$f'(x) + a\\ b$$ et oui\\ non.", "$$\nEn ligne $$f'(x) + a\\ b$$ et oui\u00a0non."],
    ["> $$\n> x\\ y\nL'aube\\ se lève\n$$", "> $$\n> x\u00a0y\nL’aube\u00a0se lève\n$$"],
    ["$$\n\nL'aube\\ se lève\n\n$$", "$$\n\nL’aube\u00a0se lève\n\n$$"],
  ];
  for (const [source, expected] of cases) {
    assert.equal(applyCompileTransforms(source, "sheet", true), expected);
  }
});

test("math candidates cannot consume Markdown code, destinations, or titles", () => {
  const cases = [
    ["Avant $a `x$ nom\\ fichier` après", "Avant $a `x$ nom\\ fichier` après"],
    ["[lien $a](<a$ nom\\ fichier.md> \"Titre\\ court\") suite", "[lien $a](<a$ nom\\ fichier.md> \"Titre\\ court\") suite"],
    ["$$\n\n```\nx\\ y\n```\n\nEn ligne $$f'(x)$$ et oui\\ non.", "$$\n\n```\nx\\ y\n```\n\nEn ligne $$f'(x)$$ et oui\u00a0non."],
  ];
  for (const [source, expected] of cases) {
    assert.equal(applyCompileTransforms(source, "sheet", true), expected);
    assert.equal(applyCompileTransforms(source, "sheet", false), expected);
  }
});

test("reference definitions remain visible and deterministic around orphaned math", () => {
  const source = "$$\n\n[L'aube]: /a\n\nEn ligne $$x$$ et [L'aube]";
  assert.deepEqual([...collectMarkdownReferenceKeys([source])], ["L'AUBE"]);
  assert.equal(applyCompileTransforms(source, "sheet", true), source);
  applyCompileTransforms("$t$", "sheet");
  assert.deepEqual([...collectMarkdownReferenceKeys([source])], ["L'AUBE"]);
  assert.equal(applyCompileTransforms(source, "sheet", true), source);
});

test("math delimiters respect Pandoc currency rules and original source offsets", () => {
  const source = "Prix $20 (l'offre)/$30 : suite. 🧪 $f'(x) + a\\ b$ puis d\\ e";
  assert.equal(applyCompileTransforms(source, "sheet", true), "Prix $20 (l’offre)/$30\u202f: suite. 🧪 $f'(x) + a\\ b$ puis d\u00a0e");
  for (const math of [
    "Avant\n$$\n- x\\ y\n$$\nAprès",
    "Avant $$x\\ y\n- z\\ w$$\nAprès",
    "$$\nx\\ y$$ et suite",
    "> $$\n> x\\ y\n> $$",
    "> $a\n> b\\ c$",
    "\\( a\\ b \\) et \\[ c\\ d \\]",
  ]) {
    assert.equal(applyCompileTransforms(math, "sheet", true), math);
  }
});

test("technical tokens preserve complete bare URLs, keys, paths and times", () => {
  const source = "Attention:danger\nQuoi?Tu plaisantes !\nVraiment!Impossible.\n"
    + "https://example.com/a'b?x=... www.example.com/a:b https://[::1]/a(b)'... et 12:30:42, "
    + "C:\\Notes\\L'aube...md /tmp/Mon\\ dossier/file C:\\Mon\\ dossier\\note.md ./dir/mon\\ fichier.md ../Mon\\ dossier/file ~/Mon\\ dossier/file "
    + "[@smith:2020 ; @{clé:a!b}] (@fig:cycle) {#sec:sac} et [@doi:10.12/abc?].";
  assert.equal(applyCompileTransforms(source, "sheet", true), source
    .replace("Attention:danger", "Attention\u202f:danger")
    .replace("Quoi?Tu plaisantes !", "Quoi\u202f?Tu plaisantes\u202f!")
    .replace("Vraiment!Impossible.", "Vraiment\u202f!Impossible.")
    .replace("abc?]", "abc\u202f?]")
    .replace("2020 ;", "2020\u202f;")
  );
  assert.equal(applyCompileTransforms(source, "sheet", false), source);
});

test("known LaTeX commands keep spaced, nested, multiline, and incomplete arguments", () => {
  const commands = [
    "\\label {sec:a\\ b}",
    "\\newcommand{\\foo}{a\\ b}",
    "\\includegraphics[option={x]y}]{dir/a\\ b.png}",
    "\\includegraphics [page={2,3}][width=3]{a{b\\ c}d}",
    "\\includepdf{dir/a\\ b\n c.pdf}",
    "\\label{a\\{b}",
    "\\label{l'aube\\ z",
    "\\label{".repeat(16000),
  ];
  for (const command of commands) {
    assert.equal(applyCompileTransforms(command + "\n\nPuis oui\\ non.", "sheet", true), command + "\n\nPuis oui\u00a0non.");
  }
});

test("technical scanning preserves escaped hard breaks and wikilink removal", () => {
  const source = "Un saut\\\n\nPuis [[Dossier/L'aube|l'aube]] et deux\\\\ espaces.";
  assert.equal(applyCompileTransforms(source, "sheet", true), "Un saut\\\n\nPuis l’aube et deux\\\\ espaces.");
});

test("technical scanning preserves both footnote passes and backslash pairs in readable aliases", () => {
  const notes = "Une note[^@source], une autre[^id/repère].\n\n[^@source]: Détail.\n\n[^id/repère]: Autre.";
  const compiled = applyCompileTransforms(notes, "sheet");
  assert.equal(compiled, notes.replaceAll("[^", "[^sheet-"));
  assert.deepEqual(renumberCompiledFootnotes([compiled]), [notes.replaceAll("@source", "1").replaceAll("id/repère", "2")]);

  assert.equal(applyCompileTransforms(String.raw`[[Document|un \\ espace, puis oui\ non]]`, "sheet"),
    String.raw`un \\ espace, puis oui` + "\u00a0non");
});

test("units, fractions and prose with slashes stay readable", () => {
  const cases = [
    ["700\\ km/h", "700\u00a0km/h"],
    ["10\\ m/s", "10\u00a0m/s"],
    ["5\\ mg/L", "5\u00a0mg/L"],
    ["«\\ oui/non\\ »", "«\u00a0oui/non\u00a0»"],
    ["Dans «\\ 10\\ m/s\\ » !", "Dans «\u00a010\u00a0m/s\u00a0»\u202f!"],
    ["C'est l'un/l'autre qui décide !", "C’est l’un/l’autre qui décide\u202f!"],
    ["Il répond oui/non! Vraiment? oui/non...", "Il répond oui/non\u202f! Vraiment\u202f? oui/non…"],
    ["Le rapport 3/4: exact.", "Le rapport 3/4\u202f: exact."],
  ];
  for (const [source, expected] of cases) {
    assert.equal(applyCompileTransforms(source, "sheet", true), expected);
    assert.equal(applyCompileTransforms(source, "sheet", false), source.replaceAll("\\ ", "\u00a0"));
  }
});

test("incomplete math attempts stop at Markdown boundaries and resume beyond them", () => {
  const cases = [
    ["\\( ".repeat(16000), "\\(f'(x) + a\\ b\\)"],
    ["\\[ ".repeat(16000), "\\[f'(x) + a\\ b\\]"],
    ["$a ".repeat(16000), "$f'(x) + a\\ b$"],
    ["$$ ", "$$f'(x) + a\\ b$$"],
  ];
  for (const [prefix, formula] of cases) {
    const suffix = " et L'aube\\ se lève.";
    for (const boundary of ["[a][b]", "`code`", "[a](<a\\ b.md> \"Titre\\ court\")"]) {
      const before = prefix + boundary + " ";
      assert.equal(applyCompileTransforms(before + formula + suffix, "sheet", true),
        before + formula + " et L’aube\u00a0se lève.");
    }
  }
});

test("LaTeX arguments stop before adjacent Markdown note calls and wikilinks", () => {
  for (const [source, namespaced, numbered] of [
    ["\\cite{smith2020}[^1]\n\n[^1]: La note.", "\\cite{smith2020}[^sheet-1]\n\n[^sheet-1]: La note.", "\\cite{smith2020}[^1]\n\n[^1]: La note."],
    ["\\label{sec:intro}\n[^2]\n\n[^2]: La note.", "\\label{sec:intro}\n[^sheet-2]\n\n[^sheet-2]: La note.", "\\label{sec:intro}\n[^1]\n\n[^1]: La note."],
  ]) {
    const compiled = applyCompileTransforms(source, "sheet", true);
    assert.equal(compiled, namespaced);
    assert.deepEqual(renumberCompiledFootnotes([compiled]), [numbered]);
  }
  for (const [source, expected] of [
    ["\\label{sec:intro} [[Lieu|l'aube]]", "\\label{sec:intro} l’aube"],
    ["\\begin{quote}\n[[Lieu|l'aube]]\n\\end{quote}", "\\begin{quote}\nl’aube\n\\end{quote}"],
  ]) {
    assert.equal(applyCompileTransforms(source, "sheet", true), expected);
  }
});
