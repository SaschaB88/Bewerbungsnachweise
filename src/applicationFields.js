"use strict";

// Zusätzliche Felder einer Bewerbung (Review Punkt 5): alles, was für den
// Nachweis beim Amt und für spätere Auswertungen gebraucht wird.
//
// Auswahlfelder speichern stabile Schlüssel (z. B. "email"), die Oberfläche
// zeigt die deutschen Bezeichnungen aus den Optionslisten an.

const CHANNEL_OPTIONS = Object.freeze([
  { value: "online_portal", label: "Online-Portal" },
  { value: "email", label: "E-Mail" },
  { value: "post", label: "Post" },
  { value: "in_person", label: "Persönlich" },
  { value: "phone", label: "Telefonisch" },
]);

// Fundstelle ist Freitext; diese Werte schlägt das Formular vor.
const SOURCE_SUGGESTIONS = Object.freeze([
  "Jobbörse der BA",
  "StepStone",
  "Indeed",
  "LinkedIn",
  "Empfehlung",
  "Initiativ",
]);

const WORK_MODE_OPTIONS = Object.freeze([
  { value: "onsite", label: "Vor Ort" },
  { value: "hybrid", label: "Hybrid" },
  { value: "remote", label: "Remote" },
]);

const EMPLOYMENT_TYPE_OPTIONS = Object.freeze([
  { value: "full_time", label: "Vollzeit" },
  { value: "part_time", label: "Teilzeit" },
  { value: "apprenticeship", label: "Ausbildung" },
  { value: "internship", label: "Praktikum" },
  { value: "mini_job", label: "Minijob" },
  { value: "freelance", label: "Freiberuflich" },
]);

const RESULT_OPTIONS = Object.freeze([
  { value: "offer_accepted", label: "Zusage / Einstellung" },
  { value: "rejected", label: "Absage erhalten" },
  { value: "withdrawn", label: "Zurückgezogen" },
  { value: "no_response", label: "Keine Rückmeldung" },
]);

const MAX_TEXT_LENGTH = 2000;
const MAX_LONG_TEXT_LENGTH = 50000;

function pad2(n) {
  return String(n).padStart(2, "0");
}

// Kalendertag in lokaler Zeit als "YYYY-MM-DD".
function localDayString(date = new Date()) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// Wandelt einen Wert in einen Kalendertag "YYYY-MM-DD" um.
// Akzeptiert "YYYY-MM-DD" (wird exakt geprüft) und ISO-Zeitstempel (lokaler Tag).
// Gibt null bei leerem Wert und undefined bei ungültigem Wert zurück.
function parseDay(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (!raw) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const check = new Date(Date.UTC(y, mo - 1, d));
    if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) return undefined;
    return raw;
  }
  if (/^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.valueOf())) return localDayString(parsed);
  }
  return undefined;
}

function optionValues(options) {
  return options.map(o => o.value);
}

// Feldbeschreibungen: parse() prüft Eingaben aus Formular/IPC streng und wirft
// bei ungültigen Werten, normalize() bereinigt gespeicherte Werte nachsichtig.
function textField(maxLength = MAX_TEXT_LENGTH) {
  return {
    parse(value, name) {
      if (value === null || value === undefined) return null;
      if (typeof value !== "string") throw new Error(`Invalid value for '${name}'`);
      const trimmed = value.trim();
      if (trimmed.length > maxLength) throw new Error(`'${name}' is too long`);
      return trimmed || null;
    },
    normalize(value) {
      return typeof value === "string" && value.trim() ? value : null;
    },
  };
}

function dayField() {
  return {
    parse(value, name) {
      const day = parseDay(value);
      if (day === undefined) throw new Error(`Invalid date for '${name}' (expected YYYY-MM-DD)`);
      return day;
    },
    normalize(value) {
      const day = parseDay(value);
      return day === undefined ? null : day;
    },
  };
}

function enumField(options) {
  const allowed = optionValues(options);
  return {
    parse(value, name) {
      if (value === null || value === undefined || value === "") return null;
      if (typeof value !== "string" || !allowed.includes(value.trim())) {
        throw new Error(`Invalid value for '${name}'. Allowed: ${allowed.join(", ")}`);
      }
      return value.trim();
    },
    normalize(value) {
      return typeof value === "string" && allowed.includes(value) ? value : null;
    },
  };
}

function boolField() {
  return {
    parse(value, name) {
      if (value === null || value === undefined || value === "") return false;
      if (typeof value === "boolean") return value;
      if (value === "true" || value === 1) return true;
      if (value === "false" || value === 0) return false;
      throw new Error(`Invalid value for '${name}' (expected true/false)`);
    },
    normalize(value) {
      return value === true;
    },
  };
}

const APPLICATION_FIELDS = Object.freeze({
  applied_at: dayField(),
  channel: enumField(CHANNEL_OPTIONS),
  source: textField(),
  placement_proposal: boolField(),
  vv_number: textField(),
  vv_response_due: dayField(),
  employer_street: textField(),
  employer_zip: textField(),
  employer_city: textField(),
  location: textField(),
  work_mode: enumField(WORK_MODE_OPTIONS),
  employment_type: enumField(EMPLOYMENT_TYPE_OPTIONS),
  salary_range: textField(),
  reference_number: textField(),
  result: enumField(RESULT_OPTIONS),
  closed_at: dayField(),
  archived: boolField(),
  // Fristen und Erinnerungen (Review Punkt 9)
  deadline: dayField(),
  follow_up_at: dayField(),
  // Kopierter Text der Stellenanzeige (Review Punkt 14), falls die Anzeige
  // offline geht. Länger als die übrigen Textfelder.
  job_ad_text: textField(MAX_LONG_TEXT_LENGTH),
});

const APPLICATION_FIELD_NAMES = Object.freeze(Object.keys(APPLICATION_FIELDS));

function emptyApplicationFields() {
  const out = {};
  for (const name of APPLICATION_FIELD_NAMES) out[name] = APPLICATION_FIELDS[name].normalize(undefined);
  return out;
}

function normalizeApplicationFields(row) {
  const out = {};
  for (const name of APPLICATION_FIELD_NAMES) out[name] = APPLICATION_FIELDS[name].normalize(row ? row[name] : undefined);
  return out;
}

function getApplicationFieldOptions() {
  return {
    channels: CHANNEL_OPTIONS.map(o => ({ ...o })),
    sources: SOURCE_SUGGESTIONS.slice(),
    workModes: WORK_MODE_OPTIONS.map(o => ({ ...o })),
    employmentTypes: EMPLOYMENT_TYPE_OPTIONS.map(o => ({ ...o })),
    results: RESULT_OPTIONS.map(o => ({ ...o })),
  };
}

function optionLabel(options, value) {
  const hit = options.find(o => o.value === value);
  return hit ? hit.label : value || "";
}

module.exports = {
  APPLICATION_FIELDS,
  APPLICATION_FIELD_NAMES,
  CHANNEL_OPTIONS,
  SOURCE_SUGGESTIONS,
  WORK_MODE_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  RESULT_OPTIONS,
  emptyApplicationFields,
  normalizeApplicationFields,
  getApplicationFieldOptions,
  optionLabel,
  parseDay,
  localDayString,
};
