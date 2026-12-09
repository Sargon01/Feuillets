import {
  CarriageReturn, Math as OfficeMath, MathFraction, MathRadical, MathRun, MathSubScript,
  MathSubSuperScript, MathSuperScript, TextRun, XmlAttributeComponent, XmlComponent,
} from "docx";
import type { MathComponent, ParagraphChild } from "docx";

const MATHML = "http://www.w3.org/1998/Math/MathML";

class MathAttributes extends XmlAttributeComponent<Record<string, string>> {}

class MathElement extends XmlComponent {
  constructor(name: string, children: readonly (XmlComponent | string)[], attributes?: Record<string, string>) {
    super(`m:${name}`);
    if (attributes) this.root.push(new MathAttributes(attributes));
    this.root.push(...children);
  }
}

function omml(name: string, children: readonly (XmlComponent | string)[] = [], val?: string): MathElement {
  return new MathElement(name, children, val === undefined ? undefined : { "m:val": val });
}

function unsupported(node: Element, detail?: string): never {
  throw new Error(detail ? `${node.localName} (${detail})` : node.localName);
}

function checkAttributes(node: Element, supported: readonly string[]): void {
  for (const { name } of Array.from(node.attributes)) {
    if (name === "xmlns" || (name === "data-mjx-texclass" || name === "data-latex") || supported.includes(name)) continue;
    unsupported(node, name);
  }
}

const styles: Readonly<Record<string, readonly [string, string?]>> = {
  normal: ["p"], italic: ["i"], bold: ["b"], "bold-italic": ["bi"],
  "double-struck": ["p", "double-struck"],
  script: ["p", "script"], "bold-script": ["b", "script"],
  fraktur: ["p", "fraktur"], "bold-fraktur": ["b", "fraktur"],
  "sans-serif": ["p", "sans-serif"], "bold-sans-serif": ["b", "sans-serif"],
  "sans-serif-italic": ["i", "sans-serif"], "sans-serif-bold-italic": ["bi", "sans-serif"],
  monospace: ["p", "monospace"],
};

function mathToken(node: Element, inherited?: string): MathComponent {
  checkAttributes(node, ["mathvariant", "xml:space"]);
  if (node.children.length) unsupported(node);
  const text = node.textContent ?? "";
  const style = node.getAttribute("mathvariant") ?? inherited;
  const variant = style && Object.prototype.hasOwnProperty.call(styles, style) ? styles[style] : undefined;
  if (style && !variant) unsupported(node, style);
  const isText = node.localName === "mtext";
  if (!isText && !variant && !/\s/u.test(text) && node.localName === "mi" && [...text].length === 1) return new MathRun(text);
  const [slant, script] = variant ?? ["p"];
  return omml("r", [
    omml("rPr", [
      ...(isText && !variant ? [omml("nor")] : []),
      ...(script ? [omml("scr", [], script)] : []),
      ...(isText && !variant ? [] : [omml("sty", [], slant)]),
    ]),
    new MathElement("t", [text], { "xml:space": "preserve" }),
  ]);
}

const spaces: Readonly<Record<string, string>> = {
  "0": "", "0em": "", "0.167em": "\u2009", thinmathspace: "\u2009",
  "0.222em": "\u205f", mediummathspace: "\u205f",
  "0.278em": "\u2005", thickmathspace: "\u2005",
  "1em": "\u2003", "2em": "\u2003\u2003",
};

const accents: Readonly<Record<string, string>> = {
  "→": "⃗", "←": "⃖", "↔": "⃡", "^": "̂", "ˆ": "̂", "~": "̃", "˜": "̃",
  "¯": "̅", "‾": "̅", "˙": "̇", "¨": "̈", "ˇ": "̌", "´": "́", "`": "̀",
};

const naryOperators = new Set(["∑", "∏", "∐", "∫", "∬", "∭", "∮", "⋃", "⋂"]);

function limits(node: Element, children: Element[], style: string | undefined, display: boolean): MathComponent {
  checkAttributes(node, ["accent", "accentunder"]);
  const kind = node.localName;
  const [base, lower, upper] = children;
  const under = kind !== "mover";
  const over = kind === "munderover" ? upper : kind === "mover" ? lower : undefined;
  const below = under ? lower : undefined;
  const character = base.localName === "mo" ? base.textContent ?? "" : "";
  const accentText = over?.localName === "mo" ? over.textContent ?? "" : "";
  const accent = Object.prototype.hasOwnProperty.call(accents, accentText) ? accents[accentText] : undefined;
  const isAccent = node.getAttribute("accent") ?? over?.getAttribute("accent");
  if (node.getAttribute("accentunder") === "true" || below?.getAttribute("accent") === "true") unsupported(node, "accentunder");
  if (isAccent === "true" || (isAccent !== "false" && accent)) {
    if (!accent || !over || below) unsupported(node, "accent");
    checkAttributes(over, ["accent", "stretchy", "symmetric"]);
    if (over.getAttribute("stretchy") === "true" && accent !== "̅") unsupported(over, "stretchy accent");
    const content = omml("e", convert(base, style, display));
    return accent === "̅"
      ? omml("bar", [omml("barPr", [omml("pos", [], "top")]), content])
      : omml("acc", [omml("accPr", [omml("chr", [], accent)]), content]);
  }
  if (naryOperators.has(character)) {
    checkAttributes(base, ["largeop", "movablelimits", "stretchy", "symmetric"]);
    return omml("nary", [
      omml("naryPr", [
        omml("chr", [], character), omml("limLoc", [], "undOvr"),
        ...(!below ? [omml("subHide", [], "1")] : []), ...(!over ? [omml("supHide", [], "1")] : []),
      ]),
      omml("sub", below ? convert(below, style, display) : []),
      omml("sup", over ? convert(over, style, display) : []),
      omml("e"),
    ]);
  }
  let expression = convert(base, style, display);
  if (below) expression = [omml("limLow", [omml("e", expression), omml("lim", convert(below, style, display))])];
  if (over) expression = [omml("limUpp", [omml("e", expression), omml("lim", convert(over, style, display))])];
  return expression[0];
}

function matrix(node: Element, style: string | undefined, display: boolean): MathComponent {
  checkAttributes(node, ["columnalign", "columnspacing", "rowspacing"]);
  // The standard MathJax matrix spacing corresponds to Word's own matrix layout.
  if (![null, "1em"].includes(node.getAttribute("columnspacing")) ||
      ![null, "4pt"].includes(node.getAttribute("rowspacing"))) unsupported(node, "matrix spacing");
  const alignment = node.getAttribute("columnalign") ?? "center";
  if (!["left", "center", "right"].includes(alignment)) unsupported(node, "columnalign");
  const rows = Array.from(node.children);
  const columns = rows[0]?.children.length;
  if (!columns || rows.some(row => row.localName !== "mtr" || row.children.length !== columns)) unsupported(node);
  return omml("m", [
    omml("mPr", [omml("mcs", [omml("mc", [omml("mcPr", [omml("count", [], String(columns)), omml("mcJc", [], alignment)])])])]),
    ...rows.map(row => {
      checkAttributes(row, []);
      return omml("mr", Array.from(row.children, cell => {
        if (cell.localName !== "mtd") unsupported(cell);
        checkAttributes(cell, []);
        return omml("e", Array.from(cell.children).flatMap(child => convert(child, style, display)));
      }));
    }),
  ]);
}

function sequence(children: Element[], style: string | undefined, display: boolean): MathComponent[] {
  const opening = children[0];
  const closing = children[children.length - 1];
  if (children.length >= 2 && opening.localName === "mo" && closing?.localName === "mo"
      && ((opening.getAttribute("data-mjx-texclass") === "OPEN" && closing.getAttribute("data-mjx-texclass") === "CLOSE")
        || (opening.getAttribute("fence") === "true" && closing.getAttribute("fence") === "true"))
      && [opening, closing].every(fence => fence.getAttribute("stretchy") !== "false")) {
    for (const fence of [opening, closing]) {
      checkAttributes(fence, ["fence", "stretchy", "symmetric", "form"]);
      if (fence.children.length || [...(fence.textContent ?? "")].length > 1) unsupported(fence);
    }
    return [omml("d", [
      omml("dPr", [omml("begChr", [], opening.textContent ?? ""), omml("endChr", [], closing.textContent ?? "")]),
      omml("e", sequence(children.slice(1, -1), style, display)),
    ])];
  }
  return children.flatMap(child => convert(child, style, display));
}

function convert(node: Element, inherited: string | undefined, display: boolean): MathComponent[] {
  if (node.namespaceURI !== MATHML) unsupported(node, "namespace");
  if (!["mi", "mn", "mo", "mtext"].includes(node.localName)
    && Array.from(node.childNodes).some(child => (child.nodeType === 3 || child.nodeType === 4) && child.nodeValue?.trim())) {
    unsupported(node, "unexpected text");
  }
  const children = Array.from(node.children);
  const style = node.getAttribute("mathvariant") ?? inherited;
  const args = (count: number) => {
    if (children.length !== count) unsupported(node, "arity");
    return children.map(child => convert(child, style, display));
  };
  switch (node.localName) {
    case "math":
      checkAttributes(node, ["display"]);
      return sequence(children, style, display);
    case "mrow":
    case "mstyle": {
      checkAttributes(node, ["mathvariant", "displaystyle", "scriptlevel"]);
      const scriptLevel = node.getAttribute("scriptlevel");
      if (scriptLevel !== null && scriptLevel !== "0") unsupported(node, "scriptlevel");
      const explicitDisplay = node.getAttribute("displaystyle");
      if (explicitDisplay !== null && explicitDisplay !== String(display)
        && !children.every(child => child.localName === "mtext" || child.localName === "mspace")) {
        unsupported(node, "displaystyle");
      }
      return sequence(children, style, display);
    }
    case "semantics":
      checkAttributes(node, []);
      if (!children.length || children.slice(1).some(child => !["annotation", "annotation-xml"].includes(child.localName))) unsupported(node);
      return convert(children[0], style, display);
    case "mi": case "mn": case "mtext":
      return [mathToken(node, style)];
    case "mo": {
      checkAttributes(node, ["mathvariant", "xml:space", "fence", "form", "stretchy", "symmetric", "largeop", "movablelimits", "separator", "accent"]);
      if (node.getAttribute("stretchy") === "true" || node.children.length) unsupported(node, "stretchy operator");
      const glyph = node.textContent ?? "";
      if (style && !Object.prototype.hasOwnProperty.call(styles, style)) unsupported(node, style);
      const [slant, script] = style ? styles[style] : ["p"];
      return [omml("r", [omml("rPr", [...(script ? [omml("scr", [], script)] : []), omml("sty", [], slant)]), omml("t", [glyph])])];
    }
    case "mspace": {
      checkAttributes(node, ["width"]);
      const width = node.getAttribute("width") ?? "0";
      if (!Object.prototype.hasOwnProperty.call(spaces, width) || children.length) unsupported(node, width);
      return spaces[width] ? [omml("r", [new MathElement("t", [spaces[width]], { "xml:space": "preserve" })])] : [];
    }
    case "mfrac": {
      checkAttributes(node, []);
      const [numerator, denominator] = args(2);
      return [new MathFraction({ numerator, denominator })];
    }
    case "msub": case "msup": case "msubsup": {
      checkAttributes(node, []);
      const [base, first, second] = args(node.localName === "msubsup" ? 3 : 2);
      if (node.localName === "msub") return [new MathSubScript({ children: base, subScript: first })];
      if (node.localName === "msup") return [new MathSuperScript({ children: base, superScript: first })];
      return [new MathSubSuperScript({ children: base, subScript: first, superScript: second })];
    }
    case "msqrt":
      checkAttributes(node, []);
      return [new MathRadical({ children: sequence(children, style, display) })];
    case "mroot": {
      checkAttributes(node, []);
      const [base, degree] = args(2);
      return [new MathRadical({ children: base, degree })];
    }
    case "mover": case "munder": case "munderover":
      if (children.length !== (node.localName === "munderover" ? 3 : 2)) unsupported(node, "arity");
      return [limits(node, children, style, display)];
    case "mtable":
      return [matrix(node, style, display)];
    default:
      return unsupported(node);
  }
}

export function mathMlToDocx(math: Element, display: boolean): ParagraphChild {
  if (math.localName !== "math" || math.querySelector("merror")) unsupported(math, "invalid MathML");
  const children = convert(math, undefined, display);
  if (!children.length) unsupported(math, "empty MathML");
  const equation = new OfficeMath({ children });
  return display ? omml("oMathPara", [equation]) : equation;
}

export type DocxMathResult = { run: ParagraphChild; display: boolean; source?: string; reason?: string };

export function docxMathResult(math: Element | null, display: boolean, source: string | undefined, missingSource: string): DocxMathResult {
  try {
    if (!math) throw new Error("MathML absent");
    return { run: mathMlToDocx(math, display), display, source };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const delimiter = display ? "$$" : "$";
    const text = source === undefined ? missingSource : `${delimiter}${source}${delimiter}`;
    const run = new TextRun({ children: text.split(/\r?\n/u).flatMap((line, i) => i ? [new CarriageReturn(), line] : [line]) });
    return { run, display, source, reason };
  }
}

const MATH_WRAPPER = ".math-inline, .math-block, mjx-container, math";
const SKIP_MATH = "pre, code, mjx-assistive-mml";
const mathByElement = new WeakMap<object, DocxMathResult>();

export function docxMathOf(node: object): DocxMathResult | undefined {
  return mathByElement.get(node);
}

export function containsDocxMath(node: Element): boolean {
  return Array.from(node.querySelectorAll(MATH_WRAPPER)).some(child => docxMathOf(child) !== undefined);
}

/** Keep only MathJax's math metadata through cleanup and the footnote clone. */
export function keepDocxMathAttribute(node: Element, name: string): boolean {
  if (name === "data-mjx-texclass") return node.namespaceURI === MATHML;
  if (name === "data-math") return node.matches(MATH_WRAPPER);
  return name === "data-latex" && node.matches("mjx-math, mjx-container, svg, math") && node.closest(MATH_WRAPPER) !== null;
}

type MathJaxWindow = Window & {
  MathJax?: { tex2mmlPromise?: (source: string, options: { display: boolean }) => Promise<string> };
};

function sourceOf(node: Element, math: Element | null, display: boolean): string | undefined {
  const visual = node.matches("mjx-container") ? node : node.querySelector("mjx-container");
  const source = node.getAttribute("data-math")
    ?? visual?.querySelector(":scope > mjx-math, :scope > svg")?.getAttribute("data-latex")
    ?? visual?.getAttribute("data-latex")
    ?? math?.getAttribute("data-latex");
  if (source != null) return source;
  const annotation = math?.querySelector('semantics > annotation[encoding="application/x-tex"]');
  if (annotation?.textContent != null) return annotation.textContent;
  // Some Obsidian builds leave the literal source in the shell on failure.
  const text = node.children.length === 0 ? node.textContent ?? "" : "";
  const delimiter = display ? "$$" : "$";
  if (text.startsWith(delimiter) && text.endsWith(delimiter) && text.length > 2 * delimiter.length) {
    return text.slice(delimiter.length, -delimiter.length);
  }
  return undefined;
}

export async function prepareDocxMath(roots: readonly HTMLElement[], missingSource: string): Promise<DocxMathResult[]> {
  const results: DocxMathResult[] = [];
  for (const root of roots) {
    const engine = (root.ownerDocument?.defaultView as MathJaxWindow | null)?.MathJax;
    for (const node of Array.from(root.querySelectorAll(MATH_WRAPPER))) {
      if (node.parentElement?.closest(MATH_WRAPPER) || node.closest(SKIP_MATH)) continue;
      let math = node.localName === "math" ? node : node.querySelector("mjx-assistive-mml math, math");
      const display = node.classList.contains("math-block") || node.getAttribute("display") === "true"
        || node.querySelector('mjx-container[display="true"]') !== null || math?.getAttribute("display") === "block";
      const source = sourceOf(node, math, display);
      let conversionError: string | undefined;
      // Use the documented conversion API of the MathJax instance already
      // loaded by Obsidian. Do not re-run formulas with document-level state.
      if (!math && source !== undefined && engine?.tex2mmlPromise
          && !/\\(?:label|tag|(?:eq)?ref|require|[egx]?def|(?:re)?newcommand|renewcommand|let|global|setcounter)\b/u.test(source)) {
        try {
          const xml = await engine.tex2mmlPromise(source, { display });
          math = new DOMParser().parseFromString(xml, "application/xml").documentElement;
        } catch (error) {
          conversionError = error instanceof Error ? error.message : String(error);
        }
      }
      const result = docxMathResult(math, display, source, missingSource);
      if (conversionError) result.reason = conversionError;
      mathByElement.set(node, result);
      results.push(result);
    }
  }
  return results;
}
