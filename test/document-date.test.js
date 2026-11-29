import test from "node:test";
import assert from "node:assert/strict";
import { setLocale, getLocale } from "../src/i18n/index.js";
import { formatNaturalDate, parseFlexibleDate } from "../src/utils/natural-date.js";
import { compareDocumentDates, displayDocumentDate, readDocumentDate } from "../src/utils/document-date.js";
import { sheetDateMatcher } from "../src/services/sheet-date-filter.js";
import { bindProjectSheetFilters, normalizeSheetFilters } from "../src/services/sheet-filters.js";

test("Dates naturelles françaises, anglaises et ISO partagent la même valeur", () => {
  const equivalent = [
    "15 septembre 2026 à 9 h 30", "15 September 2026 at 09:30",
    "15th of Sept. 2026 at 9:30 a.m.", "September 15, 2026 at 9:30 AM",
    "2026-09-15 09:30", "2026-09-15T09:30",
  ];
  for (const value of equivalent) assert.deepEqual(parseFlexibleDate(value), parseFlexibleDate(equivalent[0]));
  for (const [value, year, precision] of [
    ["44 av. J.-C.", -44, "year"], ["circa March 15, 44 BCE", -44, "day"],
    ["around 44 B.C.", -44, "year"], ["1 January AD 1", 1, "day"],
    ["September 2026", 2026, "month"], ["1826", 1826, "year"],
  ]) {
    const parsed = parseFlexibleDate(value);
    assert.equal(parsed.year, year);
    assert.equal(parsed.precision, precision);
  }
  assert.equal(parseFlexibleDate("c. 44 BCE").approx, true);
  assert.ok(parseFlexibleDate("29 February 2000"));
  assert.ok(parseFlexibleDate("29 février 44 av. J.-C."));
  assert.equal(parseFlexibleDate("February 29, 1900"), null);
  assert.equal(parseFlexibleDate("April 31, 2026"), null);
  for (const invalid of ["0 BCE", "0 AD", "15 September 2026 at 0 AM", "September 15, 2026 at 13 PM", "2026-09-15T24:01"]) {
    assert.equal(parseFlexibleDate(invalid), null, invalid);
  }
});

test("L’affichage suit la langue active, y compris dans un corpus mixte", () => {
  const previous = getLocale();
  const values = ["15 septembre 2026 à 9 h", "September 15, 2026 at 9 AM", "2026-09-15T09:00"];
  try {
    setLocale("fr");
    assert.deepEqual(values.map(raw => displayDocumentDate(readDocumentDate(raw), getLocale())), Array(3).fill("15 septembre 2026 à 9 h"));
    setLocale("en");
    const british = "15 September 2026 at 09:00";
    const american = "September 15, 2026 at 9:00 AM";
    assert.equal(formatNaturalDate(parseFlexibleDate(values[0]), "en-GB"), british);
    assert.equal(formatNaturalDate(parseFlexibleDate(values[0]), "en-US"), american);
    const localized = values.map(raw => displayDocumentDate(readDocumentDate(raw), getLocale()));
    assert.ok(localized.every(value => value === localized[0] && [british, american].includes(value)));
    assert.equal(readDocumentDate(values[0]).raw, values[0]);
  } finally {
    setLocale(previous);
  }
});

test("Le tri conserve la précision, distingue minuit et reste stable", () => {
  const rows = [
    "unknown", "2026-09-15T09:45", "15 September 2026 at 12 AM", "2026-09-15",
    "15 septembre 2026 à 9 h 30", "September 15, 2026 at 9:30 AM",
    "September 2026", "2026", "", "44 BC", "1 AD",
  ].map(readDocumentDate);
  assert.deepEqual(rows.slice().sort(compareDocumentDates).map(row => rows.indexOf(row)), [9, 10, 7, 6, 3, 2, 4, 5, 1, 8, 0]);
  assert.deepEqual(rows.slice().sort((a,b) => compareDocumentDates(a,b,"desc")).map(row => rows.indexOf(row)), [1, 4, 5, 2, 3, 6, 7, 10, 9, 8, 0]);
  assert.notEqual(parseFlexibleDate("15 September 2026 at 12 AM").hour, parseFlexibleDate("2026-09-15").hour);
  assert.equal(parseFlexibleDate("15 September 2026 at 12 PM").hour, 12);
});

test("Les filtres relatifs se recalculent du jour à l’année et selon la région", () => {
  const date = new Date(2026, 11, 31, 23, 59);
  const match = (kind, language = "fr-FR", now = date) => sheetDateMatcher({ kind }, language, now);
  assert.equal(match("today")("31 décembre 2026"), true);
  assert.equal(match("today")("December 2026"), false);
  assert.equal(match("yesterday")("2026-12-30"), true);
  assert.equal(match("tomorrow")("January 1, 2027"), true);
  assert.equal(match("thisMonth")("2026"), true);
  assert.equal(match("thisMonth")("2027-01-01"), false);
  const january = new Date(2027, 0, 1, 0, 1);
  assert.equal(match("today", "fr-FR", january)("2026-12-31"), false);
  assert.equal(match("today", "fr-FR", january)("2027-01-01"), true);
  assert.equal(match("thisWeek", "en-GB")("2027-01-03"), true);
  assert.equal(match("thisWeek", "en-US")("2027-01-03"), false);
  assert.equal(match("nextWeek", "en-US")("2027-01-03"), true);
  assert.equal(match("past")("2026"), false);
  assert.equal(match("past")("2026-11"), true);
  assert.equal(match("upcoming")("2027"), true);
});

test("Une période historique retient les précisions qui la recoupent", () => {
  const matches = sheetDateMatcher({ kind: "custom", from: "15 mars 44 av. J.-C.", to: "March 18, 44 BCE" }, "en-GB");
  for (const raw of ["44 BC", "March 44 BCE", "circa 16 March 44 BC"]) assert.equal(matches(raw), true, raw);
  for (const raw of ["April 44 BCE", "43 BC", "14 mars 44 av. J.-C.", ""]) assert.equal(matches(raw), false, raw);
  assert.equal(sheetDateMatcher({ kind: "missing" }, "fr")(null), true);
  assert.equal(sheetDateMatcher({ kind: "missing" }, "fr")("invalid"), false);
  assert.equal(sheetDateMatcher({ kind: "invalid" }, "fr")("invalid"), true);
});

test("Un filtre enregistré conserve le critère relatif et son statut par projet", async () => {
  const settings = { projectMeta: {} };
  const a = bindProjectSheetFilters(settings, () => "A", "board", async () => {});
  const b = bindProjectSheetFilters(settings, () => "B", "board", async () => {});
  await a.update({ date: { kind: "thisWeek" }, status: "draft" });
  await a.save([{ name: "Brouillons", criteria: a.read().active }]);
  assert.deepEqual(a.read().saved[0].criteria.date, { kind: "thisWeek" });
  assert.equal(a.read().saved[0].criteria.status, "draft");
  assert.equal(b.read().active.date, undefined);
  const legacy = normalizeSheetFilters("board", { status: "draft" });
  assert.equal(Object.hasOwn(legacy, "date"), false);
  await a.update({ ...legacy, date: undefined });
  assert.equal(a.read().active.date, undefined);
  assert.equal(a.read().saved[0].criteria.date.kind, "thisWeek");
});
