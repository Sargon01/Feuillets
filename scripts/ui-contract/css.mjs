// Walk the source, preserving repeated declarations that CSSOM discards.
// A token includes quoted strings, comments and escapes so delimiters in
// url(), attribute selectors and functional pseudo-classes stay intact.
const tokens = /\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\\[\s\S]|[()[\]{},;:]/g;
const scopeClass = /\.(?:feuillets-|cm-)[\w-]+/;

function split(source, delimiters) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (const { 0: token, index } of source.matchAll(tokens)) {
    if (token === "(" || token === "[") depth++;
    if (token === ")" || token === "]") depth--;
    if (depth || !delimiters.includes(token)) continue;
    parts.push({ text: source.slice(start, index), index: start, end: token });
    start = index + 1;
  }
  parts.push({ text: source.slice(start), index: start, end: "" });
  return parts;
}

const withoutComments = source => source.replace(/\/\*[\s\S]*?\*\/|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/g,
  match => match.startsWith("/*") ? match.replace(/[^\n]/g, " ") : match);
const normalize = source => source.trim().replace(/"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'|\s*[>,+~]\s*|\s+/g,
  match => /^['"]/.test(match) ? match : match.trim() || " ");

// Reduce functional selectors to a marker only when every positive branch
// is scoped. A class inside :not(), :has() or attribute text cannot scope
// the outer selector. Dot/hash text in strings has no specificity.
function hasScope(selector) {
  // A sibling of the only Feuillets element can lie outside the plugin.
  // An earlier ancestor, as in `.feuillets-root .row + .row`, still scopes it.
  const compounds = normalize(selector).match(/[^\s>+~]+|[\s>+~]+/g) ?? [];
  return compounds.some((compound, index) => scopeClass.test(compound) && !/^[+~]/.test(compounds[index + 1] ?? ""));
}

function selectorFacts(selector) {
  let current = "";
  let id = false;
  const groups = [];
  let attribute = false;
  let offset = 0;
  for (const { 0: token, index } of selector.matchAll(tokens)) {
    if (!attribute) current += selector.slice(offset, index);
    offset = index + token.length;
    if (token === "[") attribute = true;
    if (token === "]") { attribute = false; continue; }
    if (attribute) continue;
    if (token === "(") {
      const name = current.match(/:([\w-]+)$/)?.[1];
      groups.push({ prefix: current, name });
      current = "";
    } else if (token === ")" && groups.length) {
      const { prefix, name } = groups.pop();
      id ||= /#[\w-]+/.test(current);
      current = prefix + (["is", "where"].includes(name) && current.split(",").every(hasScope) ? ".feuillets-scope" : "");
    } else if (token === "," || token === ":") current += token;
  }
  current += selector.slice(offset);
  return { scoped: hasScope(current), id: id || /#[\w-]+/.test(current) };
}

export function declarations(source) {
  return split(withoutComments(source), ";").flatMap(({ text, index }) => {
    const [property, value] = split(text, ":");
    if (!value || !/^(?:--)?[\w-]+$/.test(property.text.trim())) return [];
    return [{ property: property.text.trim(), value: text.slice(value.index).trim(), index: index + text.search(/\S/) }];
  });
}

export function auditCss(input, report) {
  const source = withoutComments(input);
  const seen = new Map();
  const stack = [];
  for (const { text, index, end } of split(source, "{};")) {
    const fragment = text.trim();
    const line = () => source.slice(0, index + text.search(/\S|$/)).split("\n").length;
    if (end === "{") {
      stack.push({ fragment, declarations: [], line });
      continue;
    }
    if (end !== "}") {
      if (!stack.length && /^@import\b/i.test(fragment)) report("css-unscoped", fragment, line());
      if (stack.length) stack.at(-1).declarations.push(text);
      continue;
    }
    const block = stack.pop();
    if (!block) throw new Error("Unmatched CSS closing brace");
    const layers = stack.map(parent => normalize(parent.fragment));
    if (block.fragment.startsWith("@") || layers.some(layer => /^@(?:-\w+-)?keyframes\b/i.test(layer))) continue;
    const parents = stack.filter(parent => !parent.fragment.startsWith("@"));
    const scope = layers.filter(layer => layer.startsWith("@")).join(" > ");
    const props = declarations([...block.declarations, text].join(";"));
    // Nested rules are visited independently. Inherit scope only when every
    // selector branch of one enclosing style rule is scoped.
    const parentScoped = parents.some(parent => split(parent.fragment, ",").every(({ text }) => selectorFacts(text).scoped));
    for (const { text: part } of split(block.fragment, ",")) {
      const selector = normalize(part);
      const qualified = [...parents.map(parent => normalize(parent.fragment)), selector].join(" & ");
      const key = scope ? `${scope} :: ${qualified}` : qualified;
      const facts = selectorFacts(selector);
      if (!facts.scoped && !parentScoped) report("css-unscoped", key, block.line());
      if (facts.id) report("css-id", key, block.line());
      const previous = seen.get(key);
      if (previous) report("css-duplicate-selector", key, block.line());
      const all = previous ?? new Map();
      seen.set(key, all);
      const local = new Set();
      for (const { property, value } of props) {
        const normalizedProperty = property.startsWith("--") ? property : property.toLowerCase();
        const normalizedValue = normalize(value);
        if (/!\s*important$/i.test(value)) report("css-important", `${key} { ${normalizedProperty}: ${normalizedValue} }`, block.line());
        if (local.has(normalizedProperty)) report("css-duplicate-property", `${key} { ${normalizedProperty}: ${normalizedValue} }`, block.line());
        local.add(normalizedProperty);
        const values = all.get(normalizedProperty) ?? new Set();
        if (values.size && !values.has(normalizedValue)) {
          report("css-conflicting-property", `${key} { ${normalizedProperty}: ${[...values, normalizedValue].sort().join(" ↔ ")} }`, block.line());
        }
        values.add(normalizedValue);
        all.set(normalizedProperty, values);
        if (normalizedProperty === "opacity" && Number(normalizedValue.replace(/\s*!\s*important$/i, "")) <= 0.25 &&
          /\.feuillets-(?:sidebar-edition-actions|sidebar-tab-bar|header|board-bar)(?![\w-])/.test(selector) &&
          !/:(?:hover|focus(?:-visible|-within)?|disabled)\b|\[(?:disabled|aria-disabled)/.test(selector)) {
          report("css-action-opacity", `${key} { opacity: ${normalizedValue} }`, block.line());
        }
      }
    }
  }
  if (stack.length) throw new Error("Unclosed CSS block");
}
