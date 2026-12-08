"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {
  APPLICATION_FIELDS,
  APPLICATION_FIELD_NAMES,
  normalizeApplicationFields,
  getApplicationFieldOptions,
  localDayString,
} = require("./applicationFields");
const {
  STATUS_KEYS,
  DEFAULT_STATUS,
  toStatusKey,
  normalizeStatusHistory,
  statusChange,
  parseStatusChangeDate,
  getStatusOptions,
} = require("./statusWorkflow");
const {
  ACTIVITY_TYPE_KEYS,
  OTHER_ACTIVITY_TYPE,
  MAX_ACTIVITY_TEXT_LENGTH,
  toActivityTypeKey,
  migrateLegacyActivityType,
  activityTypeLabel,
  getActivityTypeOptions,
} = require("./activityTypes");
const { isValidHttpUrl } = require("./httpUrl.mjs");
const {
  normalizeSubmissionRow,
  buildSubmission,
  summarizeSubmission,
  submissionsByApplication,
} = require("./proofHistory");

// Version des Dateiformats. Jede Änderung an der Struktur erhöht sie und bekommt
// einen Migrationsschritt in migrateState().
//   1: Ursprungsformat (ohne meta.schemaVersion)
//   2: Bewerbung mit Nachweis-Feldern (applied_at, channel, source, ...),
//      updated_at und archived
//   3: Einstellungen (settings) mit Name, Kunden- und BG-Nummer für den
//      Nachweis-Export
//   4: Einstellung monthly_goal (Mindestzahl Bewerbungen pro Monat)
//   5: Status als stabiler Schlüssel ("applied" statt "Beworben") und
//      Statushistorie status_history [{ from, to, at }] je Bewerbung
//   6: Fristen je Bewerbung: deadline (Bewerbungsschluss) und follow_up_at
//      (Nachfassen am)
//   7: Firmen als eigene Entität (companies) mit Anschrift; Bewerbungen
//      verweisen per company_id auf ihre Firma, Kontakte optional ebenfalls.
//      Kontakte und Bewerbungen sind n:m verknüpft (contactApplications)
//      statt über contacts[].application_id.
//   8: Dokumente pro Bewerbung (documents, Dateien unter userData/documents)
//      und Feld job_ad_text (kopierter Anzeigentext) je Bewerbung
//   9: Aktivitätstyp als stabiler Schlüssel aus einer festen Liste
//      ("interview" statt Freitext), eigene Bezeichnung für "Sonstiges" in
//      type_detail sowie neue Felder location (Ort/Link), participants
//      (Teilnehmer) und outcome (Ergebnis) je Aktivität
//  10: Nachweis-Historie (proofSubmissions): bei jedem Export Zeitraum, Datum,
//      Format und die enthaltenen Bewerbungen (Review 2, F3)
const SCHEMA_VERSION = 10;

// Freitextfelder einer Aktivität neben den Notizen (Review Punkt 15).
const ACTIVITY_TEXT_FIELDS = Object.freeze(["location", "participants", "outcome"]);

// Arten von Dokumenten an einer Bewerbung (Review Punkt 14).
const DOCUMENT_KINDS = Object.freeze([
  { value: "cover_letter", label: "Anschreiben" },
  { value: "cv", label: "Lebenslauf" },
  { value: "job_ad", label: "Stellenanzeige" },
  { value: "certificate", label: "Zeugnis / Nachweis" },
  { value: "other", label: "Sonstiges" },
]);
const DOCUMENT_KIND_VALUES = Object.freeze(DOCUMENT_KINDS.map(o => o.value));
const MAX_DOCUMENT_NAME_LENGTH = 255;

// Textfelder einer Firma neben dem Namen.
const COMPANY_TEXT_FIELDS = Object.freeze(["street", "zip", "city", "website", "notes"]);
const MAX_COMPANY_TEXT_LENGTH = 2000;

// Persönliche Angaben für die Kopfzeile des Nachweises (Text).
const TEXT_SETTINGS_FIELDS = Object.freeze(["applicant_name", "customer_number", "bg_number"]);
// Ganzzahlige Einstellungen. monthly_goal: Monatsziel aus Kooperationsplan bzw.
// Eingliederungsvereinbarung, null = kein Ziel.
const NUMBER_SETTINGS_FIELDS = Object.freeze(["monthly_goal"]);
const SETTINGS_FIELDS = Object.freeze([...TEXT_SETTINGS_FIELDS, ...NUMBER_SETTINGS_FIELDS]);
const MAX_SETTING_LENGTH = 200;
const MAX_MONTHLY_GOAL = 999;

// Tags je Bewerbung (Review Punkt 11). Gespeichert in tags/applicationTags,
// die es schon seit Schema-Version 1 gibt; daher keine neue Schema-Version.
const MAX_TAG_LENGTH = 40;
const MAX_TAGS_PER_APPLICATION = 20;

function emptySettings() {
  const out = {};
  for (const name of SETTINGS_FIELDS) out[name] = null;
  return out;
}

// Liefert eine Ganzzahl 1..MAX_MONTHLY_GOAL, null für "leer" und undefined für
// einen ungültigen Wert. Akzeptiert Zahlen und Ziffern-Strings (Formularfeld).
function parseGoal(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;
    if (!/^\d+$/.test(trimmed)) return undefined;
    value = Number(trimmed);
  }
  if (typeof value !== "number" || !Number.isInteger(value)) return undefined;
  if (value === 0) return null;
  if (value < 0 || value > MAX_MONTHLY_GOAL) return undefined;
  return value;
}

function normalizeSettings(raw) {
  const out = emptySettings();
  if (!raw || typeof raw !== "object") return out;
  for (const name of TEXT_SETTINGS_FIELDS) {
    const value = raw[name];
    if (typeof value === "string" && value.trim()) out[name] = value.trim().slice(0, MAX_SETTING_LENGTH);
  }
  for (const name of NUMBER_SETTINGS_FIELDS) {
    const value = parseGoal(raw[name]);
    out[name] = value === undefined ? null : value;
  }
  return out;
}

// Gültige Status-Schlüssel; Bezeichnungen in src/statusWorkflow.js.
const allowedStatuses = STATUS_KEYS;

// Prüft einen Status aus Formular/IPC. Akzeptiert Schlüssel und deutsche
// Bezeichnungen, liefert immer den Schlüssel.
function parseStatus(value) {
  const key = toStatusKey(value);
  if (!key) {
    throw new Error(`Invalid status '${typeof value === "string" ? value.trim() : value}'. Allowed: ${allowedStatuses.join(", ")}`);
  }
  return key;
}

const DEFAULT_STATE = Object.freeze({
  meta: {
    schemaVersion: SCHEMA_VERSION,
    nextApplicationId: 1,
    nextContactId: 1,
    nextActivityId: 1,
    nextTagId: 1,
    nextCompanyId: 1,
    nextDocumentId: 1,
    nextProofSubmissionId: 1,
  },
  settings: {},
  companies: [],
  applications: [],
  contacts: [],
  contactApplications: [],
  activities: [],
  tags: [],
  applicationTags: [],
  documents: [],
  proofSubmissions: [],
});

function deepCloneState() {
  return {
    meta: { ...DEFAULT_STATE.meta },
    settings: emptySettings(),
    companies: [],
    applications: [],
    contacts: [],
    contactApplications: [],
    activities: [],
    tags: [],
    applicationTags: [],
    documents: [],
    proofSubmissions: [],
  };
}

function resolveDbPath(preferredPath) {
  if (preferredPath) {
    const dir = path.dirname(preferredPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return preferredPath;
  }
  const dataDir = path.join(process.cwd(), "data");
  if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir, { recursive: true });
  return path.join(dataDir, "apptracker.json");
}

const BACKUP_COUNT = 5;
// Zeitbasierte Backups (zusätzlich zur Rotation pro Sitzung): je eine Kopie pro
// Kalendertag für die letzten 7 Tage und eine pro Kalenderwoche für 4 Wochen.
const DAILY_BACKUP_COUNT = 7;
const WEEKLY_BACKUP_COUNT = 4;

// Liest und validiert eine Datenbankdatei. Wirft bei leerer, unlesbarer oder
// strukturell ungültiger Datei, damit der Aufrufer die Datei sichern kann,
// statt sie beim nächsten Speichern stillschweigend zu überschreiben.
function parseStateFile(filePath) {
  const raw = fs.readFileSync(filePath, "utf8");
  if (!raw.trim()) throw new Error("Datei ist leer");
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Datei enthält kein gültiges Datenbankobjekt");
  }
  return buildState(parsed);
}

function buildState(parsed) {
  const state = deepCloneState();
  const fileVersion = readSchemaVersion(parsed);
  if (parsed.meta && typeof parsed.meta === "object") {
    state.meta = {
      schemaVersion: SCHEMA_VERSION,
      nextApplicationId: Number(parsed.meta.nextApplicationId) > 0 ? Number(parsed.meta.nextApplicationId) : 1,
      nextContactId: Number(parsed.meta.nextContactId) > 0 ? Number(parsed.meta.nextContactId) : 1,
      nextActivityId: Number(parsed.meta.nextActivityId) > 0 ? Number(parsed.meta.nextActivityId) : 1,
      nextTagId: Number(parsed.meta.nextTagId) > 0 ? Number(parsed.meta.nextTagId) : 1,
      nextCompanyId: Number(parsed.meta.nextCompanyId) > 0 ? Number(parsed.meta.nextCompanyId) : 1,
      nextDocumentId: Number(parsed.meta.nextDocumentId) > 0 ? Number(parsed.meta.nextDocumentId) : 1,
      nextProofSubmissionId: Number(parsed.meta.nextProofSubmissionId) > 0 ? Number(parsed.meta.nextProofSubmissionId) : 1,
    };
  }
  state.settings = normalizeSettings(parsed.settings);
  if (Array.isArray(parsed.companies)) state.companies = parsed.companies.map(normalizeCompanyRow).filter(Boolean);
  if (Array.isArray(parsed.applications)) state.applications = parsed.applications.map(normalizeApplicationRow).filter(Boolean);
  if (Array.isArray(parsed.contacts)) state.contacts = parsed.contacts.map(normalizeContactRow).filter(Boolean);
  if (Array.isArray(parsed.activities)) state.activities = parsed.activities.map(normalizeActivityRow).filter(Boolean);
  if (Array.isArray(parsed.tags)) state.tags = parsed.tags.map(normalizeTagRow).filter(Boolean);
  if (Array.isArray(parsed.applicationTags)) state.applicationTags = parsed.applicationTags.map(normalizeApplicationTagRow).filter(Boolean);
  if (Array.isArray(parsed.contactApplications)) {
    state.contactApplications = parsed.contactApplications.map(normalizeContactApplicationRow).filter(Boolean);
  }
  if (Array.isArray(parsed.documents)) state.documents = parsed.documents.map(normalizeDocumentRow).filter(Boolean);
  if (Array.isArray(parsed.proofSubmissions)) {
    state.proofSubmissions = parsed.proofSubmissions.map(normalizeSubmissionRow).filter(Boolean);
  }
  ensureSequencesCoverExistingRows(state);
  migrateState(state, fileVersion, parsed);
  ensureCompanyIntegrity(state);
  // Eine Datei aus einer neueren App-Version behält ihre Versionsnummer, damit
  // loadState sie erkennt und nur lesend öffnet (unbekannte Felder würden beim
  // Speichern sonst verloren gehen).
  state.meta.schemaVersion = Math.max(fileVersion, SCHEMA_VERSION);
  return state;
}

function readSchemaVersion(parsed) {
  const raw = parsed && parsed.meta ? Number(parsed.meta.schemaVersion) : NaN;
  return Number.isInteger(raw) && raw > 0 ? raw : 1;
}

// Hebt einen geladenen Zustand Schritt für Schritt auf SCHEMA_VERSION.
// parsed ist der Dateiinhalt vor der Normalisierung (für Felder, die es im
// neuen Format nicht mehr gibt).
function migrateState(state, fromVersion, parsed = {}) {
  if (fromVersion < 2) {
    // Bisher war created_at das einzige Datum. Für bereits abgeschickte
    // Bewerbungen ist es die beste Schätzung des Bewerbungsdatums; geplante
    // Bewerbungen bleiben ohne Datum.
    for (const app of state.applications) {
      if (!app.applied_at && app.status !== "planned" && app.created_at) {
        app.applied_at = localDayString(new Date(app.created_at));
      }
    }
  }
  // 3 und 4: settings kommt aus buildState() (fehlende Werte sind null),
  // weitere Schritte sind nicht nötig.
  // 5: normalizeApplicationRow() übersetzt die deutschen Statuswerte in
  // Schlüssel. Die Historie bleibt für Altdaten leer: wann ein Status gesetzt
  // wurde, ist nicht bekannt, und ein geschätztes Datum würde Kennzahlen wie
  // "Tage bis Antwort" verfälschen.
  // 6: deadline und follow_up_at sind für Altdaten leer
  // (normalizeApplicationFields), weitere Schritte sind nicht nötig.
  if (fromVersion < 7) migrateToCompanies(state, parsed);
  // 8: documents ist für Altdaten leer, job_ad_text ebenfalls
  // (normalizeApplicationFields), weitere Schritte sind nicht nötig.
  // 10: proofSubmissions ist für Altdaten leer; vor dieser Version erstellte
  // Nachweise sind nicht bekannt.
  // 9: normalizeActivityRow() übersetzt Freitext-Typen in Schlüssel. Bekannte
  // Texte ("Phone Screen", "Vorstellungsgespräch" ...) werden zum passenden
  // Typ, alle anderen zu "Sonstiges" mit dem bisherigen Text als type_detail,
  // sodass nichts verloren geht. location, participants und outcome sind leer.
}

// Schritt 7: Firmen aus den Firmennamen der Bewerbungen bilden und die
// bisherige 1:n-Zuordnung der Kontakte in Verknüpfungen umwandeln.
//  - Gleiche Namen (ohne Groß-/Kleinschreibung und Leerraum) ergeben eine
//    Firma. Der Name kommt aus der jüngsten Bewerbung, die Anschrift aus der
//    jüngsten Bewerbung mit Anschrift.
//  - Die Anschriftfelder der Bewerbungen bleiben unverändert erhalten.
//  - Jeder Kontakt bekommt die Firma seiner bisherigen Bewerbung und genau
//    eine Verknüpfung zu ihr.
function migrateToCompanies(state, parsed) {
  const newestFirst = state.applications.slice().sort((a, b) => {
    if (a.created_at === b.created_at) return b.id - a.id;
    return a.created_at < b.created_at ? 1 : -1;
  });
  const spellings = new Map(); // company id -> Map(Schreibweise -> Anzahl)
  for (const app of newestFirst) {
    const company = resolveCompanyByName(state, app.company);
    app.company_id = company.id;
    if (!hasCompanyAddress(company) && hasApplicationAddress(app)) {
      company.street = app.employer_street;
      company.zip = app.employer_zip;
      company.city = app.employer_city;
    }
    const spelling = String(app.company || "").replace(/\s+/g, " ").trim();
    if (!spelling) continue;
    if (!spellings.has(company.id)) spellings.set(company.id, new Map());
    const counts = spellings.get(company.id);
    counts.set(spelling, (counts.get(spelling) || 0) + 1);
  }
  // Name der Firma: die häufigste Schreibweise, bei Gleichstand die der
  // jüngsten Bewerbung (Map behält die Reihenfolge "neueste zuerst").
  for (const company of state.companies) {
    const counts = spellings.get(company.id);
    if (!counts) continue;
    let best = null;
    for (const [spelling, count] of counts) {
      if (!best || count > best.count) best = { spelling, count };
    }
    company.name = best.spelling;
  }
  const legacyContacts = parsed && Array.isArray(parsed.contacts) ? parsed.contacts : [];
  const legacyAppByContact = new Map();
  for (const raw of legacyContacts) {
    if (!raw || typeof raw !== "object") continue;
    const contactId = Number(raw.id);
    const appId = Number(raw.application_id);
    if (contactId > 0 && appId > 0) legacyAppByContact.set(contactId, appId);
  }
  for (const contact of state.contacts) {
    const appId = legacyAppByContact.get(contact.id);
    const app = appId ? state.applications.find(row => row.id === appId) : null;
    if (!app) continue;
    contact.company_id = app.company_id;
    state.contactApplications.push({ contact_id: contact.id, application_id: app.id });
  }
}

// Hält Verweise konsistent, auch bei von Hand bearbeiteten Dateien: jede
// Bewerbung hat eine existierende Firma (der Firmenname an der Bewerbung
// folgt der Firma), Kontakte verweisen nur auf existierende Firmen,
// Verknüpfungen nur auf existierende Datensätze und ohne Doppelte.
function ensureCompanyIntegrity(state) {
  const companiesById = new Map(state.companies.map(row => [row.id, row]));
  for (const app of state.applications) {
    let company = app.company_id ? companiesById.get(app.company_id) : null;
    if (!company) {
      company = resolveCompanyByName(state, app.company);
      companiesById.set(company.id, company);
      app.company_id = company.id;
    }
    if (company.name) app.company = company.name;
  }
  for (const contact of state.contacts) {
    if (contact.company_id && !companiesById.has(contact.company_id)) contact.company_id = null;
  }
  const contactIds = new Set(state.contacts.map(row => row.id));
  const appIds = new Set(state.applications.map(row => row.id));
  const seen = new Set();
  state.contactApplications = state.contactApplications.filter(row => {
    if (!contactIds.has(row.contact_id) || !appIds.has(row.application_id)) return false;
    const key = `${row.contact_id}:${row.application_id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Schlüssel für den Namensvergleich: Leerraum zusammengefasst, ohne
// Groß-/Kleinschreibung.
function companyKey(name) {
  return String(name || "").replace(/\s+/g, " ").trim().toLocaleLowerCase("de-DE");
}

function findCompanyByName(state, name) {
  const key = companyKey(name);
  if (!key) return null;
  return state.companies.find(row => companyKey(row.name) === key) || null;
}

// Liefert die Firma mit diesem Namen und legt sie bei Bedarf an.
function resolveCompanyByName(state, name, now = new Date().toISOString()) {
  const existing = findCompanyByName(state, name);
  if (existing) return existing;
  const company = {
    id: nextId(state, "Company"),
    name: String(name || "").replace(/\s+/g, " ").trim() || "Unbekannte Firma",
    street: null,
    zip: null,
    city: null,
    website: null,
    notes: null,
    created_at: now,
    updated_at: now,
  };
  state.companies.push(company);
  return company;
}

function hasCompanyAddress(company) {
  return Boolean(company && (company.street || company.zip || company.city));
}

function hasApplicationAddress(app) {
  return Boolean(app && (app.employer_street || app.employer_zip || app.employer_city));
}

function backupPath(filePath, index) {
  return `${filePath}.bak${index}`;
}

// Alle zeitbasierten Backups (täglich und wöchentlich), jüngste zuerst.
function listTimedBackups(filePath) {
  const dir = path.dirname(filePath);
  const base = path.basename(filePath);
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  // Erst die Tagesbackups (jüngste zuerst), dann die Wochenbackups.
  const out = [];
  for (const kind of ["daily", "weekly"]) {
    const prefix = `${base}.${kind}-`;
    names
      .filter(n => n.startsWith(prefix))
      .sort()
      .reverse()
      .forEach(n => out.push(path.join(dir, n)));
  }
  return out;
}

function timestampForFileName(date = new Date()) {
  return date.toISOString().replace(/[:.]/g, "-");
}

// Sichert eine beschädigte Datei unter einem eindeutigen Namen neben dem Original.
function preserveCorruptFile(filePath) {
  let target = `${filePath}.corrupt-${timestampForFileName()}`;
  let suffix = 1;
  while (fs.existsSync(target)) target = `${filePath}.corrupt-${timestampForFileName()}-${suffix++}`;
  fs.copyFileSync(filePath, target);
  return target;
}

// Lädt den Zustand. Rückgabe: { state, recovery }.
// recovery ist null im Normalfall, sonst ein Objekt mit Details für die UI:
//   { error, corruptCopyPath, restoredFrom, readOnly }
function loadState(filePath) {
  if (!filePath || !fs.existsSync(filePath)) {
    return { state: deepCloneState(), recovery: null };
  }
  try {
    const state = parseStateFile(filePath);
    if (state.meta.schemaVersion > SCHEMA_VERSION) {
      return {
        state,
        recovery: {
          error: `Die Datei stammt aus einer neueren Version der App (Format ${state.meta.schemaVersion}, unterstützt: ${SCHEMA_VERSION})`,
          corruptCopyPath: null,
          restoredFrom: null,
          readOnly: true,
          newerSchema: true,
        },
      };
    }
    return { state, recovery: null };
  } catch (err) {
    const recovery = {
      error: err && err.message ? err.message : String(err),
      corruptCopyPath: null,
      restoredFrom: null,
      readOnly: false,
    };
    try {
      recovery.corruptCopyPath = preserveCorruptFile(filePath);
    } catch {
      // Ohne Sicherungskopie darf die Originaldatei nicht überschrieben werden.
      recovery.readOnly = true;
    }
    for (let i = 1; i <= BACKUP_COUNT; i++) {
      const candidate = backupPath(filePath, i);
      if (!fs.existsSync(candidate)) continue;
      try {
        const state = parseStateFile(candidate);
        recovery.restoredFrom = candidate;
        return { state, recovery };
      } catch {
        // nächstes Backup versuchen
      }
    }
    // Danach die zeitbasierten Backups, jüngste zuerst.
    for (const candidate of listTimedBackups(filePath)) {
      try {
        const state = parseStateFile(candidate);
        recovery.restoredFrom = candidate;
        return { state, recovery };
      } catch {
        // nächstes Backup versuchen
      }
    }
    return { state: deepCloneState(), recovery };
  }
}

function normalizeApplicationRow(row) {
  if (!row || typeof row !== "object") return null;
  const createdAt = normalizeDate(row.created_at);
  return {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    company: typeof row.company === "string" ? row.company : "",
    role: typeof row.role === "string" ? row.role : null,
    status: toStatusKey(row.status) || DEFAULT_STATUS,
    url: typeof row.url === "string" && row.url ? row.url : null,
    notes: typeof row.notes === "string" && row.notes ? row.notes : null,
    ...normalizeApplicationFields(row),
    status_history: normalizeStatusHistory(row.status_history),
    company_id: Number(row.company_id) > 0 ? Number(row.company_id) : null,
    created_at: createdAt,
    updated_at: normalizeDate(row.updated_at || createdAt),
  };
}

function normalizeCompanyRow(row) {
  if (!row || typeof row !== "object") return null;
  const createdAt = normalizeDate(row.created_at);
  const out = {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    name: typeof row.name === "string" ? row.name : "",
  };
  for (const name of COMPANY_TEXT_FIELDS) {
    out[name] = typeof row[name] === "string" && row[name].trim() ? row[name] : null;
  }
  out.created_at = createdAt;
  out.updated_at = normalizeDate(row.updated_at || createdAt);
  return out;
}

function normalizeContactRow(row) {
  if (!row || typeof row !== "object") return null;
  return {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    company_id: Number(row.company_id) > 0 ? Number(row.company_id) : null,
    name: typeof row.name === "string" ? row.name : "",
    email: typeof row.email === "string" && row.email ? row.email : null,
    phone: typeof row.phone === "string" && row.phone ? row.phone : null,
    title: typeof row.title === "string" && row.title ? row.title : null,
    linkedin: typeof row.linkedin === "string" && row.linkedin ? row.linkedin : null,
    created_at: normalizeDate(row.created_at),
  };
}

function normalizeActivityRow(row) {
  if (!row || typeof row !== "object") return null;
  // Gespeicherte Schlüssel bleiben; Freitext (Schema < 9) wird übersetzt.
  let type;
  let typeDetail = cleanActivityText(row.type_detail);
  if (typeof row.type === "string" && ACTIVITY_TYPE_KEYS.includes(row.type)) {
    type = row.type;
  } else {
    const migrated = migrateLegacyActivityType(row.type);
    type = migrated.type;
    typeDetail = typeDetail || migrated.type_detail;
  }
  const out = {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    application_id: Number(row.application_id) > 0 ? Number(row.application_id) : 0,
    type,
    type_detail: type === OTHER_ACTIVITY_TYPE ? typeDetail : null,
    date: normalizeDate(row.date, true),
    notes: typeof row.notes === "string" && row.notes ? row.notes : null,
    created_at: normalizeDate(row.created_at),
  };
  for (const name of ACTIVITY_TEXT_FIELDS) out[name] = cleanActivityText(row[name]);
  return out;
}

// Getrimmter Text oder null; zu lange Werte werden gekürzt.
function cleanActivityText(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, MAX_ACTIVITY_TEXT_LENGTH) : null;
}

// Prüft einen Aktivitätstyp aus Formular/IPC. Akzeptiert Schlüssel und
// deutsche Bezeichnungen, liefert immer den Schlüssel.
function parseActivityType(value) {
  const key = toActivityTypeKey(value);
  if (!key) {
    const shown = typeof value === "string" ? value.trim() : value;
    throw new Error(`Invalid activity type '${shown}'. Allowed: ${ACTIVITY_TYPE_KEYS.join(", ")}`);
  }
  return key;
}

// Wert eines optionalen Aktivitäts-Textfelds aus Formular/IPC.
function parseActivityText(value, name) {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string") throw new Error(`Invalid '${name}'`);
  const trimmed = value.trim();
  if (trimmed.length > MAX_ACTIVITY_TEXT_LENGTH) {
    throw new Error(`'${name}' is too long (max. ${MAX_ACTIVITY_TEXT_LENGTH} characters)`);
  }
  return trimmed || null;
}

// Eingabe für type_detail: typeDetail oder type_detail.
function activityDetailInput(input) {
  return Object.prototype.hasOwnProperty.call(input, "typeDetail") ? input.typeDetail : input.type_detail;
}

function hasActivityDetailInput(input) {
  return Object.prototype.hasOwnProperty.call(input, "typeDetail") || Object.prototype.hasOwnProperty.call(input, "type_detail");
}

function activityView(row) {
  return { ...row, type_label: activityTypeLabel(row) };
}

function normalizeTagRow(row) {
  if (!row || typeof row !== "object") return null;
  return {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    name: typeof row.name === "string" ? row.name : "",
  };
}

function normalizeApplicationTagRow(row) {
  if (!row || typeof row !== "object") return null;
  return {
    application_id: Number(row.application_id) > 0 ? Number(row.application_id) : 0,
    tag_id: Number(row.tag_id) > 0 ? Number(row.tag_id) : 0,
  };
}

function normalizeContactApplicationRow(row) {
  if (!row || typeof row !== "object") return null;
  const contactId = Number(row.contact_id);
  const appId = Number(row.application_id);
  if (!(contactId > 0) || !(appId > 0)) return null;
  return { contact_id: contactId, application_id: appId };
}

function normalizeDocumentRow(row) {
  if (!row || typeof row !== "object") return null;
  const id = Number(row.id);
  const appId = Number(row.application_id);
  if (!(id > 0) || !(appId > 0)) return null;
  if (typeof row.stored_name !== "string" || !row.stored_name) return null;
  return {
    id,
    application_id: appId,
    kind: DOCUMENT_KIND_VALUES.includes(row.kind) ? row.kind : "other",
    original_name: typeof row.original_name === "string" && row.original_name ? row.original_name : row.stored_name,
    stored_name: row.stored_name,
    size: Number(row.size) >= 0 ? Number(row.size) : 0,
    created_at: normalizeDate(row.created_at),
  };
}

function normalizeDate(value, allowNull = false) {
  if (!value && allowNull) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "string" && value) {
    const d = new Date(value);
    if (!Number.isNaN(d.valueOf())) return d.toISOString();
  }
  return allowNull ? null : new Date().toISOString();
}

function ensureSequencesCoverExistingRows(state) {
  const { applications, contacts, activities, tags, companies, documents, proofSubmissions } = state;
  if (proofSubmissions.length) {
    const maxId = Math.max(...proofSubmissions.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextProofSubmissionId) state.meta.nextProofSubmissionId = maxId + 1;
  }
  if (documents.length) {
    const maxId = Math.max(...documents.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextDocumentId) state.meta.nextDocumentId = maxId + 1;
  }
  if (companies.length) {
    const maxId = Math.max(...companies.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextCompanyId) state.meta.nextCompanyId = maxId + 1;
  }
  if (applications.length) {
    const maxId = Math.max(...applications.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextApplicationId) state.meta.nextApplicationId = maxId + 1;
  }
  if (contacts.length) {
    const maxId = Math.max(...contacts.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextContactId) state.meta.nextContactId = maxId + 1;
  }
  if (activities.length) {
    const maxId = Math.max(...activities.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextActivityId) state.meta.nextActivityId = maxId + 1;
  }
  if (tags.length) {
    const maxId = Math.max(...tags.map(row => row.id || 0), 0);
    if (maxId >= state.meta.nextTagId) state.meta.nextTagId = maxId + 1;
  }
}

// Rotiert die Backups: .bak1 ist das jüngste, .bak{BACKUP_COUNT} das älteste.
// Nur eine gültige Hauptdatei wird übernommen, damit kaputte Stände nie ein
// gutes Backup verdrängen.
function rotateBackups(filePath) {
  if (!fs.existsSync(filePath)) return;
  try {
    parseStateFile(filePath);
  } catch {
    return;
  }
  const oldest = backupPath(filePath, BACKUP_COUNT);
  if (fs.existsSync(oldest)) fs.rmSync(oldest, { force: true });
  for (let i = BACKUP_COUNT - 1; i >= 1; i--) {
    const from = backupPath(filePath, i);
    if (fs.existsSync(from)) fs.renameSync(from, backupPath(filePath, i + 1));
  }
  fs.copyFileSync(filePath, backupPath(filePath, 1));
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

function dayKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// ISO-8601-Kalenderwoche (Montag als Wochenbeginn), z. B. "2026-W49".
function isoWeekKey(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = Date.UTC(d.getUTCFullYear(), 0, 1);
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${pad2(week)}`;
}

function dailyBackupPath(filePath, key) {
  return `${filePath}.daily-${key}`;
}

function weeklyBackupPath(filePath, key) {
  return `${filePath}.weekly-${key}`;
}

function pruneTimedBackups(filePath, kind, keep) {
  const dir = path.dirname(filePath);
  const prefix = `${path.basename(filePath)}.${kind}-`;
  let names;
  try {
    names = fs.readdirSync(dir).filter(n => n.startsWith(prefix)).sort();
  } catch {
    return;
  }
  // Die Namen enthalten das Datum und sortieren daher chronologisch.
  for (const name of names.slice(0, Math.max(0, names.length - keep))) {
    fs.rmSync(path.join(dir, name), { force: true });
  }
}

// Legt (höchstens einmal pro Tag bzw. Woche) Kopien des letzten gültigen
// Stands an. Läuft die App wochenlang, entstehen so trotzdem ältere Backups,
// und mehrere Neustarts am selben Tag verdrängen sie nicht.
function ensureTimedBackups(filePath, now) {
  if (!fs.existsSync(filePath)) return;
  const daily = dailyBackupPath(filePath, dayKey(now));
  const weekly = weeklyBackupPath(filePath, isoWeekKey(now));
  if (fs.existsSync(daily) && fs.existsSync(weekly)) return;
  try {
    parseStateFile(filePath);
  } catch {
    return;
  }
  if (!fs.existsSync(daily)) fs.copyFileSync(filePath, daily);
  if (!fs.existsSync(weekly)) fs.copyFileSync(filePath, weekly);
  pruneTimedBackups(filePath, "daily", DAILY_BACKUP_COUNT);
  pruneTimedBackups(filePath, "weekly", WEEKLY_BACKUP_COUNT);
}

function renameWithRetry(from, to) {
  // Unter Windows kann ein Virenscanner die Zieldatei kurz sperren (EPERM/EBUSY).
  let lastErr;
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      fs.renameSync(from, to);
      return;
    } catch (err) {
      lastErr = err;
      if (!["EPERM", "EBUSY", "EACCES"].includes(err.code)) break;
      const until = Date.now() + 20 * (attempt + 1);
      while (Date.now() < until) { /* kurz warten */ }
    }
  }
  throw lastErr;
}

// Schreibt atomar: erst in eine temporäre Datei (inkl. fsync), dann per rename
// über die Zieldatei. Ein Absturz mitten im Schreiben hinterlässt so nie eine
// halbe apptracker.json.
function writeFileAtomic(filePath, payload) {
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  let fd;
  try {
    fd = fs.openSync(tmpPath, "w");
    fs.writeFileSync(fd, payload, "utf8");
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    renameWithRetry(tmpPath, filePath);
  } catch (err) {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch { /* ignore */ }
    }
    try { fs.rmSync(tmpPath, { force: true }); } catch { /* ignore */ }
    throw err;
  }
}

function readOnlyError(db) {
  if (db.recovery && db.recovery.newerSchema) {
    return new Error(
      "Die Datenbankdatei stammt aus einer neueren Version der App. " +
      "Speichern ist deaktiviert, damit keine Daten verloren gehen. Bitte die App aktualisieren."
    );
  }
  return new Error(
    "Die Datenbankdatei ist beschädigt und konnte nicht gesichert werden. " +
    "Speichern ist deaktiviert, damit keine Daten verloren gehen."
  );
}

function persist(db) {
  if (!db || db.memory) return;
  // Innerhalb von runInTransaction wird erst am Ende einmal gespeichert.
  if (db.batchDepth > 0) {
    db.pendingWrite = true;
    return;
  }
  if (db.readOnly) throw readOnlyError(db);
  // Einmal pro Sitzung (vor dem ersten Schreiben) ein Backup des letzten
  // gültigen Stands anlegen.
  if (!db.backupRotated) {
    rotateBackups(db.path);
    db.backupRotated = true;
  }
  // Zeitbasierte Backups: nur einmal pro Kalendertag prüfen (billig bei
  // vielen Schreibvorgängen). Fehler dabei dürfen das Speichern nicht stoppen.
  const now = typeof db.now === "function" ? db.now() : new Date();
  const today = dayKey(now);
  if (db.timedBackupDay !== today) {
    try {
      ensureTimedBackups(db.path, now);
      db.timedBackupDay = today;
    } catch {
      // beim nächsten Speichern erneut versuchen
    }
  }
  const payload = JSON.stringify(db.state, null, 2);
  writeFileAtomic(db.path, payload);
}

// Macht aus einer schreibenden Funktion eine Einheit "alles oder nichts":
// Scheitert das Speichern (gesperrte Datei, Platte voll), bleibt der Stand im
// Speicher unverändert. Innerhalb einer äußeren Transaktion läuft die Funktion
// direkt, dort sorgt die äußere für Rollback und das einmalige Speichern.
function atomic(fn) {
  return function atomicMutation(db, ...args) {
    if (db && db.batchDepth > 0) return fn(db, ...args);
    return runInTransaction(db, d => fn(d, ...args));
  };
}

function assertWritable(db) {
  if (db.readOnly) throw readOnlyError(db);
}

// Führt fn als Einheit aus: Alle Änderungen werden am Ende mit einem einzigen
// Schreibvorgang gespeichert. Wirft fn oder das Speichern, wird der Zustand
// davor wiederhergestellt (alles oder nichts, z. B. beim CSV-Import).
function runInTransaction(db, fn) {
  ensureJsonDb(db);
  assertWritable(db);
  const snapshot = JSON.parse(JSON.stringify(db.state));
  if (!db.batchDepth) db.pendingWrite = false;
  db.batchDepth = (db.batchDepth || 0) + 1;
  let result;
  try {
    result = fn(db);
  } catch (err) {
    db.batchDepth -= 1;
    if (db.batchDepth === 0) db.pendingWrite = false;
    db.state = snapshot;
    throw err;
  }
  db.batchDepth -= 1;
  if (db.batchDepth === 0 && db.pendingWrite) {
    db.pendingWrite = false;
    try {
      persist(db);
    } catch (err) {
      db.state = snapshot;
      throw err;
    }
  }
  return result;
}

// Prüft und normalisiert einen kompletten Datenbestand (z. B. aus einer
// Sicherung) wie beim Laden der Datei. Wirft bei ungültigem Inhalt und bei
// Daten aus einer neueren App-Version.
function stateFromObject(parsed) {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Datei enthält kein gültiges Datenbankobjekt");
  }
  const state = buildState(parsed);
  if (state.meta.schemaVersion > SCHEMA_VERSION) {
    throw new Error(`Die Daten stammen aus einer neueren Version der App (Format ${state.meta.schemaVersion}, unterstützt: ${SCHEMA_VERSION}). Bitte die App aktualisieren.`);
  }
  return state;
}

// Kopie des aktuellen Datenbestands (für Sicherungen).
function exportState(db) {
  ensureJsonDb(db);
  return JSON.parse(JSON.stringify(db.state));
}

// Ersetzt den kompletten Datenbestand (Wiederherstellen einer Sicherung) und
// speichert ihn. Schlägt das Speichern fehl, bleibt der alte Stand erhalten.
function replaceState(db, state) {
  ensureJsonDb(db);
  const next = stateFromObject(state);
  const previous = db.state;
  assertWritable(db);
  db.state = next;
  try {
    persist(db);
  } catch (err) {
    db.state = previous;
    throw err;
  }
  return next;
}

function nextId(state, key) {
  const field = `next${key}Id`;
  state.meta[field] = Number(state.meta[field]) > 0 ? Number(state.meta[field]) : 1;
  const current = state.meta[field];
  state.meta[field] = current + 1;
  return current;
}

function openDatabase(options = {}) {
  const memory = Boolean(options.memory);
  const targetPath = memory ? null : resolveDbPath(options.path);
  const { state, recovery } = loadState(targetPath);
  return {
    driverType: "json",
    memory,
    path: targetPath,
    state,
    recovery,
    readOnly: Boolean(recovery && recovery.readOnly),
    backupRotated: false,
    timedBackupDay: null,
    now: null,
    batchDepth: 0,
  };
}

function seedSampleData(db) {
  ensureJsonDb(db);
  if (db.state.applications.length > 0) return;
  runInTransaction(db, () => seedSampleRows(db));
}

function seedSampleRows(db) {
  const app = createApplication(db, {
    company: "OpenAI",
    role: "Software Engineer",
    status: "applied",
    url: "https://openai.com/careers",
    notes: "Exciting opportunity",
    applied_at: localDayString(),
    channel: "online_portal",
    source: "LinkedIn",
  });
  createContact(db, {
    applicationId: app.id,
    name: "Alex Doe",
    email: "alex@example.com",
    title: "Recruiter",
  });
  createActivity(db, {
    applicationId: app.id,
    type: "phone_interview",
    date: new Date().toISOString(),
    notes: "Intro call",
  });
}

function getStats(db) {
  ensureJsonDb(db);
  return {
    applications: db.state.applications.length,
    contacts: db.state.contacts.length,
    activities: db.state.activities.length,
  };
}

// Firma einer Bewerbung aus company_id (Auswahl) oder company (Name). Ein
// unbekannter Name legt die Firma an. Liefert null, wenn nichts angegeben ist.
function companyForApplicationInput(state, input) {
  const rawId = input.company_id ?? input.companyId;
  if (rawId !== undefined && rawId !== null && rawId !== "") {
    const companyId = toPositiveNumber(rawId);
    const company = companyId ? state.companies.find(row => row.id === companyId) : null;
    if (!company) throw new Error("Company not found");
    return company;
  }
  const name = typeof input.company === "string" ? input.company.replace(/\s+/g, " ").trim() : "";
  if (!name) return null;
  return resolveCompanyByName(state, name);
}

function createApplication(db, input = {}) {
  ensureJsonDb(db);
  const hasCompanyInput = (typeof input.company === "string" && input.company.trim()) ||
    (input.company_id ?? input.companyId) != null;
  if (!hasCompanyInput) throw new Error("'company' is required");
  const role = typeof input.role === "string" ? input.role.trim() : "";
  const status = input.status === undefined || input.status === null || input.status === ""
    ? DEFAULT_STATUS
    : parseStatus(input.status);
  const url = typeof input.url === "string" ? input.url.trim() : "";
  if (url && !isValidHttpUrl(url)) {
    throw new Error("Invalid URL: must start with http(s) and be absolute");
  }
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  const extra = parseApplicationFields(input, true);
  applyClosedAtDefault(extra, null, input);
  const tagNames = Object.prototype.hasOwnProperty.call(input, "tags") ? parseTagNames(input.tags) : [];
  // Erst nach allen Prüfungen, damit eine ungültige Eingabe keine Firma anlegt.
  const company = companyForApplicationInput(db.state, input);
  if (!company) throw new Error("'company' is required");
  const id = nextId(db.state, "Application");
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const row = {
    id,
    company: company.name,
    company_id: company.id,
    role: role || null,
    status,
    url: url || null,
    notes: notes || null,
    ...extra,
    status_history: [statusChange(null, status, nowDate)],
    created_at: now,
    updated_at: now,
  };
  db.state.applications.push(row);
  replaceApplicationTags(db.state, id, tagNames);
  persist(db);
  return { id };
}

function listApplications(db) {
  ensureJsonDb(db);
  const proofs = submissionsByApplication(db.state.proofSubmissions);
  return db.state.applications
    .slice()
    .sort((a, b) => {
      if (a.created_at === b.created_at) return b.id - a.id;
      return new Date(b.created_at) - new Date(a.created_at);
    })
    .map(row => ({
      ...copyApplication(row),
      tags: tagNamesFor(db.state, row.id),
      company_address: companyAddressFor(db.state, row.company_id),
      // Nachweise, in denen die Bewerbung enthalten ist (neueste zuerst).
      proof_submissions: proofs.get(row.id) || [],
    }));
}

// Hält einen Export fest (Review 2, F3). applications: die Bewerbungen, die
// im Nachweis standen (id, applied_at, company, role).
function recordProofSubmission(db, input = {}) {
  ensureJsonDb(db);
  const row = buildSubmission(input);
  row.id = db.state.meta.nextProofSubmissionId;
  db.state.meta.nextProofSubmissionId += 1;
  db.state.proofSubmissions.push(row);
  persist(db);
  return summarizeSubmission(row);
}

// Alle bisherigen Nachweise, neueste zuerst.
function listProofSubmissions(db) {
  ensureJsonDb(db);
  return db.state.proofSubmissions
    .slice()
    .sort((a, b) => (a.exported_at === b.exported_at ? b.id - a.id : a.exported_at < b.exported_at ? 1 : -1))
    .map(row => ({ ...summarizeSubmission(row), application_ids: row.application_ids.slice(), entries: row.entries.map(e => ({ ...e })) }));
}

// Anschrift der Firma für Anzeige und Nachweis, wenn die Bewerbung selbst
// keine (abweichende) Anschrift hat.
function companyAddressFor(state, companyId) {
  const company = companyId ? state.companies.find(row => row.id === companyId) : null;
  return {
    street: company ? company.street : null,
    zip: company ? company.zip : null,
    city: company ? company.city : null,
  };
}

// Kopie ohne gemeinsame Referenzen, damit Aufrufer den Zustand nicht
// versehentlich verändern.
function copyApplication(row) {
  return { ...row, status_history: (row.status_history || []).map(entry => ({ ...entry })) };
}

function deleteApplication(db, id) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  const before = db.state.applications.length;
  db.state.applications = db.state.applications.filter(row => row.id !== appId);
  if (before === db.state.applications.length) {
    return { changes: 0 };
  }
  // Kontakte und Firma bleiben erhalten, nur die Verknüpfungen verschwinden.
  db.state.contactApplications = db.state.contactApplications.filter(row => row.application_id !== appId);
  db.state.activities = db.state.activities.filter(row => row.application_id !== appId);
  db.state.applicationTags = db.state.applicationTags.filter(row => row.application_id !== appId);
  // Dokument-Einträge verschwinden mit; die Dateien entfernt der Aufrufer
  // (electron/main.js) nach dem Speichern aus userData/documents/<id>.
  const documents = db.state.documents.filter(row => row.application_id === appId).length;
  db.state.documents = db.state.documents.filter(row => row.application_id !== appId);
  removeUnusedTags(db.state);
  persist(db);
  return { changes: 1, documents };
}

// Was deleteApplication mit der Bewerbung entfernt: activities werden
// gelöscht, contacts sind die verknüpften Kontakte, die erhalten bleiben und
// nur ihre Verknüpfung verlieren.
function getApplicationDeleteImpact(db, id) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  if (!db.state.applications.some(row => row.id === appId)) return null;
  return {
    contacts: db.state.contactApplications.filter(row => row.application_id === appId).length,
    activities: db.state.activities.filter(row => row.application_id === appId).length,
    documents: db.state.documents.filter(row => row.application_id === appId).length,
    proofs: db.state.proofSubmissions.filter(row => row.application_ids.includes(appId)).length,
  };
}

function updateApplication(db, id, patch = {}) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  const app = db.state.applications.find(row => row.id === appId);
  if (!app) return { changes: 0 };
  let changed = false;
  const hasCompanyId = ["company_id", "companyId"].some(key => Object.prototype.hasOwnProperty.call(patch, key));
  if (hasCompanyId || Object.prototype.hasOwnProperty.call(patch, "company")) {
    if (!hasCompanyId) {
      const name = typeof patch.company === "string" ? patch.company.trim() : "";
      if (!name) throw new Error("'company' cannot be empty");
    }
    // Ein anderer Name ordnet die Bewerbung einer anderen (ggf. neuen) Firma
    // zu; umbenannt wird eine Firma über updateCompany.
    const sameName = !hasCompanyId && companyKey(patch.company) === companyKey(app.company);
    const company = sameName
      ? db.state.companies.find(row => row.id === app.company_id)
      : companyForApplicationInput(db.state, patch);
    if (!company) throw new Error("'company' cannot be empty");
    if (company.id !== app.company_id || company.name !== app.company) {
      app.company_id = company.id;
      app.company = company.name;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "role")) {
    const role = typeof patch.role === "string" ? patch.role.trim() : "";
    const next = role || null;
    if (next !== app.role) {
      app.role = next;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "status")) {
    const status = parseStatus(patch.status);
    if (status !== app.status) {
      // Optional: Datum des Wechsels (Standard jetzt), z. B. wenn die Absage
      // schon vor Tagen per Post kam. Ohne Statuswechsel wird es ignoriert.
      const at = parseStatusChangeDate(patch.status_changed_at);
      if (!Array.isArray(app.status_history)) app.status_history = [];
      app.status_history.push(statusChange(app.status, status, at));
      app.status_history = normalizeStatusHistory(app.status_history);
      app.status = status;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "url")) {
    const url = typeof patch.url === "string" ? patch.url.trim() : "";
    if (url && !isValidHttpUrl(url)) {
      throw new Error("Invalid URL: must start with http(s) and be absolute");
    }
    const next = url || null;
    if (next !== app.url) {
      app.url = next;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "notes")) {
    const notes = typeof patch.notes === "string" ? patch.notes.trim() : "";
    const next = notes || null;
    if (next !== app.notes) {
      app.notes = next;
      changed = true;
    }
  }
  const extra = parseApplicationFields(patch, false);
  applyClosedAtDefault(extra, app, patch);
  for (const [name, value] of Object.entries(extra)) {
    if (value !== app[name]) {
      app[name] = value;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "tags")) {
    if (replaceApplicationTags(db.state, appId, parseTagNames(patch.tags))) changed = true;
  }
  if (!changed) return { changes: 0 };
  app.updated_at = new Date().toISOString();
  persist(db);
  return { changes: 1 };
}

// Korrigiert das Datum eines Eintrags der Statushistorie (F2). index zählt
// in der chronologischen Historie, wie getApplicationFull sie liefert. Der
// Status selbst bleibt unverändert; die Historie wird neu sortiert.
function updateStatusHistoryEntry(db, id, index, at) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  const app = db.state.applications.find(row => row.id === appId);
  if (!app) throw new Error("Application not found");
  const history = Array.isArray(app.status_history) ? app.status_history : [];
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= history.length) throw new Error("Status history entry not found");
  if (at === null || at === undefined || at === "") throw new Error("'status_changed_at' is required");
  const when = parseStatusChangeDate(at);
  const entry = history[i];
  if (entry.at === when.toISOString()) return { changes: 0 };
  entry.at = when.toISOString();
  app.status_history = normalizeStatusHistory(history);
  app.updated_at = new Date().toISOString();
  persist(db);
  return { changes: 1 };
}

// Prüft die zusätzlichen Bewerbungsfelder einer Eingabe. Bei withDefaults
// (Neuanlage) bekommen fehlende Felder ihren Leerwert, sonst kommen nur die
// übergebenen Felder zurück.
function parseApplicationFields(input, withDefaults) {
  const out = {};
  for (const name of APPLICATION_FIELD_NAMES) {
    const spec = APPLICATION_FIELDS[name];
    if (Object.prototype.hasOwnProperty.call(input, name)) {
      out[name] = spec.parse(input[name], name);
    } else if (withDefaults) {
      out[name] = spec.parse(undefined, name);
    }
  }
  return out;
}

// Wird ein Ergebnis eingetragen und kein Abschlussdatum angegeben, gilt der
// heutige Tag als Abschlussdatum.
function applyClosedAtDefault(extra, current, input) {
  if (!extra.result) return;
  if (Object.prototype.hasOwnProperty.call(input, "closed_at")) return;
  if (current && current.closed_at) return;
  extra.closed_at = localDayString();
}

// Tag-Eingabe: Array von Namen oder Text mit Komma/Semikolon als Trenner.
// Leerraum wird zusammengefasst, Doppelte (ohne Groß-/Kleinschreibung)
// entfernt, die erste Schreibweise bleibt.
function parseTagNames(value) {
  if (value === null || value === undefined || value === "") return [];
  let parts;
  if (Array.isArray(value)) parts = value;
  else if (typeof value === "string") parts = value.split(/[,;]/);
  else throw new Error("Invalid tags");
  const out = [];
  const seen = new Set();
  for (const part of parts) {
    if (typeof part !== "string") throw new Error("Invalid tags");
    const name = part.replace(/\s+/g, " ").trim();
    if (!name) continue;
    if (name.length > MAX_TAG_LENGTH) {
      throw new Error(`Ein Tag darf höchstens ${MAX_TAG_LENGTH} Zeichen lang sein.`);
    }
    const key = tagKey(name);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(name);
  }
  if (out.length > MAX_TAGS_PER_APPLICATION) {
    throw new Error(`Höchstens ${MAX_TAGS_PER_APPLICATION} Tags je Bewerbung.`);
  }
  return out;
}

function tagKey(name) {
  return name.toLocaleLowerCase("de-DE");
}

function compareTagNames(a, b) {
  return a.localeCompare(b, "de-DE", { sensitivity: "base" });
}

function tagNamesFor(state, appId) {
  const names = [];
  for (const link of state.applicationTags) {
    if (link.application_id !== appId) continue;
    const tag = state.tags.find(row => row.id === link.tag_id);
    if (tag && tag.name) names.push(tag.name);
  }
  return names.sort(compareTagNames);
}

// Setzt die Tags einer Bewerbung. Vorhandene Tags werden ohne Rücksicht auf
// Groß-/Kleinschreibung wiederverwendet, damit "Remote" und "remote" ein Tag
// bleiben. Liefert true, wenn sich etwas geändert hat.
function replaceApplicationTags(state, appId, names) {
  const before = tagNamesFor(state, appId);
  const sameSet = before.length === names.length &&
    before.every(name => names.some(n => tagKey(n) === tagKey(name)));
  if (sameSet) return false;
  state.applicationTags = state.applicationTags.filter(row => row.application_id !== appId);
  for (const name of names) {
    let tag = state.tags.find(row => tagKey(row.name) === tagKey(name));
    if (!tag) {
      tag = { id: nextId(state, "Tag"), name };
      state.tags.push(tag);
    }
    state.applicationTags.push({ application_id: appId, tag_id: tag.id });
  }
  removeUnusedTags(state);
  return true;
}

// Tags ohne Bewerbung verschwinden, damit Filter und Vorschläge nur
// verwendete Tags zeigen.
function removeUnusedTags(state) {
  const used = new Set(state.applicationTags.map(row => row.tag_id));
  state.tags = state.tags.filter(row => used.has(row.id));
}

// Alle verwendeten Tags mit Anzahl der Bewerbungen, alphabetisch.
function listTags(db) {
  ensureJsonDb(db);
  return db.state.tags
    .map(tag => ({
      id: tag.id,
      name: tag.name,
      count: db.state.applicationTags.filter(row => row.tag_id === tag.id).length,
    }))
    .filter(tag => tag.name && tag.count > 0)
    .sort((a, b) => compareTagNames(a.name, b.name));
}

// --- Firmen (Review Punkt 13) ----------------------------------------------

function compareByName(a, b) {
  return String(a || "").localeCompare(String(b || ""), "de-DE", { sensitivity: "base" });
}

// Prüft die Textfelder einer Firma. Bei withDefaults (Neuanlage) bekommen
// fehlende Felder null, sonst kommen nur die übergebenen Felder zurück.
function parseCompanyFields(input, withDefaults) {
  const out = {};
  for (const name of COMPANY_TEXT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(input, name)) {
      if (withDefaults) out[name] = null;
      continue;
    }
    const value = input[name];
    if (value !== null && value !== undefined && typeof value !== "string") {
      throw new Error(`Invalid value for '${name}'`);
    }
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed.length > MAX_COMPANY_TEXT_LENGTH) throw new Error(`'${name}' is too long`);
    if (name === "website" && trimmed && !isValidHttpUrl(trimmed)) {
      throw new Error("Website must be a valid http(s) URL");
    }
    out[name] = trimmed || null;
  }
  return out;
}

function parseCompanyName(value) {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!name) throw new Error("'name' is required");
  if (name.length > MAX_COMPANY_TEXT_LENGTH) throw new Error("'name' is too long");
  return name;
}

function findCompany(state, id) {
  const companyId = toPositiveNumber(id);
  return companyId ? state.companies.find(row => row.id === companyId) || null : null;
}

// Alle Firmen alphabetisch, mit Anzahl Bewerbungen und Kontakte sowie dem
// letzten Bewerbungsdatum.
function listCompanies(db) {
  ensureJsonDb(db);
  return db.state.companies
    .map(company => {
      const apps = db.state.applications.filter(app => app.company_id === company.id);
      const lastApplied = apps
        .map(app => app.applied_at)
        .filter(Boolean)
        .sort()
        .pop() || null;
      return {
        ...company,
        application_count: apps.length,
        contact_count: db.state.contacts.filter(contact => contact.company_id === company.id).length,
        last_applied_at: lastApplied,
      };
    })
    .sort((a, b) => compareByName(a.name, b.name) || a.id - b.id);
}

function createCompany(db, input = {}) {
  ensureJsonDb(db);
  const name = parseCompanyName(input.name);
  const fields = parseCompanyFields(input, true);
  if (findCompanyByName(db.state, name)) throw new Error(`Die Firma "${name}" gibt es bereits.`);
  const now = new Date().toISOString();
  const id = nextId(db.state, "Company");
  db.state.companies.push({ id, name, ...fields, created_at: now, updated_at: now });
  persist(db);
  return { id, changes: 1 };
}

// Ändert eine Firma. Ein neuer Name gilt auch für alle ihre Bewerbungen.
function updateCompany(db, id, patch = {}) {
  ensureJsonDb(db);
  const companyId = Number(id);
  if (!Number.isFinite(companyId) || companyId <= 0) throw new Error("Invalid id");
  const company = db.state.companies.find(row => row.id === companyId);
  if (!company) return { changes: 0 };
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(patch, "name")) {
    const name = parseCompanyName(patch.name);
    const other = findCompanyByName(db.state, name);
    if (other && other.id !== company.id) throw new Error(`Die Firma "${name}" gibt es bereits.`);
    if (name !== company.name) {
      company.name = name;
      for (const app of db.state.applications) {
        if (app.company_id === company.id) app.company = name;
      }
      changed = true;
    }
  }
  const fields = parseCompanyFields(patch, false);
  for (const [name, value] of Object.entries(fields)) {
    if (value !== company[name]) {
      company[name] = value;
      changed = true;
    }
  }
  if (!changed) return { changes: 0 };
  company.updated_at = new Date().toISOString();
  persist(db);
  return { changes: 1 };
}

// Löscht eine Firma ohne Bewerbungen. Ihre Kontakte bleiben ohne Firma
// erhalten.
function deleteCompany(db, id) {
  ensureJsonDb(db);
  const companyId = Number(id);
  if (!Number.isFinite(companyId) || companyId <= 0) throw new Error("Invalid id");
  const company = db.state.companies.find(row => row.id === companyId);
  if (!company) return { changes: 0 };
  const appCount = db.state.applications.filter(app => app.company_id === companyId).length;
  if (appCount > 0) {
    throw new Error(
      `Die Firma "${company.name}" hat noch ${appCount === 1 ? "eine Bewerbung" : `${appCount} Bewerbungen`} und kann nicht gelöscht werden.`
    );
  }
  db.state.companies = db.state.companies.filter(row => row.id !== companyId);
  for (const contact of db.state.contacts) {
    if (contact.company_id === companyId) contact.company_id = null;
  }
  persist(db);
  return { changes: 1 };
}

// --- Kontakte ---------------------------------------------------------------

function applicationSummary(app) {
  return { id: app.id, company: app.company, role: app.role, status: app.status };
}

function linkedApplicationIds(state, contactId) {
  return state.contactApplications
    .filter(row => row.contact_id === contactId)
    .map(row => row.application_id);
}

// Kontakt mit Firmenname und verknüpften Bewerbungen für die Oberfläche.
function contactView(state, contact) {
  const company = contact.company_id ? state.companies.find(row => row.id === contact.company_id) : null;
  const ids = new Set(linkedApplicationIds(state, contact.id));
  const applications = state.applications
    .filter(app => ids.has(app.id))
    .sort((a, b) => compareByName(a.company, b.company) || a.id - b.id)
    .map(applicationSummary);
  return {
    ...contact,
    company_name: company ? company.name : null,
    application_ids: applications.map(app => app.id),
    applications,
  };
}

function listContacts(db) {
  ensureJsonDb(db);
  return db.state.contacts
    .slice()
    .sort((a, b) => {
      if (a.created_at === b.created_at) return b.id - a.id;
      return new Date(b.created_at) - new Date(a.created_at);
    })
    .map(contact => contactView(db.state, contact));
}

// Bewerbungen eines Kontakts aus application_ids (Liste) oder dem früheren
// Einzelfeld applicationId. undefined, wenn die Eingabe keines davon enthält.
function parseContactApplicationIds(state, input) {
  let raw;
  if (Object.prototype.hasOwnProperty.call(input, "application_ids") || Object.prototype.hasOwnProperty.call(input, "applicationIds")) {
    raw = input.application_ids ?? input.applicationIds;
    if (raw === null || raw === undefined) raw = [];
    if (!Array.isArray(raw)) throw new Error("Invalid application_ids");
  } else if (Object.prototype.hasOwnProperty.call(input, "applicationId") || Object.prototype.hasOwnProperty.call(input, "application_id")) {
    const single = input.applicationId ?? input.application_id;
    if (!toPositiveNumber(single)) throw new Error("Invalid applicationId");
    raw = [single];
  } else {
    return undefined;
  }
  const ids = [];
  for (const value of raw) {
    const appId = toPositiveNumber(value);
    if (!appId) throw new Error("Invalid applicationId");
    if (!state.applications.some(app => app.id === appId)) throw new Error("Application not found");
    if (!ids.includes(appId)) ids.push(appId);
  }
  return ids;
}

// Firma eines Kontakts: null/"" = ohne Firma, undefined = nicht angegeben.
function parseContactCompanyId(state, input) {
  if (!Object.prototype.hasOwnProperty.call(input, "company_id") && !Object.prototype.hasOwnProperty.call(input, "companyId")) {
    return undefined;
  }
  const raw = input.company_id ?? input.companyId;
  if (raw === null || raw === undefined || raw === "") return null;
  const company = findCompany(state, raw);
  if (!company) throw new Error("Company not found");
  return company.id;
}

function setContactApplications(state, contactId, ids) {
  const before = linkedApplicationIds(state, contactId);
  const same = before.length === ids.length && before.every(id => ids.includes(id));
  if (same) return false;
  state.contactApplications = state.contactApplications.filter(row => row.contact_id !== contactId);
  for (const appId of ids) state.contactApplications.push({ contact_id: contactId, application_id: appId });
  return true;
}

function parseContactText(input, name) {
  return typeof input[name] === "string" ? input[name].trim() : "";
}

function createContact(db, input = {}) {
  ensureJsonDb(db);
  const applicationIds = parseContactApplicationIds(db.state, input) || [];
  let companyId = parseContactCompanyId(db.state, input);
  const name = parseContactText(input, "name");
  if (!name) throw new Error("'name' is required");
  const email = parseContactText(input, "email");
  const phone = parseContactText(input, "phone");
  const title = parseContactText(input, "title");
  const linkedin = parseContactText(input, "linkedin");
  if (linkedin && !isValidHttpUrl(linkedin)) {
    throw new Error("LinkedIn must be a valid http(s) URL");
  }
  // Ohne Angabe gehört der Kontakt zur Firma seiner (ersten) Bewerbung.
  if (companyId === undefined) {
    const first = applicationIds.length ? db.state.applications.find(app => app.id === applicationIds[0]) : null;
    companyId = first ? first.company_id : null;
  }
  const id = nextId(db.state, "Contact");
  db.state.contacts.push({
    id,
    company_id: companyId,
    name,
    email: email || null,
    phone: phone || null,
    title: title || null,
    linkedin: linkedin || null,
    created_at: new Date().toISOString(),
  });
  setContactApplications(db.state, id, applicationIds);
  persist(db);
  return { id, changes: 1 };
}

function updateContact(db, id, patch = {}) {
  ensureJsonDb(db);
  const contactId = Number(id);
  if (!Number.isFinite(contactId) || contactId <= 0) throw new Error("Invalid id");
  const contact = db.state.contacts.find(row => row.id === contactId);
  if (!contact) return { changes: 0 };
  const applicationIds = parseContactApplicationIds(db.state, patch);
  const companyId = parseContactCompanyId(db.state, patch);
  const next = {};
  if (Object.prototype.hasOwnProperty.call(patch, "name")) {
    next.name = parseContactText(patch, "name");
    if (!next.name) throw new Error("'name' cannot be empty");
  }
  for (const field of ["email", "phone", "title", "linkedin"]) {
    if (Object.prototype.hasOwnProperty.call(patch, field)) next[field] = parseContactText(patch, field) || null;
  }
  if (next.linkedin && !isValidHttpUrl(next.linkedin)) {
    throw new Error("LinkedIn must be a valid http(s) URL");
  }
  if (companyId !== undefined) next.company_id = companyId;
  let changed = false;
  for (const [field, value] of Object.entries(next)) {
    if (value !== contact[field]) {
      contact[field] = value;
      changed = true;
    }
  }
  if (applicationIds !== undefined && setContactApplications(db.state, contactId, applicationIds)) changed = true;
  if (!changed) return { changes: 0 };
  persist(db);
  return { changes: 1 };
}

function deleteContact(db, id) {
  ensureJsonDb(db);
  const contactId = Number(id);
  if (!Number.isFinite(contactId) || contactId <= 0) throw new Error("Invalid id");
  const before = db.state.contacts.length;
  db.state.contacts = db.state.contacts.filter(row => row.id !== contactId);
  if (before === db.state.contacts.length) {
    return { changes: 0 };
  }
  db.state.contactApplications = db.state.contactApplications.filter(row => row.contact_id !== contactId);
  persist(db);
  return { changes: 1 };
}

// Verknüpft einen vorhandenen Kontakt mit einer Bewerbung (z. B. eine
// Recruiterin, die mehrere Stellen betreut).
function linkContactToApplication(db, contactId, applicationId) {
  ensureJsonDb(db);
  const contact = findById(db.state.contacts, contactId, "Contact");
  const app = findById(db.state.applications, applicationId, "Application");
  if (db.state.contactApplications.some(row => row.contact_id === contact.id && row.application_id === app.id)) {
    return { changes: 0 };
  }
  db.state.contactApplications.push({ contact_id: contact.id, application_id: app.id });
  persist(db);
  return { changes: 1 };
}

// Löst die Verknüpfung; der Kontakt selbst bleibt erhalten.
function unlinkContactFromApplication(db, contactId, applicationId) {
  ensureJsonDb(db);
  const cId = toPositiveNumber(contactId);
  const aId = toPositiveNumber(applicationId);
  if (!cId || !aId) throw new Error("Invalid id");
  const before = db.state.contactApplications.length;
  db.state.contactApplications = db.state.contactApplications.filter(
    row => !(row.contact_id === cId && row.application_id === aId)
  );
  if (before === db.state.contactApplications.length) return { changes: 0 };
  persist(db);
  return { changes: 1 };
}

function findById(rows, id, label) {
  const num = toPositiveNumber(id);
  if (!num) throw new Error("Invalid id");
  const row = rows.find(item => item.id === num);
  if (!row) throw new Error(`${label} not found`);
  return row;
}

function listActivities(db) {
  ensureJsonDb(db);
  return db.state.activities
    .slice()
    .sort((a, b) => {
      if (a.date === b.date) return b.id - a.id;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return new Date(b.date) - new Date(a.date);
    })
    .map(activity => {
      const application = db.state.applications.find(app => app.id === activity.application_id);
      return {
        ...activityView(activity),
        application_company: application ? application.company : null,
        application_role: application ? (application.role ?? null) : null,
      };
    });
}

function createActivity(db, input = {}) {
  ensureJsonDb(db);
  const applicationId = toPositiveNumber(input.applicationId ?? input.application_id);
  if (!applicationId) throw new Error("'applicationId' is required");
  const application = db.state.applications.find(app => app.id === applicationId);
  if (!application) throw new Error("Application not found");
  if (typeof input.type !== "string" || !input.type.trim()) throw new Error("'type' is required");
  const type = parseActivityType(input.type);
  const typeDetail = parseActivityText(activityDetailInput(input), "type_detail");
  const texts = {};
  for (const name of ACTIVITY_TEXT_FIELDS) texts[name] = parseActivityText(input[name], name);
  const dateRaw = typeof input.date === "string" ? input.date.trim() : "";
  if (dateRaw) {
    const parsed = new Date(dateRaw);
    if (Number.isNaN(parsed.valueOf())) throw new Error("Invalid date");
  }
  const notes = typeof input.notes === "string" ? input.notes.trim() : "";
  const id = nextId(db.state, "Activity");
  db.state.activities.push({
    id,
    application_id: applicationId,
    type,
    type_detail: type === OTHER_ACTIVITY_TYPE ? typeDetail : null,
    date: dateRaw ? new Date(dateRaw).toISOString() : null,
    notes: notes || null,
    ...texts,
    created_at: new Date().toISOString(),
  });
  persist(db);
  return { id, changes: 1 };
}

function updateActivity(db, id, patch = {}) {
  ensureJsonDb(db);
  const activityId = Number(id);
  if (!Number.isFinite(activityId) || activityId <= 0) throw new Error("Invalid id");
  const activity = db.state.activities.find(row => row.id === activityId);
  if (!activity) return { changes: 0 };
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(patch, "applicationId") || Object.prototype.hasOwnProperty.call(patch, "application_id")) {
    const raw = patch.applicationId ?? patch.application_id;
    const applicationId = toPositiveNumber(raw);
    if (!applicationId) throw new Error("Invalid applicationId");
    const application = db.state.applications.find(app => app.id === applicationId);
    if (!application) throw new Error("Application not found");
    if (applicationId !== activity.application_id) {
      activity.application_id = applicationId;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "type")) {
    if (typeof patch.type !== "string" || !patch.type.trim()) throw new Error("'type' cannot be empty");
    const type = parseActivityType(patch.type);
    if (type !== activity.type) {
      activity.type = type;
      changed = true;
    }
  }
  // Eigene Bezeichnung gibt es nur bei "Sonstiges"; ein Wechsel auf einen
  // anderen Typ leert sie.
  let nextDetail = activity.type_detail;
  if (hasActivityDetailInput(patch)) nextDetail = parseActivityText(activityDetailInput(patch), "type_detail");
  if (activity.type !== OTHER_ACTIVITY_TYPE) nextDetail = null;
  if (nextDetail !== activity.type_detail) {
    activity.type_detail = nextDetail;
    changed = true;
  }
  for (const name of ACTIVITY_TEXT_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(patch, name)) continue;
    const next = parseActivityText(patch[name], name);
    if (next !== activity[name]) {
      activity[name] = next;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "date")) {
    const dateRaw = typeof patch.date === "string" ? patch.date.trim() : "";
    if (dateRaw) {
      const parsed = new Date(dateRaw);
      if (Number.isNaN(parsed.valueOf())) throw new Error("Invalid date");
      const iso = parsed.toISOString();
      if (iso !== activity.date) {
        activity.date = iso;
        changed = true;
      }
    } else {
      if (activity.date !== null) {
        activity.date = null;
        changed = true;
      }
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "notes")) {
    const notes = typeof patch.notes === "string" ? patch.notes.trim() : "";
    const next = notes || null;
    if (next !== activity.notes) {
      activity.notes = next;
      changed = true;
    }
  }
  if (!changed) return { changes: 0 };
  persist(db);
  return { changes: 1 };
}

function deleteActivity(db, id) {
  ensureJsonDb(db);
  const activityId = Number(id);
  if (!Number.isFinite(activityId) || activityId <= 0) throw new Error("Invalid id");
  const before = db.state.activities.length;
  db.state.activities = db.state.activities.filter(row => row.id !== activityId);
  if (before === db.state.activities.length) {
    return { changes: 0 };
  }
  persist(db);
  return { changes: 1 };
}

function getApplicationFull(db, id) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  const application = db.state.applications.find(row => row.id === appId);
  if (!application) return null;
  const linkedIds = new Set(
    db.state.contactApplications.filter(row => row.application_id === appId).map(row => row.contact_id)
  );
  const contacts = db.state.contacts
    .filter(row => linkedIds.has(row.id))
    .sort((a, b) => a.id - b.id)
    .map(row => contactView(db.state, row));
  // Kontakte der Firma, die noch nicht verknüpft sind (zum schnellen
  // Verknüpfen im Detailpanel).
  const companyContacts = db.state.contacts
    .filter(row => !linkedIds.has(row.id) && row.company_id && row.company_id === application.company_id)
    .sort((a, b) => compareByName(a.name, b.name) || a.id - b.id)
    .map(row => contactView(db.state, row));
  const activities = db.state.activities
    .filter(row => row.application_id === appId)
    .sort((a, b) => {
      if (a.date === b.date) return b.id - a.id;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return new Date(b.date) - new Date(a.date);
    })
    .map(activityView);
  const tags = db.state.applicationTags
    .filter(row => row.application_id === appId)
    .map(row => db.state.tags.find(tag => tag.id === row.tag_id))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(row => ({ ...row }));
  const companyRow = db.state.companies.find(row => row.id === application.company_id);
  // Weitere Bewerbungen bei derselben Firma, neueste zuerst.
  const otherApplications = db.state.applications
    .filter(row => row.id !== appId && row.company_id === application.company_id)
    .sort((a, b) => {
      const da = a.applied_at || a.created_at.slice(0, 10);
      const dbb = b.applied_at || b.created_at.slice(0, 10);
      if (da === dbb) return b.id - a.id;
      return da < dbb ? 1 : -1;
    })
    .map(row => ({
      ...applicationSummary(row),
      applied_at: row.applied_at,
      created_at: row.created_at,
      result: row.result,
      archived: row.archived,
    }));
  return {
    application: {
      ...copyApplication(application),
      proof_submissions: submissionsByApplication(db.state.proofSubmissions).get(appId) || [],
    },
    company: companyRow ? { ...companyRow } : null,
    contacts,
    company_contacts: companyContacts,
    other_applications: otherApplications,
    activities,
    tags,
    documents: documentsForApplication(db.state, appId),
  };
}

// ---------------------------------------------------------------------------
// Dokumente (Review Punkt 14)
//
// Die Datenbank kennt nur Metadaten. Kopieren, Öffnen und Löschen der Dateien
// übernimmt src/documentStore.js im Main-Prozess.

// Ansicht für den Renderer: ohne gespeicherten Dateinamen.
function documentView(row) {
  return {
    id: row.id,
    application_id: row.application_id,
    kind: row.kind,
    original_name: row.original_name,
    size: row.size,
    created_at: row.created_at,
  };
}

function documentsForApplication(state, appId) {
  return state.documents
    .filter(row => row.application_id === appId)
    .sort((a, b) => {
      const ka = DOCUMENT_KIND_VALUES.indexOf(a.kind);
      const kb = DOCUMENT_KIND_VALUES.indexOf(b.kind);
      if (ka !== kb) return ka - kb;
      if (a.created_at === b.created_at) return b.id - a.id;
      return a.created_at < b.created_at ? 1 : -1;
    })
    .map(documentView);
}

function parseDocumentKind(value) {
  if (value === undefined || value === null || value === "") return "other";
  if (typeof value !== "string" || !DOCUMENT_KIND_VALUES.includes(value)) {
    throw new Error(`Invalid document kind. Allowed: ${DOCUMENT_KIND_VALUES.join(", ")}`);
  }
  return value;
}

function listDocuments(db, applicationId) {
  ensureJsonDb(db);
  const appId = toPositiveNumber(applicationId);
  if (!appId) throw new Error("Invalid id");
  return documentsForApplication(db.state, appId);
}

// Vollständiger Eintrag (mit stored_name) für den Main-Prozess.
function getDocument(db, id) {
  ensureJsonDb(db);
  const docId = toPositiveNumber(id);
  if (!docId) throw new Error("Invalid id");
  const row = db.state.documents.find(doc => doc.id === docId);
  return row ? { ...row } : null;
}

// Legt ein Dokument an. storeFile(id) kopiert die Datei und liefert
// { storedName, size }. Scheitert danach das Speichern der Datenbank, wird
// der Eintrag zurückgenommen und der Fehler weitergereicht; die kopierte
// Datei räumt der Aufrufer weg.
function addDocument(db, input = {}, storeFile) {
  ensureJsonDb(db);
  if (typeof storeFile !== "function") throw new Error("storeFile fehlt");
  const appId = toPositiveNumber(input.applicationId ?? input.application_id);
  if (!appId || !db.state.applications.some(row => row.id === appId)) throw new Error("Application not found");
  const kind = parseDocumentKind(input.kind);
  const originalName = typeof input.originalName === "string" ? input.originalName.trim() : "";
  if (!originalName) throw new Error("'originalName' is required");
  if (originalName.length > MAX_DOCUMENT_NAME_LENGTH) throw new Error("'originalName' is too long");
  // Nur lesbare Datenbank: verständliche Meldung, bevor etwas kopiert wird.
  if (db.readOnly) persist(db);
  const id = nextId(db.state, "Document");
  const stored = storeFile(id);
  const row = {
    id,
    application_id: appId,
    kind,
    original_name: originalName,
    stored_name: stored.storedName,
    size: Number(stored.size) >= 0 ? Number(stored.size) : 0,
    created_at: new Date().toISOString(),
  };
  db.state.documents.push(row);
  try {
    persist(db);
  } catch (err) {
    db.state.documents = db.state.documents.filter(doc => doc.id !== id);
    throw err;
  }
  return documentView(row);
}

// Ändert die Art eines Dokuments (z. B. "Sonstiges" -> "Anschreiben").
function updateDocument(db, id, patch = {}) {
  ensureJsonDb(db);
  const docId = toPositiveNumber(id);
  if (!docId) throw new Error("Invalid id");
  const row = db.state.documents.find(doc => doc.id === docId);
  if (!row) return { changes: 0 };
  if (!patch || !Object.prototype.hasOwnProperty.call(patch, "kind")) return { changes: 0 };
  const kind = parseDocumentKind(patch.kind);
  if (kind === row.kind) return { changes: 0 };
  row.kind = kind;
  persist(db);
  return { changes: 1 };
}

// Entfernt den Eintrag und liefert ihn zurück, damit der Aufrufer die Datei
// löschen kann.
function deleteDocument(db, id) {
  ensureJsonDb(db);
  const docId = toPositiveNumber(id);
  if (!docId) throw new Error("Invalid id");
  const row = db.state.documents.find(doc => doc.id === docId);
  if (!row) return null;
  db.state.documents = db.state.documents.filter(doc => doc.id !== docId);
  persist(db);
  return { ...row };
}

function getDocumentKinds() {
  return DOCUMENT_KINDS.map(o => ({ ...o }));
}

function getSettings(db) {
  ensureJsonDb(db);
  return { ...normalizeSettings(db.state.settings) };
}

// Übernimmt nur bekannte Felder; leere Werte löschen eine Angabe.
function updateSettings(db, patch = {}) {
  ensureJsonDb(db);
  if (!patch || typeof patch !== "object") throw new Error("Invalid settings");
  const current = normalizeSettings(db.state.settings);
  const next = { ...current };
  for (const name of TEXT_SETTINGS_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(patch, name)) continue;
    const value = patch[name];
    if (value !== null && value !== undefined && typeof value !== "string") {
      throw new Error(`Invalid value for '${name}'`);
    }
    const trimmed = typeof value === "string" ? value.trim() : "";
    if (trimmed.length > MAX_SETTING_LENGTH) throw new Error(`'${name}' is too long`);
    next[name] = trimmed || null;
  }
  for (const name of NUMBER_SETTINGS_FIELDS) {
    if (!Object.prototype.hasOwnProperty.call(patch, name)) continue;
    const value = parseGoal(patch[name]);
    if (value === undefined) {
      throw new Error(`Das Monatsziel muss eine ganze Zahl zwischen 1 und ${MAX_MONTHLY_GOAL} sein.`);
    }
    next[name] = value;
  }
  const changed = SETTINGS_FIELDS.some(name => next[name] !== current[name]);
  db.state.settings = next;
  if (!changed) return { changes: 0 };
  persist(db);
  return { changes: 1 };
}

function toPositiveNumber(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) return 0;
  return Math.trunc(num);
}

function ensureJsonDb(db) {
  if (!db || db.driverType !== "json" || !db.state) {
    throw new Error("JSON database driver not initialised");
  }
}

module.exports = {
  allowedStatuses,
  getStatusOptions,
  getActivityTypeOptions,
  ACTIVITY_TEXT_FIELDS,
  SCHEMA_VERSION,
  getApplicationFieldOptions,
  BACKUP_COUNT,
  DAILY_BACKUP_COUNT,
  WEEKLY_BACKUP_COUNT,
  resolveDbPath,
  runInTransaction,
  stateFromObject,
  exportState,
  replaceState,
  openDatabase,
  seedSampleData,
  getStats,
  createApplication: atomic(createApplication),
  listApplications,
  recordProofSubmission: atomic(recordProofSubmission),
  listProofSubmissions,
  deleteApplication: atomic(deleteApplication),
  getApplicationDeleteImpact,
  updateApplication: atomic(updateApplication),
  updateStatusHistoryEntry: atomic(updateStatusHistoryEntry),
  listContacts,
  createContact: atomic(createContact),
  updateContact: atomic(updateContact),
  deleteContact: atomic(deleteContact),
  linkContactToApplication: atomic(linkContactToApplication),
  unlinkContactFromApplication: atomic(unlinkContactFromApplication),
  listCompanies,
  createCompany: atomic(createCompany),
  updateCompany: atomic(updateCompany),
  deleteCompany: atomic(deleteCompany),
  listActivities,
  createActivity: atomic(createActivity),
  updateActivity: atomic(updateActivity),
  deleteActivity: atomic(deleteActivity),
  getApplicationFull,
  listTags,
  MAX_TAG_LENGTH,
  MAX_TAGS_PER_APPLICATION,
  SETTINGS_FIELDS,
  MAX_MONTHLY_GOAL,
  getSettings,
  updateSettings: atomic(updateSettings),
  DOCUMENT_KINDS,
  getDocumentKinds,
  listDocuments,
  getDocument,
  addDocument,
  updateDocument: atomic(updateDocument),
  deleteDocument: atomic(deleteDocument),
};
