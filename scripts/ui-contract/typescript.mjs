import { globSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { declarations } from "./css.mjs";

const member = node => {
  if (ts.isPropertyAccessExpression(node)) return node.name.text;
  if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) return node.argumentExpression.text;
};
const receiver = node => ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node) ? node.expression : undefined;
const callName = node => ts.isIdentifier(node.expression) ? node.expression.text : member(node.expression);
const propertyName = node => node && (ts.isIdentifier(node) || ts.isStringLiteral(node)) ? node.text : undefined;
const DYNAMIC = "⟨dynamic⟩";

function unwrap(node) {
  while (node && (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ||
    ts.isNonNullExpression(node) || ts.isSatisfiesExpression(node))) node = node.expression;
  return node;
}

function reader(checker) {
  function value(input, depth = 0) {
    const node = unwrap(input);
    if (!node || depth > 12) return DYNAMIC;
    if (ts.isStringLiteralLike(node) || ts.isNumericLiteral(node)) return node.text;
    if (node.kind === ts.SyntaxKind.TrueKeyword || node.kind === ts.SyntaxKind.FalseKeyword) return node.getText();
    if (ts.isIdentifier(node)) {
      const decl = checker.getSymbolAtLocation(node)?.valueDeclaration;
      if (decl && ts.isVariableDeclaration(decl) && decl.parent.flags & ts.NodeFlags.Const) return value(decl.initializer, depth + 1);
    }
    if (ts.isTemplateExpression(node)) {
      return node.head.text + node.templateSpans.map(span => value(span.expression, depth + 1) + span.literal.text).join("");
    }
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
      return value(node.left, depth + 1) + value(node.right, depth + 1);
    }
    return DYNAMIC;
  }
  function alternatives(input) {
    const node = unwrap(input);
    return node && ts.isConditionalExpression(node)
      ? [...alternatives(node.whenTrue), ...alternatives(node.whenFalse)] : [value(node)];
  }
  return { value, alternatives };
}

function objectEntries(input) {
  const node = unwrap(input);
  if (!node || !ts.isObjectLiteralExpression(node)) return [];
  return node.properties.flatMap(prop => ts.isPropertyAssignment(prop) ? [[propertyName(prop.name), prop.initializer]]
    : ts.isShorthandPropertyAssignment(prop) ? [[prop.name.text, prop.name]] : []);
}
const option = (node, key) => objectEntries(node).find(([name]) => name === key)?.[1];
const isStyle = node => !!node && member(node) === "style";

function descendants(node, match) {
  return !!node && (match(node) || ts.forEachChild(node, child => descendants(child, match) || undefined) === true);
}

function cleansModal(node) {
  return ts.isCallExpression(node) && ((["empty", "replaceChildren"].includes(member(node.expression)) &&
    !!receiver(node.expression) && member(receiver(node.expression)) === "contentEl") ||
    (member(node.expression) === "onClose" && receiver(node.expression)?.kind === ts.SyntaxKind.SuperKeyword));
}
const scopeName = node => {
  const names = [];
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionLike(parent) || ts.isClassDeclaration(parent)) {
      const name = propertyName(parent.name);
      if (name) names.unshift(name);
    } else if (ts.isVariableDeclaration(parent) && parent.initializer &&
      (ts.isArrowFunction(parent.initializer) || ts.isFunctionExpression(parent.initializer))) {
      const name = propertyName(parent.name);
      if (name) names.unshift(name);
    }
  }
  return names.join(".") || "module";
};

// A submenu is desktop-only and feature-detected. Check both conjuncts on
// the true branch (or right of &&), using AST so unrelated comments/strings
// and unrelated branches cannot satisfy the guard.
function guardedSubmenu(call, target) {
  if (!target) return false;
  const guards = [];
  for (let node = call; node.parent; node = node.parent) {
    const parent = node.parent;
    if ((ts.isIfStatement(parent) && parent.thenStatement === node) ||
        (ts.isConditionalExpression(parent) && parent.whenTrue === node)) guards.push(parent.expression);
    if (ts.isBinaryExpression(parent) && parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken && parent.right === node) guards.push(parent.left);
  }
  const andTerms = node => {
    const term = unwrap(node);
    return ts.isBinaryExpression(term) && term.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken
      ? [...andTerms(term.left), ...andTerms(term.right)] : [term];
  };
  const text = guards.flatMap(andTerms).map(term => term.getText().replace(/\s+/g, ""));
  const object = target.getText().replace(/\s+/g, "");
  return text.includes("!Platform.isMobile") && (text.includes(`typeof${object}.setSubmenu==="function"`) || text.includes(`typeof${object}.setSubmenu==='function'`));
}

export function auditTypeScript(root, reportByFile) {
  const files = globSync("src/**/*.{ts,tsx}", { cwd: root }).map(file => join(root, file));
  const program = ts.createProgram(files, { noResolve: true, noLib: true, types: [], target: ts.ScriptTarget.Latest });
  if (!files.length) throw new Error("No TypeScript source files found");
  const checker = program.getTypeChecker();
  const { value, alternatives } = reader(checker);
  for (const file of program.getSourceFiles()) {
    const path = relative(root, file.fileName).split(sep).join("/");
    const report = (rule, detail, node) => reportByFile(path)(rule, `${scopeName(node)} :: ${detail}`, file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1);
    const styleText = (node, expression) => {
      for (const text of new Set(alternatives(expression))) {
        for (const item of declarations(text)) {
          if (!item.property.includes(DYNAMIC) && !item.value.includes(DYNAMIC)) report("ts-static-style", `${item.property}: ${item.value}`, node);
        }
      }
    };
    const styleValue = (node, prop, expression) => {
      for (const item of new Set(alternatives(expression))) {
        if (item && !item.includes(DYNAMIC)) report("ts-static-style", `${prop}: ${item}`, node);
      }
    };
    const element = new Map();
    const applied = new Map();
    const getSymbol = node => node && ts.isIdentifier(node) ? checker.getSymbolAtLocation(node) : undefined;
    const use = (node, key, payload) => {
      const symbol = getSymbol(node);
      if (!symbol) return;
      if (!applied.has(symbol)) applied.set(symbol, new Map());
      const uses = applied.get(symbol);
      if (!uses.has(key)) uses.set(key, []);
      uses.get(key).push(payload);
    };
    const visit = node => {
      if (ts.isClassDeclaration(node) && node.heritageClauses?.some(clause =>
        clause.token === ts.SyntaxKind.ExtendsKeyword && clause.types.some(type => type.expression.getText() === "Modal"))) {
        const close = node.members.find(method => ts.isMethodDeclaration(method) && propertyName(method.name) === "onClose");
        if (!descendants(close?.body, cleansModal)) report("ts-modal-cleanup", node.name?.text ?? "Modal", node);
      }
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) {
        const prop = member(node.left);
        if (isStyle(receiver(node.left))) {
          if (prop === "cssText") styleText(node, node.right);
          else if (prop) styleValue(node, prop, node.right);
        }
        if (prop === "title" || prop === "type") use(receiver(node.left), prop, value(node.right));
        if (prop === "className") use(receiver(node.left), "class", value(node.right));
      }
      if (ts.isPropertyAssignment(node) && propertyName(node.name) === "style" &&
          ts.isObjectLiteralExpression(node.parent) && ts.isPropertyAssignment(node.parent.parent) &&
          propertyName(node.parent.parent.name) === "attr") styleText(node, node.initializer);
      if (ts.isCallExpression(node)) {
        const name = callName(node);
        const target = receiver(node.expression);
        const [first, second, ...rest] = node.arguments;
        if (["setAttr", "setAttribute"].includes(name)) {
          const attr = value(first).toLowerCase();
          if (attr === "style") styleText(node, second);
          use(target, attr, value(second));
        }
        if (name === "setProperty" && isStyle(target)) styleValue(node, value(first), second);
        if (name === "setCssProps" || (name === "assign" && target?.getText() === "Object" && isStyle(first))) {
          const objects = name === "assign" ? [second, ...rest] : [first];
          for (const object of objects) for (const [prop, expression] of objectEntries(object)) styleValue(node, prop, expression);
        }
        if (name === "setIcon" || name === "setTooltip") use(first, name, value(second));
        if (name === "addClass") for (const arg of node.arguments) use(target, "class", value(arg));
        if (name === "add" && target && member(target) === "classList") {
          for (const arg of node.arguments) use(receiver(target), "class", value(arg));
        }
        if (name === "setSubmenu" && !guardedSubmenu(node, target)) report("ts-unguarded-submenu", target?.getText() ?? "setSubmenu", node);
        if (["createEl", "createDiv", "createSpan", "createElement"].includes(name)) {
          const opts = name === "createEl" ? second : first;
          const tag = ["createEl", "createElement"].includes(name) ? value(first) : name === "createDiv" ? "div" : "span";
          const classes = value(option(opts, "cls"));
          const attrs = option(opts, "attr");
          const symbol = ts.isVariableDeclaration(node.parent) ? getSymbol(node.parent.name) : undefined;
          if (symbol || /(?:clickable-icon|feuillets-back-btn)/.test(classes)) element.set(symbol ?? node, { node, tag, classes, attrs, opts });
          const label = value(option(opts, "text"));
          if (/^[▸▾‹›]$/.test(label.trim())) report("ts-chevron-glyph", label, node);
        }
        if (name === "setIcon" && value(second) === "ellipsis") report("ts-more-icon", "ellipsis", node);
        if (["setText", "setIcon"].includes(name)) {
          const glyph = value(name === "setText" ? first : second).trim();
          if (/^[▸▾‹›]$/.test(glyph)) report("ts-chevron-glyph", glyph, node);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
    for (const [symbol, { node, tag, classes, attrs, opts }] of element) {
      const uses = applied.get(symbol) ?? new Map();
      const allClasses = [classes, ...(uses.get("class") ?? [])].join(" ").split(/\s+/);
      const knownClasses = allClasses.filter(cls => !cls.includes(DYNAMIC)).sort();
      if (knownClasses.includes("clickable-icon")) {
        const detail = knownClasses.join(" ");
        if (tag !== "button") report("ts-icon-button-element", `${detail}: ${tag}`, node);
        if (![value(option(opts, "type")), value(option(attrs, "type")), ...(uses.get("type") ?? [])].includes("button")) report("ts-icon-button-type", detail, node);
        if (!option(attrs, "aria-label") && !uses.has("aria-label")) report("ts-icon-button-label", detail, node);
        if (!uses.has("setTooltip")) report("ts-icon-button-tooltip", detail, node);
        if (!uses.has("setIcon")) report("ts-icon-button-icon", detail, node);
      }
      if (uses.has("setTooltip") && (option(attrs, "title") || uses.has("title"))) report("ts-duplicate-tooltip", knownClasses.join(" ") || tag, node);
    }
  }
}
