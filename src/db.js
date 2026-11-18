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
  getStatusOptions,
} = require("./statusWorkflow");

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
const SCHEMA_VERSION = 6;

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
  },
  settings: {},
  applications: [],
  contacts: [],
  activities: [],
  tags: [],
  applicationTags: [],
});

function deepCloneState() {
  return {
    meta: { ...DEFAULT_STATE.meta },
    settings: emptySettings(),
    applications: [],
    contacts: [],
    activities: [],
    tags: [],
    applicationTags: [],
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
    };
  }
  state.settings = normalizeSettings(parsed.settings);
  if (Array.isArray(parsed.applications)) state.applications = parsed.applications.map(normalizeApplicationRow).filter(Boolean);
  if (Array.isArray(parsed.contacts)) state.contacts = parsed.contacts.map(normalizeContactRow).filter(Boolean);
  if (Array.isArray(parsed.activities)) state.activities = parsed.activities.map(normalizeActivityRow).filter(Boolean);
  if (Array.isArray(parsed.tags)) state.tags = parsed.tags.map(normalizeTagRow).filter(Boolean);
  if (Array.isArray(parsed.applicationTags)) state.applicationTags = parsed.applicationTags.map(normalizeApplicationTagRow).filter(Boolean);
  ensureSequencesCoverExistingRows(state);
  migrateState(state, fileVersion);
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
function migrateState(state, fromVersion) {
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
}

function backupPath(filePath, index) {
  return `${filePath}.bak${index}`;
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
    created_at: createdAt,
    updated_at: normalizeDate(row.updated_at || createdAt),
  };
}

function normalizeContactRow(row) {
  if (!row || typeof row !== "object") return null;
  return {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    application_id: Number(row.application_id) > 0 ? Number(row.application_id) : 0,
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
  return {
    id: Number(row.id) > 0 ? Number(row.id) : 0,
    application_id: Number(row.application_id) > 0 ? Number(row.application_id) : 0,
    type: typeof row.type === "string" ? row.type : "",
    date: normalizeDate(row.date, true),
    notes: typeof row.notes === "string" && row.notes ? row.notes : null,
    created_at: normalizeDate(row.created_at),
  };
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
  const { applications, contacts, activities, tags } = state;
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

function persist(db) {
  if (!db || db.memory) return;
  if (db.readOnly) {
    if (db.recovery && db.recovery.newerSchema) {
      throw new Error(
        "Die Datenbankdatei stammt aus einer neueren Version der App. " +
        "Speichern ist deaktiviert, damit keine Daten verloren gehen. Bitte die App aktualisieren."
      );
    }
    throw new Error(
      "Die Datenbankdatei ist beschädigt und konnte nicht gesichert werden. " +
      "Speichern ist deaktiviert, damit keine Daten verloren gehen."
    );
  }
  // Einmal pro Sitzung (vor dem ersten Schreiben) ein Backup des letzten
  // gültigen Stands anlegen.
  if (!db.backupRotated) {
    rotateBackups(db.path);
    db.backupRotated = true;
  }
  const payload = JSON.stringify(db.state, null, 2);
  writeFileAtomic(db.path, payload);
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
  };
}

function seedSampleData(db) {
  ensureJsonDb(db);
  if (db.state.applications.length > 0) return;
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
    type: "Phone Screen",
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

function createApplication(db, input = {}) {
  ensureJsonDb(db);
  const company = typeof input.company === "string" ? input.company.trim() : "";
  if (!company) throw new Error("'company' is required");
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
  const id = nextId(db.state, "Application");
  const nowDate = new Date();
  const now = nowDate.toISOString();
  const row = {
    id,
    company,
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
  return db.state.applications
    .slice()
    .sort((a, b) => {
      if (a.created_at === b.created_at) return b.id - a.id;
      return new Date(b.created_at) - new Date(a.created_at);
    })
    .map(row => ({ ...copyApplication(row), tags: tagNamesFor(db.state, row.id) }));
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
  db.state.contacts = db.state.contacts.filter(row => row.application_id !== appId);
  db.state.activities = db.state.activities.filter(row => row.application_id !== appId);
  db.state.applicationTags = db.state.applicationTags.filter(row => row.application_id !== appId);
  removeUnusedTags(db.state);
  persist(db);
  return { changes: 1 };
}

// Counts the records that deleteApplication would remove along with the application.
function getApplicationDeleteImpact(db, id) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  if (!db.state.applications.some(row => row.id === appId)) return null;
  return {
    contacts: db.state.contacts.filter(row => row.application_id === appId).length,
    activities: db.state.activities.filter(row => row.application_id === appId).length,
  };
}

function updateApplication(db, id, patch = {}) {
  ensureJsonDb(db);
  const appId = Number(id);
  if (!Number.isFinite(appId) || appId <= 0) throw new Error("Invalid id");
  const app = db.state.applications.find(row => row.id === appId);
  if (!app) return { changes: 0 };
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(patch, "company")) {
    const company = typeof patch.company === "string" ? patch.company.trim() : "";
    if (!company) throw new Error("'company' cannot be empty");
    if (company !== app.company) {
      app.company = company;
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
      if (!Array.isArray(app.status_history)) app.status_history = [];
      app.status_history.push(statusChange(app.status, status));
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

function listContacts(db) {
  ensureJsonDb(db);
  return db.state.contacts
    .slice()
    .sort((a, b) => {
      if (a.created_at === b.created_at) return b.id - a.id;
      return new Date(b.created_at) - new Date(a.created_at);
    })
    .map(contact => {
      const application = db.state.applications.find(app => app.id === contact.application_id);
      return {
        ...contact,
        application_company: application ? application.company : null,
        application_role: application ? application.role : null,
      };
    });
}

function createContact(db, input = {}) {
  ensureJsonDb(db);
  const applicationId = toPositiveNumber(input.applicationId ?? input.application_id);
  if (!applicationId) throw new Error("'applicationId' is required");
  const application = db.state.applications.find(app => app.id === applicationId);
  if (!application) throw new Error("Application not found");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name) throw new Error("'name' is required");
  const email = typeof input.email === "string" ? input.email.trim() : "";
  const phone = typeof input.phone === "string" ? input.phone.trim() : "";
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const linkedin = typeof input.linkedin === "string" ? input.linkedin.trim() : "";
  if (linkedin && !isValidHttpUrl(linkedin)) {
    throw new Error("LinkedIn must be a valid http(s) URL");
  }
  const id = nextId(db.state, "Contact");
  db.state.contacts.push({
    id,
    application_id: applicationId,
    name,
    email: email || null,
    phone: phone || null,
    title: title || null,
    linkedin: linkedin || null,
    created_at: new Date().toISOString(),
  });
  persist(db);
  return { id, changes: 1 };
}

function updateContact(db, id, patch = {}) {
  ensureJsonDb(db);
  const contactId = Number(id);
  if (!Number.isFinite(contactId) || contactId <= 0) throw new Error("Invalid id");
  const contact = db.state.contacts.find(row => row.id === contactId);
  if (!contact) return { changes: 0 };
  let changed = false;
  if (Object.prototype.hasOwnProperty.call(patch, "applicationId") || Object.prototype.hasOwnProperty.call(patch, "application_id")) {
    const raw = patch.applicationId ?? patch.application_id;
    const applicationId = toPositiveNumber(raw);
    if (!applicationId) throw new Error("Invalid applicationId");
    const application = db.state.applications.find(app => app.id === applicationId);
    if (!application) throw new Error("Application not found");
    if (applicationId !== contact.application_id) {
      contact.application_id = applicationId;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "name")) {
    const name = typeof patch.name === "string" ? patch.name.trim() : "";
    if (!name) throw new Error("'name' cannot be empty");
    if (name !== contact.name) {
      contact.name = name;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "email")) {
    const email = typeof patch.email === "string" ? patch.email.trim() : "";
    const next = email || null;
    if (next !== contact.email) {
      contact.email = next;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "phone")) {
    const phone = typeof patch.phone === "string" ? patch.phone.trim() : "";
    const next = phone || null;
    if (next !== contact.phone) {
      contact.phone = next;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "title")) {
    const title = typeof patch.title === "string" ? patch.title.trim() : "";
    const next = title || null;
    if (next !== contact.title) {
      contact.title = next;
      changed = true;
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, "linkedin")) {
    const linkedin = typeof patch.linkedin === "string" ? patch.linkedin.trim() : "";
    if (linkedin && !isValidHttpUrl(linkedin)) {
      throw new Error("LinkedIn must be a valid http(s) URL");
    }
    const next = linkedin || null;
    if (next !== contact.linkedin) {
      contact.linkedin = next;
      changed = true;
    }
  }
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
  persist(db);
  return { changes: 1 };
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
        ...activity,
        application_company: application ? application.company : null,
      };
    });
}

function createActivity(db, input = {}) {
  ensureJsonDb(db);
  const applicationId = toPositiveNumber(input.applicationId ?? input.application_id);
  if (!applicationId) throw new Error("'applicationId' is required");
  const application = db.state.applications.find(app => app.id === applicationId);
  if (!application) throw new Error("Application not found");
  const type = typeof input.type === "string" ? input.type.trim() : "";
  if (!type) throw new Error("'type' is required");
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
    date: dateRaw ? new Date(dateRaw).toISOString() : null,
    notes: notes || null,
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
    const type = typeof patch.type === "string" ? patch.type.trim() : "";
    if (!type) throw new Error("'type' cannot be empty");
    if (type !== activity.type) {
      activity.type = type;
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
  const contacts = db.state.contacts
    .filter(row => row.application_id === appId)
    .sort((a, b) => a.id - b.id)
    .map(row => ({ ...row }));
  const activities = db.state.activities
    .filter(row => row.application_id === appId)
    .sort((a, b) => {
      if (a.date === b.date) return b.id - a.id;
      if (!a.date) return 1;
      if (!b.date) return -1;
      return new Date(b.date) - new Date(a.date);
    })
    .map(row => ({ ...row }));
  const tags = db.state.applicationTags
    .filter(row => row.application_id === appId)
    .map(row => db.state.tags.find(tag => tag.id === row.tag_id))
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(row => ({ ...row }));
  return {
    application: copyApplication(application),
    contacts,
    activities,
    tags,
  };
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

function isValidHttpUrl(value) {
  if (!value) return false;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function ensureJsonDb(db) {
  if (!db || db.driverType !== "json" || !db.state) {
    throw new Error("JSON database driver not initialised");
  }
}

module.exports = {
  allowedStatuses,
  getStatusOptions,
  SCHEMA_VERSION,
  getApplicationFieldOptions,
  BACKUP_COUNT,
  resolveDbPath,
  openDatabase,
  seedSampleData,
  getStats,
  createApplication,
  listApplications,
  deleteApplication,
  getApplicationDeleteImpact,
  updateApplication,
  listContacts,
  createContact,
  updateContact,
  deleteContact,
  listActivities,
  createActivity,
  updateActivity,
  deleteActivity,
  getApplicationFull,
  listTags,
  MAX_TAG_LENGTH,
  MAX_TAGS_PER_APPLICATION,
  SETTINGS_FIELDS,
  MAX_MONTHLY_GOAL,
  getSettings,
  updateSettings,
};
