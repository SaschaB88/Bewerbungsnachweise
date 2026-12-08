"use strict";

// Status-Workflow (Review Punkt 8): stabile Status-Schlüssel, Statushistorie
// und der Vorschlag "Keine Rückmeldung" für Bewerbungen ohne Antwort.
//
// Gespeichert werden nur die Schlüssel (z. B. "interview"). Die deutschen
// Bezeichnungen sind reine Anzeige und können sich ändern, ohne dass Daten
// oder CSS-Klassen angepasst werden müssen.
//
// Rein (kein Electron), damit testbar.

// Die Liste selbst steht in src/statusOptions.json, damit Main-Prozess und
// Renderer (Ersatzliste, falls IPC nicht antwortet) dieselbe Quelle nutzen.
const STATUS_OPTIONS = Object.freeze(require("./statusOptions.json").map(o => Object.freeze({ ...o })));

const STATUS_KEYS = Object.freeze(STATUS_OPTIONS.map(o => o.value));
const DEFAULT_STATUS = "planned";

// Deutsche Anzeigetexte bis Schema-Version 4. "Abgelehnt" war nicht nach
// Richtung unterschieden; die Absage durch die Firma ist der häufige Fall.
const LEGACY_STATUS_KEYS = Object.freeze({
  "Geplant": "planned",
  "Beworben": "applied",
  "Vorstellungsgespräch": "interview",
  "Angebot": "offer",
  "Eingestellt": "hired",
  "Abgelehnt": "rejected",
  "Zurückgestellt": "on_hold",
});

// Status, in denen eine Antwort der Firma aussteht. Nur hier wird
// "Keine Rückmeldung" vorgeschlagen.
const AWAITING_RESPONSE = Object.freeze(["applied", "acknowledged"]);

// Nach so vielen Tagen ohne Statuswechsel und ohne Aktivität gilt eine
// Bewerbung als unbeantwortet (6 Wochen).
const NO_RESPONSE_AFTER_DAYS = 42;

const DAY_MS = 24 * 60 * 60 * 1000;

// Schlüssel zu einem Wert: akzeptiert Schlüssel und die früheren bzw.
// aktuellen deutschen Bezeichnungen. undefined, wenn unbekannt.
function toStatusKey(value) {
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (STATUS_KEYS.includes(raw)) return raw;
  if (Object.prototype.hasOwnProperty.call(LEGACY_STATUS_KEYS, raw)) return LEGACY_STATUS_KEYS[raw];
  const byLabel = STATUS_OPTIONS.find(o => o.label === raw);
  return byLabel ? byLabel.value : undefined;
}

function statusLabel(key) {
  const hit = STATUS_OPTIONS.find(o => o.value === key);
  return hit ? hit.label : key || "";
}

function getStatusOptions() {
  return STATUS_OPTIONS.map(o => ({ ...o }));
}

function isValidTimestamp(value) {
  return typeof value === "string" && value !== "" && !Number.isNaN(new Date(value).valueOf());
}

// Bereinigt eine gespeicherte Statushistorie: nur Einträge mit gültigem
// Zielstatus und Zeitstempel, chronologisch sortiert.
function normalizeStatusHistory(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .map(entry => {
      if (!entry || typeof entry !== "object") return null;
      const to = toStatusKey(entry.to);
      if (!to || !isValidTimestamp(entry.at)) return null;
      const from = entry.from === null || entry.from === undefined ? null : toStatusKey(entry.from) || null;
      return { from, to, at: new Date(entry.at).toISOString() };
    })
    .filter(Boolean)
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
}

function statusChange(from, to, at = new Date()) {
  return { from: from || null, to, at: at.toISOString() };
}

// Zeitpunkt eines Statuswechsels aus der Eingabe (F2). Leer = jetzt.
// "JJJJ-MM-TT": heute gilt als jetzt, ein früherer Tag als 12:00 Uhr
// Ortszeit (bleibt in jeder Zeitzone am selben Kalendertag). Auch ein
// ISO-Zeitstempel wird akzeptiert. Ungültige Werte und Zeitpunkte in der
// Zukunft werfen; name steht in der Fehlermeldung.
function parseStatusChangeDate(value, now = new Date(), name = "status_changed_at") {
  if (value === null || value === undefined || value === "") return new Date(now.valueOf());
  if (typeof value !== "string") throw new Error(`Invalid date for '${name}'`);
  const raw = value.trim();
  if (!raw) return new Date(now.valueOf());
  let at;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    const local = new Date(y, mo - 1, d, 12, 0, 0, 0);
    if (local.getFullYear() !== y || local.getMonth() !== mo - 1 || local.getDate() !== d) {
      throw new Error(`Invalid date for '${name}'`);
    }
    const sameDay = y === now.getFullYear() && mo - 1 === now.getMonth() && d === now.getDate();
    at = sameDay ? new Date(now.valueOf()) : local;
  } else if (/^\d{4}-\d{2}-\d{2}T/.test(raw) && !Number.isNaN(new Date(raw).valueOf())) {
    at = new Date(raw);
  } else {
    throw new Error(`Invalid date for '${name}'`);
  }
  // Kleine Toleranz für Uhrabweichungen zwischen Fenster und Main-Prozess.
  if (at.valueOf() > now.valueOf() + 60 * 1000) throw new Error(`Future date for '${name}'`);
  return at;
}

// Zeitpunkt, seit dem die Bewerbung im aktuellen Status ist: letzter
// Statuswechsel, sonst Bewerbungsdatum, sonst Erfassungsdatum.
function statusSince(app) {
  const history = Array.isArray(app.status_history) ? app.status_history : [];
  const last = history[history.length - 1];
  if (last && last.to === app.status && isValidTimestamp(last.at)) return new Date(last.at);
  if (app.applied_at) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(app.applied_at);
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  }
  if (isValidTimestamp(app.created_at)) return new Date(app.created_at);
  return null;
}

// Soll für diese Bewerbung "Keine Rückmeldung" vorgeschlagen werden?
// activities: Aktivitäten dieser Bewerbung. Eine Aktivität (z. B. Nachfassen)
// setzt die Wartezeit zurück; Termine in der Zukunft zählen nicht.
function suggestsNoResponse(app, activities = [], now = new Date(), afterDays = NO_RESPONSE_AFTER_DAYS) {
  if (!app || app.archived || !AWAITING_RESPONSE.includes(app.status)) return false;
  const since = statusSince(app);
  if (!since) return false;
  let lastContact = since.valueOf();
  for (const activity of activities) {
    const when = activity && isValidTimestamp(activity.date) ? new Date(activity.date).valueOf() : NaN;
    if (when <= now.valueOf() && when > lastContact) lastContact = when;
  }
  return now.valueOf() - lastContact >= afterDays * DAY_MS;
}

// Ergänzt eine Liste von Bewerbungen um das Feld no_response_suggested.
function annotateNoResponseSuggestions(applications, activities = [], now = new Date()) {
  const byApp = new Map();
  for (const activity of activities || []) {
    if (!activity) continue;
    const list = byApp.get(activity.application_id) || [];
    list.push(activity);
    byApp.set(activity.application_id, list);
  }
  return (applications || []).map(app => ({
    ...app,
    no_response_suggested: suggestsNoResponse(app, byApp.get(app.id) || [], now),
  }));
}

module.exports = {
  STATUS_OPTIONS,
  STATUS_KEYS,
  DEFAULT_STATUS,
  LEGACY_STATUS_KEYS,
  NO_RESPONSE_AFTER_DAYS,
  toStatusKey,
  statusLabel,
  getStatusOptions,
  normalizeStatusHistory,
  statusChange,
  parseStatusChangeDate,
  statusSince,
  suggestsNoResponse,
  annotateNoResponseSuggestions,
};
