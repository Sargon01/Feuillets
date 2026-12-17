import { deepStrictEqual } from "node:assert/strict";

export function inventory(findings) {
  const result = {};
  for (const { rule, path, detail, magnitude = 1 } of findings) {
    const group = result[rule] ??= {};
    const key = `${path} :: ${detail}`;
    group[key] = (group[key] ?? 0) + magnitude;
  }
  return Object.fromEntries(Object.keys(result).sort().map(rule => [rule,
    Object.fromEntries(Object.keys(result[rule]).sort().map(key => [key, result[rule][key]]))]));
}

export function excess(actual, baseline) {
  return Object.entries(actual).flatMap(([rule, group]) => Object.entries(group).flatMap(([key, count]) => {
    const difference = count - (baseline[rule]?.[key] ?? 0);
    return difference > 0 ? [{ rule, key, difference }] : [];
  }));
}

export function assertWithinBaseline(actual, baseline) {
  deepStrictEqual(excess(actual, baseline), [], "New violations or higher occurrence counts");
}
