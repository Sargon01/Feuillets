import test from "node:test";
import assert from "node:assert/strict";
import { parseFlexibleDate, parseNaturalDate, formatDocumentDate, normalizeDocumentDateInput } from "../src/utils/natural-date.js";

test("dates naturelles dans les six langues", () => {
  for (const [input, locale] of [
    ["15 mars 2026", "fr"], ["15 March 2026", "en"],
    ["15 de marzo de 2026", "es"], ["15. März 2026", "de"],
    ["15 de março de 2026", "pt-br"], ["15 Mart 2026", "tr"],
  ]) {
    const date = parseNaturalDate(input);
    assert.ok(date, input);
    assert.equal(date.year, 2026);
    assert.equal(date.month, 3);
    assert.equal(date.day, 15);
    assert.equal(date.precision, "day");
    const rendered = formatDocumentDate(date, locale, "long");
    assert.deepEqual(parseNaturalDate(rendered), date, rendered);
  }
});

test("années historiques approximatives et marqueurs turcs", () => {
  for (const input of ["hacia 44 a. C.", "um 44 v. Chr.", "cerca de 44 a.C.", "yaklaşık MÖ 44", "YAKLAŞIK MÖ 44"]) {
    const date = parseNaturalDate(input);
    assert.equal(date?.year, -44, input);
    assert.equal(date?.approx, true);
    assert.equal(date?.precision, "year");
  }
  assert.equal(parseNaturalDate("MS 44")?.era, "AD");
  for (const locale of ["es", "de", "pt-br", "tr"]) {
    const date = parseNaturalDate("yaklaşık MÖ 44");
    assert.deepEqual(parseNaturalDate(formatDocumentDate(date, locale, "long")), date);
  }
});

test("dates partielles et heures", () => {
  for (const input of ["marzo de 2026", "März 2026", "março de 2026", "MART 2026"]) {
    assert.equal(parseNaturalDate(input)?.precision, "month", input);
  }
  for (const input of ["15 de marzo de 2026 a las 14:30", "15. März 2026 um 14:30", "15 de março de 2026 às 14:30", "15 Mart 2026 saat 14:30"]) {
    assert.equal(parseNaturalDate(input)?.hour, 14, input);
    assert.equal(parseNaturalDate(input)?.minute, 30, input);
  }
});

test("dates numériques, erreurs et changement de langue", () => {
  for (const locale of ["de", "tr"]) {
    assert.equal(normalizeDocumentDateInput("15.03.2026", locale), "2026-03-15");
    assert.equal(normalizeDocumentDateInput("03.2026", locale), "2026-03");
    assert.equal(parseFlexibleDate("03.2026", locale)?.precision, "month");
    assert.equal(formatDocumentDate(parseFlexibleDate("2026-03-15"), locale, "short"), "15.03.26");
  }
  for (const input of ["31.02.2026", "15.13.2026", "15 Mart 0000", "yaklaşık MÖ 0", "15. März 2026 um 25:00"]) {
    assert.equal(parseFlexibleDate(input), null, input);
  }
  const normalized = normalizeDocumentDateInput("03.04.2026", "de");
  assert.equal(normalized, "2026-04-03");
  assert.equal(parseFlexibleDate(normalized, "en-US")?.month, 4);
});
