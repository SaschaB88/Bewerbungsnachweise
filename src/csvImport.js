"use strict";

// CSV-Import von Bewerbungen aus einer bestehenden Excel-Liste.
//
// Ablauf: Datei lesen (UTF-8 oder Windows-1252, wie Excel speichert),
// Trennzeichen erkennen (; , Tab), Spalten anhand der Überschriften
// zuordnen, jede Zeile prüfen und eine Vorschau liefern. Erst nach
// Bestätigung legt importApplications() die Bewerbungen an, alles oder nichts.
//
// Spalten ohne Zuordnung gehen nicht verloren: Ihr Inhalt landet als
// "Spalte: Wert" in den Notizen. Auch der eigene CSV-Nachweis der App lässt
// sich so wieder einlesen.

const {
  CHANNEL_OPTIONS,
  WORK_MODE_OPTIONS,
  EMPLOYMENT_TYPE_OPTIONS,
  RESULT_OPTIONS,
} = require("./applicationFields");
const { toStatusKey, STATUS_OPTIONS } = require("./statusWorkflow");
const { isValidHttpUrl } = require("./httpUrl.mjs");
const { createApplication, runInTransaction, openDatabase, exportState } = require("./db");

const MAX_IMPORT_ROWS = 5000;
const MAX_CSV_BYTES = 20 * 1024 * 1024;

// --- Datei lesen ------------------------------------------------------------

// Excel speichert "CSV UTF-8" mit BOM, "CSV (Trennzeichen-getrennt)" dagegen
// in Windows-1252. Ungültiges UTF-8 wird daher als Windows-1252 gelesen.
function decodeCsvBuffer(buffer) {
  const bytes = buffer instanceof Uint8Array ? buffer : Buffer.from(buffer || "");
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

// Trennzeichen der Kopfzeile: das häufigste von ; , Tab außerhalb von
// Anführungszeichen. Deutsches Excel nutzt ";".
function detectDelimiter(text) {
  const counts = { ";": 0, ",": 0, "\t": 0 };
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && ch in counts) counts[ch]++;
  }
  let best = ";";
  for (const d of ["\t", ",", ";"]) if (counts[d] > counts[best]) best = d;
  return best;
}

// CSV nach RFC 4180: Felder in "..." dürfen Trennzeichen, Zeilenumbrüche und
// verdoppelte Anführungszeichen enthalten. Liefert Zeilen mit Zeilennummer.
function parseCsv(text, delimiter = detectDelimiter(text)) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false;
      } else {
        if (ch === "\n") line++;
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push({ line: rowLine, cells: row });
      row = [];
      field = "";
      line++;
      rowLine = line;
    } else {
      field += ch;
    }
  }
  if (field !== "" || row.length) {
    row.push(field);
    rows.push({ line: rowLine, cells: row });
  }
  return rows.filter(r => r.cells.some(c => c.trim() !== ""));
}

// --- Spalten zuordnen -------------------------------------------------------

function normalizeHeader(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss")
    .replace(/[^a-z0-9]/g, "");
}

// Überschrift (normalisiert) -> Feld. "_ignore" wird weder übernommen noch in
// die Notizen geschrieben (z. B. die laufende Nummer aus dem Nachweis).
const HEADER_ALIASES = {
  company: ["firma", "unternehmen", "arbeitgeber", "arbeitgebername", "company", "employer", "betrieb", "firmenname"],
  role: ["stelle", "position", "rolle", "jobtitel", "titel", "beruf", "stellenbezeichnung", "taetigkeit", "job", "role", "stellenangebot"],
  applied_at: ["datum", "bewerbungsdatum", "beworbenam", "beworben", "gesendetam", "versendetam", "date", "applied", "appliedat", "bewerbungvom"],
  status: ["status", "stand", "bearbeitungsstand"],
  status_or_result: ["ergebnisstand", "ergebnis", "rueckmeldung", "antwort", "result"],
  channel: ["artderbewerbung", "bewerbungsart", "bewerbungsweg", "kanal", "weg", "channel", "art"],
  source: ["fundstelle", "quelle", "gefundenueber", "gefundenbei", "jobboerse", "portal", "source"],
  url: ["link", "url", "stellenlink", "anzeige", "stellenanzeige", "website", "webseite"],
  location: ["arbeitsort", "einsatzort", "standort", "location"],
  employer_street: ["strasse", "strasseundhausnummer", "anschrift", "adresse", "street"],
  employer_zip: ["plz", "postleitzahl", "zip"],
  employer_city: ["ort", "stadt", "city"],
  reference_number: ["kennziffer", "referenznummer", "referenz", "stellennummer", "chiffre", "aktenzeichen"],
  placement_proposal: ["vermittlungsvorschlag", "vv"],
  vv_number: ["vvnummer", "vvnr", "vermittlungsvorschlagnummer"],
  work_mode: ["arbeitsmodell", "remote", "homeoffice", "vorortremote"],
  employment_type: ["anstellungsart", "beschaeftigungsart", "arbeitszeit", "vertragsart"],
  salary_range: ["gehalt", "gehaltsrahmen", "gehaltsvorstellung", "salary"],
  deadline: ["bewerbungsschluss", "bewerbungsfrist", "frist", "deadline"],
  follow_up_at: ["nachfassen", "nachfassenam", "wiedervorlage"],
  tags: ["tags", "schlagworte", "stichworte", "kategorie"],
  notes: ["notizen", "notiz", "bemerkung", "bemerkungen", "kommentar", "anmerkungen", "anmerkung", "notes", "info"],
  _ignore: ["lfdnr", "nr", "nummer", "id"],
};

const FIELD_LABELS = {
  company: "Unternehmen",
  role: "Stelle",
  applied_at: "Beworben am",
  status: "Status",
  status_or_result: "Status / Ergebnis",
  channel: "Art der Bewerbung",
  source: "Fundstelle",
  url: "Link",
  location: "Arbeitsort",
  employer_street: "Straße",
  employer_zip: "PLZ",
  employer_city: "Ort",
  reference_number: "Kennziffer",
  placement_proposal: "Vermittlungsvorschlag",
  vv_number: "VV-Nummer",
  work_mode: "Vor Ort / Remote",
  employment_type: "Anstellungsart",
  salary_range: "Gehaltsrahmen",
  deadline: "Bewerbungsschluss",
  follow_up_at: "Nachfassen am",
  tags: "Tags",
  notes: "Notizen",
  _ignore: "wird ignoriert",
};

const ALIAS_TO_FIELD = new Map();
for (const [fieldName, aliases] of Object.entries(HEADER_ALIASES)) {
  for (const alias of aliases) ALIAS_TO_FIELD.set(alias, fieldName);
}

// Ordnet jeder Spalte ein Feld zu. Jedes Feld nur einmal (erste Spalte
// gewinnt), weitere Spalten mit gleichem Ziel gehen in die Notizen.
function mapColumns(headers) {
  const used = new Set();
  return headers.map((header, index) => {
    const name = String(header || "").trim();
    let fieldName = ALIAS_TO_FIELD.get(normalizeHeader(name)) || null;
    if (fieldName && fieldName !== "_ignore" && fieldName !== "notes" && used.has(fieldName)) fieldName = null;
    if (fieldName) used.add(fieldName);
    return { index, header: name || `Spalte ${index + 1}`, field: fieldName, label: fieldName ? FIELD_LABELS[fieldName] : null };
  });
}

// --- Werte umwandeln --------------------------------------------------------

function pad2(n) {
  return String(n).padStart(2, "0");
}

function validDay(y, m, d) {
  const check = new Date(Date.UTC(y, m - 1, d));
  return check.getUTCFullYear() === y && check.getUTCMonth() === m - 1 && check.getUTCDate() === d;
}

// Datum aus Excel: 18.11.2026, 18.11.26, 2026-11-18, 18/11/2026, auch mit
// Uhrzeit dahinter. null bei leerem Wert, undefined bei ungültigem.
function parseImportDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(raw);
  let y, mo, d;
  if (m) {
    [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})(?:\s.*)?$/.exec(raw);
    if (!m) return undefined;
    [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (m[3].length === 2) y += 2000;
  }
  if (!validDay(y, mo, d)) return undefined;
  return `${y}-${pad2(mo)}-${pad2(d)}`;
}

function looseKey(value) {
  return normalizeHeader(value);
}

function matchOption(options, value, extra = {}) {
  const key = looseKey(value);
  if (!key) return null;
  if (Object.prototype.hasOwnProperty.call(extra, key)) return extra[key];
  const hit = options.find(o => looseKey(o.value) === key || looseKey(o.label) === key);
  return hit ? hit.value : undefined;
}

const CHANNEL_ALIASES = {
  online: "online_portal", onlineportal: "online_portal", portal: "online_portal", onlinebewerbung: "online_portal",
  bewerbungsportal: "online_portal", webformular: "online_portal", formular: "online_portal", internet: "online_portal",
  mail: "email", email: "email", emailbewerbung: "email",
  schriftlich: "post", brief: "post", postalisch: "post",
  persoenlich: "in_person", vorort: "in_person",
  telefon: "phone", telefonisch: "phone", anruf: "phone",
};

const STATUS_ALIASES = {
  offen: "applied", versendet: "applied", gesendet: "applied", abgeschickt: "applied", beworben: "applied", laeuft: "applied",
  geplant: "planned", entwurf: "planned",
  eingangsbestaetigung: "acknowledged", bestaetigt: "acknowledged",
  einladung: "interview", gespraech: "interview", vorstellungsgespraech: "interview", interview: "interview",
  angebot: "offer", zusage: "hired", eingestellt: "hired",
  absage: "rejected", abgelehnt: "rejected", absageerhalten: "rejected",
  zurueckgezogen: "withdrawn",
  keinerueckmeldung: "no_response", keineantwort: "no_response",
  zurueckgestellt: "on_hold", pausiert: "on_hold",
};

const RESULT_ALIASES = {
  zusage: "offer_accepted", einstellung: "offer_accepted", zusageeinstellung: "offer_accepted",
  absage: "rejected", abgelehnt: "rejected",
};

const WORK_MODE_ALIASES = { vorort: "onsite", praesenz: "onsite", homeoffice: "remote", mobil: "remote" };
const EMPLOYMENT_ALIASES = { vz: "full_time", tz: "part_time", azubi: "apprenticeship", minijob: "mini_job", freelancer: "freelance" };

function parseYesNo(value) {
  const key = looseKey(value);
  if (!key) return { value: false };
  if (["ja", "x", "yes", "true", "1", "j", "wahr"].includes(key)) return { value: true };
  if (["nein", "no", "false", "0", "n", "falsch", "-"].includes(key)) return { value: false };
  // "Ja, Nr. 123" aus dem eigenen Nachweis
  const m = /^ja\b[,\s]*(?:nr\.?\s*)?(.*)$/i.exec(String(value).trim());
  if (m) return { value: true, vvNumber: m[1].trim() || null };
  return { value: undefined };
}

// Status bzw. Ergebnis aus einem Text wie "Absage erhalten (03.11.2026)".
function parseStatusOrResult(value) {
  const raw = String(value || "").trim();
  if (!raw) return {};
  const dateMatch = /\((\d{1,2}\.\d{1,2}\.\d{2,4})\)\s*$/.exec(raw);
  const text = dateMatch ? raw.slice(0, dateMatch.index).trim() : raw;
  const closedAt = dateMatch ? parseImportDate(dateMatch[1]) || null : null;
  const result = matchOption(RESULT_OPTIONS, text, RESULT_ALIASES);
  const status = toStatusKey(text) || matchOption(STATUS_OPTIONS, text, STATUS_ALIASES);
  if (result) {
    const out = { result, status: status || resultStatus(result) };
    if (closedAt) out.closed_at = closedAt;
    return out;
  }
  if (status) return { status };
  return { unknown: text };
}

function resultStatus(result) {
  return { offer_accepted: "hired", rejected: "rejected", withdrawn: "withdrawn", no_response: "no_response" }[result];
}

// Wandelt eine CSV-Zeile in eine Eingabe für createApplication um.
// Liefert { input, errors, warnings, extraNotes }.
function rowToInput(cells, columns) {
  const input = {};
  const errors = [];
  const warnings = [];
  const extraNotes = [];
  const notes = [];
  // Ein führendes Hochkomma vor = + - @ stammt aus dem Formelschutz beim
  // CSV-Export (auch dem eigenen) und gehört nicht zum Wert.
  const cell = idx => String(cells[idx] ?? "").trim().replace(/^'(?=[=+\-@])/, "");

  for (const col of columns) {
    const value = cell(col.index);
    if (!value) continue;
    const label = col.label || col.header;
    switch (col.field) {
      case "_ignore":
        break;
      case "company":
      case "role":
      case "source":
      case "location":
      case "employer_street":
      case "employer_zip":
      case "employer_city":
      case "reference_number":
      case "vv_number":
      case "salary_range":
        input[col.field] = value;
        break;
      case "notes":
        notes.push(value);
        break;
      case "tags":
        input.tags = value.split(/[,;|]/).map(s => s.trim()).filter(Boolean);
        break;
      case "applied_at":
      case "deadline":
      case "follow_up_at": {
        const day = parseImportDate(value);
        if (day === undefined) errors.push(`${label}: „${value}“ ist kein gültiges Datum`);
        else input[col.field] = day;
        break;
      }
      case "status": {
        const parsed = parseStatusOrResult(value);
        if (parsed.status) Object.assign(input, parsed);
        else {
          warnings.push(`${label}: „${value}“ unbekannt, in Notizen übernommen`);
          extraNotes.push(`${col.header}: ${value}`);
        }
        break;
      }
      case "status_or_result": {
        const parsed = parseStatusOrResult(value);
        if (parsed.status || parsed.result) {
          if (!input.status || parsed.result) Object.assign(input, parsed);
        } else {
          warnings.push(`${label}: „${value}“ unbekannt, in Notizen übernommen`);
          extraNotes.push(`${col.header}: ${value}`);
        }
        break;
      }
      case "channel": {
        const v = matchOption(CHANNEL_OPTIONS, value, CHANNEL_ALIASES);
        if (v) input.channel = v;
        else {
          warnings.push(`${label}: „${value}“ unbekannt, in Notizen übernommen`);
          extraNotes.push(`${col.header}: ${value}`);
        }
        break;
      }
      case "work_mode":
      case "employment_type": {
        const options = col.field === "work_mode" ? WORK_MODE_OPTIONS : EMPLOYMENT_TYPE_OPTIONS;
        const aliases = col.field === "work_mode" ? WORK_MODE_ALIASES : EMPLOYMENT_ALIASES;
        const v = matchOption(options, value, aliases);
        if (v) input[col.field] = v;
        else extraNotes.push(`${col.header}: ${value}`);
        break;
      }
      case "placement_proposal": {
        const parsed = parseYesNo(value);
        if (parsed.value === undefined) extraNotes.push(`${col.header}: ${value}`);
        else {
          input.placement_proposal = parsed.value;
          if (parsed.vvNumber && !input.vv_number) input.vv_number = parsed.vvNumber;
        }
        break;
      }
      case "url":
        if (isValidHttpUrl(value)) input.url = value;
        else if (/^www\.\S+$/i.test(value)) input.url = `https://${value}`;
        else extraNotes.push(`${col.header}: ${value}`);
        break;
      default:
        extraNotes.push(`${col.header}: ${value}`);
    }
  }

  if (!input.company) errors.push("Unternehmen fehlt");
  // Ohne Status gilt eine Zeile mit Bewerbungsdatum als abgeschickt.
  if (!input.status) input.status = input.applied_at ? "applied" : "planned";
  const allNotes = [...notes, ...extraNotes];
  if (allNotes.length) input.notes = allNotes.join("\n");
  return { input, errors, warnings };
}

function duplicateKey(company, role, appliedAt) {
  return [looseKey(company), looseKey(role), appliedAt || ""].join("|");
}

// Vorschau für die Oberfläche. Mit db werden Doppelte erkannt (gleiche Firma,
// Stelle und Bewerbungsdatum, z. B. wenn dieselbe Liste zweimal importiert
// wird) und alle Zeilen probehalber in einer Kopie im Speicher angelegt, damit
// die Vorschau dieselben Fehler zeigt wie der echte Import.
function buildImportPreview(text, db = null) {
  const existingApplications = db ? db.state.applications : [];
  const delimiter = detectDelimiter(text);
  const parsed = parseCsv(text, delimiter);
  if (!parsed.length) throw new Error("Die CSV-Datei enthält keine Daten.");
  const [header, ...body] = parsed;
  if (body.length > MAX_IMPORT_ROWS) throw new Error(`Die Datei hat zu viele Zeilen (höchstens ${MAX_IMPORT_ROWS}).`);
  const columns = mapColumns(header.cells);
  if (!columns.some(c => c.field === "company")) {
    throw new Error("Keine Spalte für das Unternehmen gefunden. Die erste Zeile braucht Überschriften, z. B. „Firma“, „Stelle“, „Datum“.");
  }
  const known = new Set(existingApplications.map(a => duplicateKey(a.company, a.role, a.applied_at)));
  const rows = body.map(({ line, cells }) => {
    const { input, errors, warnings } = rowToInput(cells, columns);
    let duplicate = false;
    if (!errors.length) {
      const key = duplicateKey(input.company, input.role, input.applied_at);
      duplicate = known.has(key);
      known.add(key);
    }
    return { line, input, errors, warnings, duplicate };
  });
  if (db) {
    const trial = openDatabase({ memory: true });
    trial.state = exportState(db);
    for (const row of rows) {
      if (row.errors.length || row.duplicate) continue;
      try {
        createApplication(trial, row.input);
      } catch (err) {
        row.errors.push(err && err.message ? err.message : String(err));
      }
    }
  }
  const importable = rows.filter(r => !r.errors.length && !r.duplicate);
  return {
    delimiter,
    columns,
    rows,
    counts: {
      total: rows.length,
      importable: importable.length,
      errors: rows.filter(r => r.errors.length).length,
      duplicates: rows.filter(r => r.duplicate).length,
    },
  };
}

// Legt alle importierbaren Zeilen an (ohne Fehler und Doppelte). Alles oder
// nichts: Scheitert eine Zeile, bleibt die Datenbank unverändert.
function importApplications(db, preview) {
  const rows = (preview && Array.isArray(preview.rows) ? preview.rows : []).filter(r => !r.errors.length && !r.duplicate);
  if (!rows.length) return { imported: 0, ids: [] };
  const ids = runInTransaction(db, () => rows.map(row => {
    try {
      return createApplication(db, row.input).id;
    } catch (err) {
      throw new Error(`Zeile ${row.line}: ${err && err.message ? err.message : err}`);
    }
  }));
  return { imported: ids.length, ids };
}

module.exports = {
  MAX_IMPORT_ROWS,
  MAX_CSV_BYTES,
  decodeCsvBuffer,
  detectDelimiter,
  parseCsv,
  mapColumns,
  parseImportDate,
  rowToInput,
  buildImportPreview,
  importApplications,
};
