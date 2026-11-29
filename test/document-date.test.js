import test from "node:test";
import assert from "node:assert/strict";
import { setLocale, getLocale } from "../src/i18n/index.js";
import {
  TWO_DIGIT_YEAR_PIVOT,
  expandTwoDigitYear,
  formatNaturalDate,
  normalizeDocumentDateInput,
  numericDateOrderForLocale,
  parseFlexibleDate,
  parseNumericDate,
} from "../src/utils/natural-date.js";
import { compareDocumentDates, displayDocumentDate, readDocumentDate } from "../src/utils/document-date.js";
import { normalizeSheetDateFilter, sheetDateMatcher } from "../src/services/sheet-date-filter.js";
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

test("Dates numériques courtes (11-11-26, JJ/MM/AA, JJ-MM-AAAA, sans zéro initial, US et heures)", () => {
  // Régression signalée : 11-11-26 = 11 novembre 2026 (jamais 26 novembre an 11)
  assert.deepEqual(parseFlexibleDate("11-11-26"), parseFlexibleDate("2026-11-11"));
  assert.equal(displayDocumentDate(readDocumentDate("11-11-26"), "fr"), "11 novembre 2026");

  // Tous les formats numériques équivalents pour le 5 septembre 2026
  for (const raw of ["05/09/2026", "5/9/2026", "05/09/26", "5/9/26", "05-09-2026", "5-9-2026", "05-09-26", "5-9-26"]) {
    assert.deepEqual(parseFlexibleDate(raw, "fr-FR"), parseFlexibleDate("2026-09-05"), raw);
    assert.deepEqual(parseFlexibleDate(raw, "en-GB"), parseFlexibleDate("2026-09-05"), raw);
  }

  // Formats américains (MM/JJ/AAAA, MM/JJ/AA, sans zéro initial)
  for (const raw of ["09/05/2026", "9/5/2026", "09/05/26", "9/5/26", "09-05-2026", "9-5-26"]) {
    assert.deepEqual(parseFlexibleDate(raw, "en-US"), parseFlexibleDate("2026-09-05"), raw);
  }
  // Paires non ambiguës reconnues quelle que soit la locale
  assert.deepEqual(parseFlexibleDate("15/09/2026", "en-US"), parseFlexibleDate("2026-09-15"));
  assert.deepEqual(parseFlexibleDate("09/15/2026", "fr-FR"), parseFlexibleDate("2026-09-15"));
  assert.deepEqual(parseFlexibleDate("9/15/26", "fr-FR"), parseFlexibleDate("2026-09-15"));

  // Convention régionale explicite pour les formats ambigus
  assert.equal(numericDateOrderForLocale("fr-FR"), "dmy");
  assert.equal(numericDateOrderForLocale("en-GB"), "dmy");
  assert.equal(numericDateOrderForLocale("en-US"), "mdy");
  assert.deepEqual(parseFlexibleDate("03/04/2026", "fr-FR"), parseFlexibleDate("2026-04-03"));
  assert.deepEqual(parseFlexibleDate("03/04/2026", "en-GB"), parseFlexibleDate("2026-04-03"));
  assert.deepEqual(parseFlexibleDate("03/04/2026", "en-US"), parseFlexibleDate("2026-03-04"));

  // Règle déterministe pour les années sur 2 chiffres : 00-49 -> 2000-2049, 50-99 -> 1950-1999
  assert.equal(TWO_DIGIT_YEAR_PIVOT, 50);
  assert.equal(expandTwoDigitYear(0), 2000);
  assert.equal(expandTwoDigitYear(26), 2026);
  assert.equal(expandTwoDigitYear(49), 2049);
  assert.equal(expandTwoDigitYear(50), 1950);
  assert.equal(expandTwoDigitYear(99), 1999);
  assert.equal(parseFlexibleDate("15/09/00", "fr-FR").year, 2000);
  assert.equal(parseFlexibleDate("15/09/49", "fr-FR").year, 2049);
  assert.equal(parseFlexibleDate("15/09/50", "fr-FR").year, 1950);
  assert.equal(parseFlexibleDate("15/09/99", "fr-FR").year, 1999);

  // Heures facultatives associées
  assert.deepEqual(parseFlexibleDate("11-11-26 09:30", "fr-FR"), parseFlexibleDate("2026-11-11 09:30"));
  assert.deepEqual(parseFlexibleDate("11/11/26T09:30", "fr-FR"), parseFlexibleDate("2026-11-11 09:30"));
  assert.deepEqual(parseFlexibleDate("5/9/26 à 9 h 30", "fr-FR"), parseFlexibleDate("2026-09-05 09:30"));
  assert.deepEqual(parseFlexibleDate("5/9/26 9h30", "fr-FR"), parseFlexibleDate("2026-09-05 09:30"));
  assert.deepEqual(parseFlexibleDate("5/9/26 à 9 h", "fr-FR"), parseFlexibleDate("2026-09-05 09:00"));
  assert.deepEqual(parseFlexibleDate("09/15/26 2:30 PM", "en-US"), parseFlexibleDate("2026-09-15 14:30"));
  assert.deepEqual(parseFlexibleDate("9/15/2026 at 12 AM", "en-US"), parseFlexibleDate("2026-09-15 00:00"));
  assert.deepEqual(parseFlexibleDate("9/15/2026 12 PM", "en-US"), parseFlexibleDate("2026-09-15 12:00"));

  // Cas invalides rejetés
  for (const invalid of [
    "11/11-26", "11-11/26", "29/02/2026", "31/04/2026", "13/13/2026",
    "0/5/2026", "15/09/0000", "11/11/26 24:00", "11/11/26 12:60", "9/15/26 0 AM", "9/15/26 13 PM",
    "11/11/26 xyz",
  ]) {
    assert.equal(parseFlexibleDate(invalid, "fr-FR"), null, invalid);
    assert.equal(parseNumericDate(invalid, "mdy"), null, invalid);
  }
});

test("Dates historiques explicites et ISO existants préservés sans régression", () => {
  const year11Iso = parseFlexibleDate("0011-11-26");
  assert.equal(year11Iso.year, 11);
  assert.equal(year11Iso.month, 11);
  assert.equal(year11Iso.day, 26);

  const year765Iso = parseFlexibleDate("765-03-12");
  assert.equal(year765Iso.year, 765);
  assert.equal(year765Iso.month, 3);
  assert.equal(year765Iso.day, 12);

  const bcIso = parseFlexibleDate("-0044-03-15");
  assert.equal(bcIso.year, -44);
  assert.equal(bcIso.month, 3);
  assert.equal(bcIso.day, 15);

  const naturalYear11 = parseFlexibleDate("26 novembre 11");
  assert.equal(naturalYear11.year, year11Iso.year);
  assert.equal(naturalYear11.month, year11Iso.month);
  assert.equal(naturalYear11.day, year11Iso.day);
  assert.equal(naturalYear11.precision, year11Iso.precision);

  assert.equal(parseFlexibleDate("11-01").year, 11);
  assert.equal(parseFlexibleDate("11-01").precision, "month");
});

test("Normalisation des nouvelles saisies numériques et stabilité au changement de langue", () => {
  assert.equal(normalizeDocumentDateInput("11-11-26", "fr-FR"), "2026-11-11");
  assert.equal(normalizeDocumentDateInput("03/04/2026", "fr-FR"), "2026-04-03");
  assert.equal(normalizeDocumentDateInput("03/04/2026", "en-GB"), "2026-04-03");
  assert.equal(normalizeDocumentDateInput("03/04/2026", "en-US"), "2026-03-04");
  assert.equal(normalizeDocumentDateInput("3/4/26 2:30 PM", "en-US"), "2026-03-04 14:30");
  assert.equal(normalizeDocumentDateInput("5-9-26 à 9 h 30", "fr-FR"), "2026-09-05 09:30");

  // Les formats déjà ISO, naturels, historiques, partiels, approximatifs et invalides restent intacts
  for (const preserved of [
    "2026-09-15", "2026-09-15T09:30", "0011-11-26", "1826", "2026-09",
    "15 septembre 2026", "September 15, 2026 at 9:30 AM", "vers 1879", "15 mars 44 av. J.-C.", "invalide",
  ]) {
    assert.equal(normalizeDocumentDateInput(preserved, "fr-FR"), preserved);
    assert.equal(normalizeDocumentDateInput(preserved, "en-US"), preserved);
  }

  // Une date déjà enregistrée en YAML ne change jamais de valeur lors d'un changement de langue d'interface
  const previous = getLocale();
  try {
    setLocale("fr");
    const storedBefore = readDocumentDate("03/04/2026");
    setLocale("en");
    const storedAfter = readDocumentDate("03/04/2026");
    assert.deepEqual(storedBefore.value, storedAfter.value);
    assert.equal(storedAfter.value.month, 4);
    assert.equal(storedAfter.value.day, 3);
  } finally {
    setLocale(previous);
  }
});

test("Tri et filtres utilisent le moteur partagé pour les dates numériques", () => {
  const rows = [
    "11-11-26 14:00", "15/09/99", "0011-11-26", "11-11-26", "5/9/26", "09/15/2026", "11/11/26 09:30",
  ].map((raw) => readDocumentDate(raw));
  const sorted = rows.slice().sort(compareDocumentDates).map((entry) => entry.raw);
  assert.deepEqual(sorted, [
    "0011-11-26", "15/09/99", "5/9/26", "09/15/2026", "11-11-26", "11/11/26 09:30", "11-11-26 14:00",
  ]);

  // Filtre relatif sur une date numérique courte
  const now = new Date(2026, 10, 11, 10, 0);
  assert.equal(sheetDateMatcher({ kind: "today" }, "fr-FR", now)("11-11-26"), true);
  assert.equal(sheetDateMatcher({ kind: "today" }, "fr-FR", now)("11/11/2026"), true);
  assert.equal(sheetDateMatcher({ kind: "past" }, "fr-FR", now)("0011-11-26"), true);

  // Filtre personnalisé : les bornes numériques ambiguës sont normalisées selon la locale de saisie
  const frFilter = normalizeSheetDateFilter({ kind: "custom", from: "03/04/26", to: "10/04/26" }, "fr-FR");
  assert.deepEqual(frFilter, { kind: "custom", from: "2026-04-03", to: "2026-04-10" });
  const usFilter = normalizeSheetDateFilter({ kind: "custom", from: "03/04/26", to: "03/10/26" }, "en-US");
  assert.deepEqual(usFilter, { kind: "custom", from: "2026-03-04", to: "2026-03-10" });
  assert.equal(sheetDateMatcher(frFilter, "en-US")("2026-04-05"), true);
  assert.equal(sheetDateMatcher(frFilter, "en-US")("2026-03-05"), false);
  assert.equal(sheetDateMatcher(usFilter, "fr-FR")("2026-03-05"), true);
  assert.equal(sheetDateMatcher(usFilter, "fr-FR")("2026-04-05"), false);
});
