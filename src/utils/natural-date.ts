/**
 * Moteur pur des dates historiques, naturelles et ISO. La lecture essaie
 * toutes les grammaires indépendamment de la langue d’affichage.
 *
 * Convention interne pour les années avant J.-C. : négation NAÏVE, sans
 * décalage astronomique (« 44 av. J.-C. » vaut simplement l'année -44) —
 * la même convention déjà utilisée ailleurs dans le plugin (voir
 * entity-states.ts et l'ancien parseStoryDate). L'année 0 est TOUJOURS
 * rejetée (`null`), qu'elle soit écrite `0`, `0 av. J.-C.`, `0 apr. J.-C.`
 * ou `-0000` — elle n'existe pas dans l'écriture historique usuelle et ne
 * doit donc jamais être acceptée comme une date valide, ni affichée, ni
 * comparée.
 */

export type DatePrecision = "year" | "month" | "day";
export type DateEra = "BC" | "AD" | null;
export type DateDisplayFormat = "long" | "short" | "iso";

export function normalizeDateDisplayFormat(value: unknown): DateDisplayFormat {
  return value === "short" || value === "iso" ? value : "long";
}

export interface NaturalDate {
  /** Année interne signée — voir la convention naïve ci-dessus. Jamais 0. */
  year: number;
  /** 1-12, vaut 1 par défaut si la précision ne descend pas au mois. */
  month: number;
  /** 1-31, vaut 1 par défaut si la précision ne descend pas au jour. */
  day: number;
  precision: DatePrecision;
  /** `"BC"`/`"AD"` seulement quand l'ère est EXPLICITE dans le texte
   * source (« av. J.-C. », « apr. J.-C. ») — sert à l'affichage, jamais
   * à la comparaison (qui ne regarde que `year`, déjà signé). */
  era: DateEra;
  /** Vrai pour une date précédée de « vers » — approximative, ne doit
   * jamais déclencher une alerte chronologique stricte injustifiée côté
   * appelant. Aucun système d'alerte n'exploite ce flag pour l'instant :
   * c'est un simple indicateur d'affichage, à disposition d'un futur
   * appelant qui voudrait assouplir son propre seuil. */
  approx: boolean;
  /** Une heure absente reste distincte de minuit. */
  hour?: number;
  minute?: number;
}

const GRAMMARS = {
  fr: {
    months: ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"],
    approximate: /^vers\s+/,
    bc: /\s+(?:av\.?\s*j\.?-?\s*c\.?|avant\s+j\.?-?\s*c\.?)$/,
    ad: /\s+(?:apr?\.?\s*j\.?-?\s*c\.?|apres\s+j\.?-?\s*c\.?)$/,
    time: /\s+a\s+(?<hour>\d{1,2})(?:\s*h\s*(?<minute>\d{1,2})?|:(?<clockMinute>\d{1,2}))$/,
    dayFirst: /^(\d{1,2})(?:er)?\s+([a-z]+)\s+(\d{1,4})$/,
    monthFirst: null,
    abbreviated: false,
  },
  en: {
    months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
    approximate: /^(?:(?:circa|about|around|approximately|approx\.?|c\.)\s+|c\.\s*)/,
    bc: /\s+b\.?\s*c\.?(?:\s*e\.?)?$/,
    ad: /\s+(?:a\.?\s*d\.?|c\.?\s*e\.?)$/,
    time: /\s+(?:at\s+)?(?<hour>\d{1,2})(?::(?<minute>\d{1,2})\s*(?<ampm>[ap]\.?m\.?)?|\s*(?<hourAmPm>[ap]\.?m\.?))$/,
    dayFirst: /^(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]+)\.?[,]?\s+(\d{1,4})$/,
    monthFirst: /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{1,4})$/,
    abbreviated: true,
  },
  es: {
    months: ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"],
    approximate: /^(?:hacia|aproximadamente|circa)\s+/,
    bc: /\s+a\.?\s*c\.?$/, ad: /\s+d\.?\s*c\.?$/,
    time: /\s+(?:a\s+las?\s+)?(?<hour>\d{1,2}):(?<minute>\d{2})$/,
    dayFirst: /^(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{1,4})$/,
    monthFirst: null, abbreviated: false,
  },
  de: {
    months: ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"],
    approximate: /^(?:um|etwa|circa|ca\.?)\s+/,
    bc: /\s+v\.?\s*chr\.?$/, ad: /\s+n\.?\s*chr\.?$/,
    time: /\s+(?:um\s+)?(?<hour>\d{1,2}):(?<minute>\d{2})(?:\s*uhr)?$/,
    dayFirst: /^(\d{1,2})\.\s+([a-z]+)\s+(\d{1,4})$/,
    monthFirst: null, abbreviated: false,
  },
  pt: {
    months: ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"],
    approximate: /^(?:cerca\s+de|aproximadamente|por\s+volta\s+de)\s+/,
    bc: /\s+a\.?\s*c\.?$/, ad: /\s+d\.?\s*c\.?$/,
    time: /\s+(?:as?\s+)?(?<hour>\d{1,2})(?::(?<minute>\d{2})|\s*h\s*(?<clockMinute>\d{1,2})?)$/,
    dayFirst: /^(\d{1,2})\s+de\s+([a-z]+)\s+de\s+(\d{1,4})$/,
    monthFirst: null, abbreviated: false,
  },
  tr: {
    months: ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"],
    approximate: /^(?:yaklasik|takriben)\s+/,
    bc: /\s+m\.?\s*o\.?$/, ad: /\s+m\.?\s*s\.?$/,
    time: /\s+(?:saat\s+)?(?<hour>\d{1,2}):(?<minute>\d{2})$/,
    dayFirst: /^(\d{1,2})\s+([a-z]+)\s+(\d{1,4})$/,
    monthFirst: null, abbreviated: false,
  },
};

function foldLower(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ı/g, "i");
}

export function dateLocale(language: string, preferences: readonly string[] = typeof navigator === "undefined" ? [] : navigator.languages): string {
  const base = language.split("-")[0];
  if (language.includes("-")) return language;
  return preferences.find((locale) => locale.startsWith(base + "-")) ?? ({ fr: "fr-FR", en: "en-GB", es: "es-ES", de: "de-DE", pt: "pt-BR", tr: "tr-TR" }[base] ?? "en-GB");
}

export type NumericDateOrder = "dmy" | "mdy";

/**
 * Règle déterministe de résolution des années sur 2 chiffres dans les formats
 * numériques courts (`JJ/MM/AA`, `JJ-MM-AA`, `MM/JJ/AA`, `MM-JJ/AA`) :
 * - `00` à `49` → `2000` à `2049`
 * - `50` à `99` → `1950` à `1999`
 *
 * Indépendante de la date courante du système afin que le parsing demeure
 * strictement déterministe dans le temps. Pour une année historique explicite
 * (ex. an 11 ou an 26), utiliser un format ISO à année explicite (`0011-11-26`),
 * une date naturelle avec mois nommé (`26 novembre 11`) ou une ère explicite.
 */
export const TWO_DIGIT_YEAR_PIVOT = 50;

export function expandTwoDigitYear(yy: number): number {
  return yy < TWO_DIGIT_YEAR_PIVOT ? 2000 + yy : 1900 + yy;
}

export function numericDateOrderForLocale(locale: string): NumericDateOrder {
  return /^en-(?:US|PH)(?:-|$)/i.test(dateLocale(locale)) ? "mdy" : "dmy";
}

function isLeapYear(year: number): boolean {
  const y = Math.abs(year);
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Nombre de jours du mois — `year` peut être négatif (avant J.-C.),
 * le calcul bissextile retombe alors sur sa valeur absolue (approximation
 * assumée : aucun besoin exprimé de calendrier proleptique exact ici). */
export function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1] ?? 31;
}

/** Heure/minute valides (0-23 / 0-59) — au-delà, la date ENTIÈRE est
 * rejetée (`null`), jamais silencieusement tronquée ou ignorée : une heure
 * mal formée est le signe d'une saisie erronée, pas d'un champ facultatif
 * à laisser de côté. */
function isValidTime(hour: number, minute: number): boolean {
  return Number.isInteger(hour) && hour >= 0 && hour <= 23
    && Number.isInteger(minute) && minute >= 0 && minute <= 59;
}

/**
 * Analyse une date au format ISO déjà compatible : `YYYY`, `YYYY-MM`,
 * `YYYY-MM-DD`, année sur 1 à 4 chiffres, optionnellement précédée d'un
 * `-` (ancienne convention avant J.-C., compatible avec les fichiers déjà
 * créés) — et, à la précision jour uniquement, une heure optionnelle au
 * format `YYYY-MM-DD HH:MM` ou `YYYY-MM-DDTHH:MM` (ancien usage préservé).
 * Rejette tout mois/jour/heure/minute hors bornes calendaires, ainsi que
 * l'année 0. `null` dans tous ces cas — l'appelant retombe alors sur
 * parseNaturalDate(). SEUL parseur ISO du plugin (voir parseStoryDate,
 * utils/core.ts, qui délègue ici plutôt que de revalider indépendamment).
 */
export function parseIsoDate(raw: string | undefined | null): NaturalDate | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const m = /^(-?\d{1,4})(?:-(\d{1,2})(?:-(\d{1,2})(?:[ T](\d{1,2}):(\d{1,2}))?)?)?$/.exec(trimmed);
  if (!m) return null;

  const year = parseInt(m[1], 10);
  if (year === 0) return null; // jamais d'année 0, ISO compris (ex. "-0000").
  const era: DateEra = year < 0 ? "BC" : null;

  if (!m[2]) return { year, month: 1, day: 1, precision: "year", era, approx: false };
  const month = parseInt(m[2], 10);
  if (month < 1 || month > 12) return null;

  if (!m[3]) return { year, month, day: 1, precision: "month", era, approx: false };
  // Une saisie à 3 composantes `XX-YY-ZZ` avec une première composante positive
  // de 1 ou 2 chiffres (ex. `11-11-26`, `5-9-26`) relève d'une date numérique
  // régionale `JJ-MM-AA`/`MM-JJ-AA`, pas d'une année historique ISO. Les dates
  // historiques en ISO restent accessibles avec une année explicite à 3 ou 4
  // chiffres (`0011-11-26`, `765-03-12`) ou négative (`-44-03-15`).
  if (!m[1].startsWith("-") && m[1].length < 3) return null;
  const day = parseInt(m[3], 10);
  if (day < 1 || day > daysInMonth(year, month)) return null;

  if (!m[4]) return { year, month, day, precision: "day", era, approx: false };
  const hour = parseInt(m[4], 10);
  const minute = parseInt(m[5], 10);
  if (!isValidTime(hour, minute)) return null;

  return { year, month, day, precision: "day", era, approx: false, hour, minute };
}

function parseOptionalNumericTime(rest: string): { hour: number; minute: number } | null {
  const s = foldLower(rest);
  let hour: number;
  let minute: number;
  let ampm: string | undefined;

  const isoT = /^t(\d{1,2}):(\d{2})$/.exec(s);
  const clock = !isoT ? /^\s+(?:(?:a|at)\s+)?(\d{1,2}):(\d{2})(?:\s*([ap]\.?m\.?))?$/.exec(s) : null;
  const frenchHour = !isoT && !clock ? /^\s+(?:a\s+)?(\d{1,2})\s*h(?:\s*(\d{1,2}))?$/.exec(s) : null;
  const englishHour = !isoT && !clock && !frenchHour ? /^\s+(?:at\s+)?(\d{1,2})\s*([ap]\.?m\.?)$/.exec(s) : null;

  if (isoT) {
    hour = parseInt(isoT[1], 10);
    minute = parseInt(isoT[2], 10);
  } else if (clock) {
    hour = parseInt(clock[1], 10);
    minute = parseInt(clock[2], 10);
    ampm = clock[3];
  } else if (frenchHour) {
    hour = parseInt(frenchHour[1], 10);
    minute = frenchHour[2] ? parseInt(frenchHour[2], 10) : 0;
  } else if (englishHour) {
    hour = parseInt(englishHour[1], 10);
    minute = 0;
    ampm = englishHour[2];
  } else {
    return null;
  }

  if (ampm) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (ampm.startsWith("p") ? 12 : 0);
  }
  return isValidTime(hour, minute) ? { hour, minute } : null;
}

/**
 * Analyse une date numérique courte (`JJ/MM/AAAA`, `JJ/MM/AA`, `JJ-MM-AAAA`,
 * `JJ-MM-AA`, ainsi que les équivalents américains `MM/JJ/AAAA`, `MM/JJ/AA`,
 * `MM-JJ-AAAA`, `MM-JJ-AA`, avec ou sans zéro initial et heure facultative).
 *
 * - Les séparateurs doivent être cohérents (`/` ou `-`, jamais mélangés).
 * - Pour les paires ambiguës (`a <= 12` et `b <= 12`), `order` (`"dmy"` en
 *   français/anglais britannique, `"mdy"` en anglais américain) tranche
 *   explicitement ; pour les paires non ambiguës (un seul nombre > 12), la
 *   position du jour est déduite sans ambiguïté.
 * - Les années sur 2 chiffres suivent `expandTwoDigitYear` (00–49 → 2000–2049,
 *   50–99 → 1950–1999). L'année 0 (`0000`) est toujours rejetée.
 * - N'utilise jamais `Date.parse()`.
 */
export function parseNumericDate(
  raw: string | undefined | null,
  order: NumericDateOrder = "dmy",
): NaturalDate | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().replace(/[–‑]/g, "-");
  if (!trimmed) return null;

  const partial = /^(\d{1,2})\.(\d{4})$/.exec(trimmed);
  if (partial) {
    const month = Number(partial[1]);
    const year = Number(partial[2]);
    return month >= 1 && month <= 12 && year > 0
      ? { year, month, day: 1, precision: "month", era: null, approx: false }
      : null;
  }

  const m = /^(\d{1,2})([/.-])(\d{1,2})\2(\d{4}|\d{2})(?!\d)/.exec(trimmed);
  if (!m) return null;

  const first = parseInt(m[1], 10);
  const second = parseInt(m[3], 10);
  const yearToken = m[4];
  const year = yearToken.length === 2 ? expandTwoDigitYear(parseInt(yearToken, 10)) : parseInt(yearToken, 10);
  if (year === 0 || first < 1 || second < 1) return null;

  let day: number;
  let month: number;
  if (first <= 12 && second <= 12) {
    if (order === "mdy") {
      month = first;
      day = second;
    } else {
      day = first;
      month = second;
    }
  } else if (first > 12 && second <= 12) {
    day = first;
    month = second;
  } else if (second > 12 && first <= 12) {
    month = first;
    day = second;
  } else {
    return null;
  }

  if (day > daysInMonth(year, month)) return null;

  const rest = trimmed.slice(m[0].length);
  if (!rest) return { year, month, day, precision: "day", era: null, approx: false };

  const time = parseOptionalNumericTime(rest);
  if (!time) return null;
  return { year, month, day, precision: "day", era: null, approx: false, hour: time.hour, minute: time.minute };
}

export function formatIsoDate(parsed: NaturalDate): string {
  const sign = parsed.year < 0 ? "-" : "";
  const year = `${sign}${String(Math.abs(parsed.year)).padStart(4, "0")}`;
  if (parsed.precision === "year") return year;
  const month = String(parsed.month).padStart(2, "0");
  if (parsed.precision === "month") return `${year}-${month}`;
  const day = String(parsed.day).padStart(2, "0");
  const datePart = `${year}-${month}-${day}`;
  if (parsed.hour === undefined) return datePart;
  return `${datePart} ${String(parsed.hour).padStart(2, "0")}:${String(parsed.minute ?? 0).padStart(2, "0")}`;
}

/**
 * Normalise une nouvelle saisie numérique régionale en ISO canonique
 * (`YYYY-MM-DD` ou `YYYY-MM-DD HH:MM`) selon la convention régionale active au
 * moment de la saisie, afin qu'un changement ultérieur de langue ne puisse
 * jamais réinterpréter silencieusement la date enregistrée.
 *
 * Les dates déjà en ISO, les dates naturelles multilingues, historiques,
 * partielles ou approximatives ainsi que les chaînes non reconnues sont
 * laissées intactes (sans réécriture superflue).
 */
export function normalizeDocumentDateInput(raw: string, locale: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (parseIsoDate(trimmed)) return trimmed;
  const numeric = parseNumericDate(trimmed, numericDateOrderForLocale(locale));
  return numeric ? formatIsoDate(numeric) : trimmed;
}

/** Analyse les formes naturelles des langues prises en charge. */
export function parseNaturalDate(raw: string | undefined | null): NaturalDate | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const source = foldLower(raw.trim()).replace(/[–‑]/g, "-");
  for (const [language, grammar] of Object.entries(GRAMMARS)) {
    let working = source;
    const approximate = grammar.approximate.exec(working);
    if (approximate) working = working.slice(approximate[0].length);

    let era: DateEra = null;
    let hour: number | undefined;
    let minute: number | undefined;
    // Accept the era both before and after the time.
    for (let pass = 0; pass < 2; pass++) {
      const bc = grammar.bc.exec(working);
      const ad = grammar.ad.exec(working);
      const suffix = bc ?? ad;
      if (suffix && era === null) {
        era = bc ? "BC" : "AD";
        working = working.slice(0, suffix.index).trimEnd();
      }
      const time = grammar.time.exec(working);
      if (!time?.groups || hour !== undefined) continue;
      const ampm = time.groups.ampm ?? time.groups.hourAmPm;
      hour = Number(time.groups.hour);
      minute = Number(time.groups.minute ?? time.groups.clockMinute ?? 0);
      if (ampm) {
        if (hour < 1 || hour > 12) { hour = NaN; break; }
        hour = (hour % 12) + (ampm.startsWith("p") ? 12 : 0);
      }
      if (!isValidTime(hour, minute)) { hour = NaN; break; }
      working = working.slice(0, time.index).trimEnd();
    }
    if (hour !== undefined && !Number.isFinite(hour)) continue;
    if (language === "tr" && era === null) {
      const prefix = /^m\.?\s*([os])\.?\s+/.exec(working);
      if (prefix) {
        era = prefix[1] === "o" ? "BC" : "AD";
        working = working.slice(prefix[0].length);
      }
    }
    if (language === "en" && era === null) {
      const adPrefix = /(?:^|\s)a\.?\s*d\.?\s+(?=\d{1,4}$)/.exec(working);
      if (adPrefix) {
        era = "AD";
        working = working.slice(0, adPrefix.index) + (adPrefix.index ? " " : "") + working.slice(adPrefix.index + adPrefix[0].length);
      }
    }

    const dayFirst = grammar.dayFirst.exec(working);
    const monthFirst = grammar.monthFirst?.exec(working);
    const monthOnly = /^([a-z]+)\.?\s+(?:de\s+)?(\d{1,4})$/.exec(working);
    const yearOnly = /^\d{1,4}$/.exec(working);
    const year = Number(dayFirst?.[3] ?? monthFirst?.[3] ?? monthOnly?.[2] ?? yearOnly?.[0]);
    if (!year) continue;
    const monthName = dayFirst?.[2] ?? monthFirst?.[1] ?? monthOnly?.[1];
    const month = monthName ? grammar.months.findIndex((name) => {
      const folded = foldLower(name);
      return folded === monthName || (grammar.abbreviated && (folded.slice(0, 3) === monthName || (folded === "september" && monthName === "sept")));
    }) + 1 : 1;
    const day = Number(dayFirst?.[1] ?? monthFirst?.[2] ?? 1);
    if (!month || day < 1 || day > daysInMonth(year, month)) continue;
    const precision = dayFirst || monthFirst ? "day" : monthOnly ? "month" : "year";
    if (precision !== "day" && hour !== undefined) {
      // The original French grammar accepted time at reduced precision.
      if (language !== "fr") continue;
    }
    return { year: era === "BC" ? -year : year, month, day, precision, era, approx: Boolean(approximate), hour, minute };
  }
  return null;
}

export function parseFlexibleDate(raw: string | undefined | null, locale?: string): NaturalDate | null {
  const order: NumericDateOrder = typeof locale === "string" && locale ? numericDateOrderForLocale(locale) : "dmy";
  return parseIsoDate(raw) ?? parseNumericDate(raw, order) ?? parseNaturalDate(raw);
}

export function formatNaturalDate(parsed: NaturalDate | null | undefined, locale = "fr"): string | null {
  if (!parsed || !Number.isFinite(parsed.year) || parsed.year === 0) return null;
  const { year, month, day, precision, era, approx, hour, minute } = parsed;
  const french = locale.startsWith("fr");
  const american = /^en-(?:US|PH)(?:-|$)/i.test(locale);
  const language = locale.toLowerCase().split("-")[0];
  const displayYear = Math.abs(year);
  if (language === "es" || language === "de" || language === "pt" || language === "tr") {
    const monthName = GRAMMARS[language].months[month - 1];
    if (precision !== "year" && !monthName) return null;
    if (precision === "day" && (day < 1 || day > daysInMonth(year, month))) return null;
    const connective = language === "es" || language === "pt" ? " de " : " ";
    let out = precision === "year" ? String(displayYear) : `${monthName}${connective}${displayYear}`;
    if (precision === "day") out = `${day}${language === "de" ? "." : ""}${connective}${out}`;
    if (language === "tr") {
      if (era === "BC" || year < 0) out = `MÖ ${out}`;
      else if (era === "AD") out = `MS ${out}`;
    } else {
      const suffix = language === "de" ? [" v. Chr.", " n. Chr."] : [" a. C.", " d. C."];
      if (era === "BC" || year < 0) out += suffix[0];
      else if (era === "AD") out += suffix[1];
    }
    if (approx) out = `${{ es: "hacia", de: "um", pt: "cerca de", tr: "yaklaşık" }[language]} ${out}`;
    if (hour !== undefined && Number.isFinite(hour)) {
      const time = `${String(hour).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}`;
      out += ` ${{ es: "a las", de: "um", pt: "às", tr: "saat" }[language]} ${time}`;
    }
    return out;
  }
  const monthName = GRAMMARS[french ? "fr" : "en"].months[month - 1];
  if (precision !== "year" && !monthName) return null;
  if (precision === "day" && (day < 1 || day > 31)) return null;

  let out = String(displayYear);
  if (precision === "month") out = `${monthName} ${displayYear}`;
  if (precision === "day") {
    const displayDay = french && day === 1 ? "1er" : String(day);
    out = american ? `${monthName} ${displayDay}, ${displayYear}` : `${displayDay} ${monthName} ${displayYear}`;
  }
  if (approx) out = `${french ? "vers" : "circa"} ${out}`;
  if (era === "BC" || year < 0) out += french ? " av. J.-C." : " BC";
  else if (era === "AD") out += french ? " apr. J.-C." : " AD";

  if (hour !== undefined && Number.isFinite(hour)) {
    const minutes = String(minute ?? 0).padStart(2, "0");
    if (french) out += minute ? ` à ${hour} h ${minutes}` : ` à ${hour} h`;
    else if (american) out += ` at ${hour % 12 || 12}:${minutes} ${hour < 12 ? "AM" : "PM"}`;
    else out += ` at ${String(hour).padStart(2, "0")}:${minutes}`;
  }
  return out;
}

/**
 * Formate une date documentaire pour l'affichage visuel selon le format choisi
 * (`long`, `short`, `iso`) et la locale active (`fr-FR`, `en-GB`, `en-US`…).
 *
 * - `long` : représentation naturelle complète (comportement historique).
 * - `short` : forme numérique compacte (`28/08/26` en FR/EN-GB, `08/28/26` en EN-US),
 *   sans jamais raccourcir les années historiques (hors 1950–2049 ou avec ère) ni
 *   altérer la précision des dates partielles (`2026`, `08/2026`).
 * - `iso` : représentation ISO canonique (`2026-08-28`, `2026-08`, `2026`, `-0044`),
 *   avec heure facultative et marqueur d'approximation `~` le cas échéant.
 */
export function formatDocumentDate(
  parsed: NaturalDate | null | undefined,
  locale = "fr",
  format: DateDisplayFormat = "long",
): string | null {
  if (!parsed || !Number.isFinite(parsed.year) || parsed.year === 0) return null;
  const normalized = normalizeDateDisplayFormat(format);
  if (normalized === "long") return formatNaturalDate(parsed, locale);

  const { year, month, day, precision, era, approx, hour, minute } = parsed;
  if (precision !== "year" && (month < 1 || month > 12)) return null;
  if (precision === "day" && (day < 1 || day > 31)) return null;

  if (normalized === "iso") {
    let out = formatIsoDate(parsed);
    if (precision !== "day" && hour !== undefined && Number.isFinite(hour)) {
      out += ` ${String(hour).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}`;
    }
    return approx ? `~${out}` : out;
  }

  const french = locale.startsWith("fr");
  const american = /^en-(?:US|PH)(?:-|$)/i.test(locale);
  const language = locale.toLowerCase().split("-")[0];
  const displayYear = Math.abs(year);
  const canShortenYear = era === null && year >= 1950 && year <= 2049;

  let out = String(displayYear);
  if (precision === "month") {
    const separator = language === "de" || language === "tr" ? "." : "/";
    out = `${String(month).padStart(2, "0")}${separator}${displayYear}`;
  } else if (precision === "day") {
    const dd = String(day).padStart(2, "0");
    const mm = String(month).padStart(2, "0");
    const yy = canShortenYear ? String(displayYear % 100).padStart(2, "0") : String(displayYear);
    const separator = language === "de" || language === "tr" ? "." : "/";
    out = american ? `${mm}/${dd}/${yy}` : `${dd}${separator}${mm}${separator}${yy}`;
  }

  if (["es", "de", "pt", "tr"].includes(language)) {
    if (language === "tr") {
      if (era === "BC" || year < 0) out = `MÖ ${out}`;
      else if (era === "AD") out = `MS ${out}`;
    } else {
      const suffix = language === "de" ? [" v. Chr.", " n. Chr."] : [" a. C.", " d. C."];
      if (era === "BC" || year < 0) out += suffix[0];
      else if (era === "AD") out += suffix[1];
    }
    if (approx) out = `${{ es: "hacia", de: "um", pt: "cerca de", tr: "yaklaşık" }[language]} ${out}`;
    if (hour !== undefined && Number.isFinite(hour)) out += ` ${String(hour).padStart(2, "0")}:${String(minute ?? 0).padStart(2, "0")}`;
    return out;
  }

  if (approx) out = `${french ? "vers" : "c."} ${out}`;
  if (era === "BC" || year < 0) out += french ? " av. J.-C." : " BC";
  else if (era === "AD") out += french ? " apr. J.-C." : " AD";

  if (hour !== undefined && Number.isFinite(hour)) {
    const minutes = String(minute ?? 0).padStart(2, "0");
    if (american) out += ` ${hour % 12 || 12}:${minutes} ${hour < 12 ? "AM" : "PM"}`;
    else out += ` ${String(hour).padStart(2, "0")}:${minutes}`;
  }
  return out;
}

/** Construit une NaturalDate d'affichage à partir des composants « bruts »
 * déjà utilisés par l'ancien parseStoryDate (year, mo 0-12 où 0 = absent,
 * d 0-31 où 0 = absent) — pont entre les deux représentations, utilisé
 * uniquement pour le formatage (jamais pour la comparaison/tri, qui reste
 * celle de parseStoryDate). */
export function naturalDateFromComponents(year: number, mo: number, d: number): NaturalDate {
  const precision: DatePrecision = mo <= 0 ? "year" : d <= 0 ? "month" : "day";
  return {
    year,
    month: mo > 0 ? mo : 1,
    day: d > 0 ? d : 1,
    precision,
    era: year < 0 ? "BC" : null,
    approx: false,
  };
}

/**
 * Normalise une valeur BRUTE de frontmatter YAML — Obsidian analyse le
 * YAML, pas seulement le lit : `date: 1879` (sans guillemets, l'écriture
 * la plus naturelle) arrive dans metadataCache comme le NOMBRE `1879`, pas
 * la chaîne `"1879"` ; `date: 1755-11-03` arrive comme un objet `Date`
 * (type YAML "timestamp"). Un simple `typeof valeur === "string"` rejette
 * donc silencieusement la quasi-totalité des fiches écrites sans
 * guillemets. Fonction PURE, générique (accepte n'importe quel `unknown`,
 * pas seulement une propriété de chronologie) — utilisée par
 * parseStoryDate (utils/core.ts) pour la date d'un feuillet/scène, la date
 * d'un jalon, `naissance`/`mort`, et toute autre propriété de date lue par
 * ce même parseur.
 */
export function normalizeDateInput(raw: unknown): string | undefined {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    return trimmed || undefined;
  }
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return String(Math.trunc(raw));
  }
  // Compat historique : parseStoryDate acceptait déjà `boolean` (via
  // String(raw)) avant ce chantier — jamais une date valide en pratique,
  // mais préservé pour ne rien changer silencieusement à ses appelants.
  if (typeof raw === "boolean") {
    return String(raw);
  }
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    // UTC, jamais l'heure locale : Obsidian pose ses dates YAML à minuit
    // UTC, un fuseau horaire négatif ferait sinon glisser la date d'un jour.
    const y = raw.getUTCFullYear();
    const mo = String(raw.getUTCMonth() + 1).padStart(2, "0");
    const d = String(raw.getUTCDate()).padStart(2, "0");
    return `${y}-${mo}-${d}`;
  }
  return undefined;
}
