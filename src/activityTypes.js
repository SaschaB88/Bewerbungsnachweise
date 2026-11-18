"use strict";

// Aktivitätstypen (Review Punkt 15): feste Auswahl statt Freitext, damit
// Aktivitäten auswertbar sind.
//
// Gespeichert wird nur der Schlüssel (z. B. "interview"). Die deutschen
// Bezeichnungen sind reine Anzeige. Für "Sonstiges" kann eine eigene
// Bezeichnung in type_detail stehen (z. B. "Probearbeit").
//
// Rein (kein Electron), damit testbar.

const ACTIVITY_TYPE_OPTIONS = Object.freeze([
  { value: "phone_interview", label: "Telefoninterview" },
  { value: "interview", label: "Vorstellungsgespräch" },
  { value: "assessment", label: "Assessment" },
  { value: "follow_up", label: "Nachfassen" },
  { value: "acknowledgement", label: "Eingangsbestätigung" },
  { value: "rejection", label: "Absage erhalten" },
  { value: "other", label: "Sonstiges" },
]);

const ACTIVITY_TYPE_KEYS = Object.freeze(ACTIVITY_TYPE_OPTIONS.map(o => o.value));
const OTHER_ACTIVITY_TYPE = "other";

// Freitexte aus der Zeit vor Schema-Version 9, die eindeutig einem Typ
// entsprechen. Verglichen wird ohne Groß-/Kleinschreibung und mit
// zusammengefasstem Leerraum. Alles andere wird bei der Migration zu
// "Sonstiges" mit dem bisherigen Text als type_detail.
const LEGACY_ACTIVITY_TYPES = Object.freeze({
  "telefoninterview": "phone_interview",
  "telefon-interview": "phone_interview",
  "telefonisches interview": "phone_interview",
  "telefonat": "phone_interview",
  "phone screen": "phone_interview",
  "phone interview": "phone_interview",
  "phone call": "phone_interview",
  "vorstellungsgespräch": "interview",
  "vorstellungsgespraech": "interview",
  "bewerbungsgespräch": "interview",
  "bewerbungsgespraech": "interview",
  "interview": "interview",
  "video-interview": "interview",
  "videointerview": "interview",
  "assessment": "assessment",
  "assessment center": "assessment",
  "assessment-center": "assessment",
  "nachfassen": "follow_up",
  "nachgefasst": "follow_up",
  "follow-up": "follow_up",
  "follow up": "follow_up",
  "followup": "follow_up",
  "eingangsbestätigung": "acknowledgement",
  "eingangsbestaetigung": "acknowledgement",
  "absage": "rejection",
  "absage erhalten": "rejection",
  "rejection": "rejection",
  "sonstiges": "other",
  "other": "other",
});

const MAX_ACTIVITY_TEXT_LENGTH = 500;

function simplify(value) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

// Schlüssel zu einem Wert: akzeptiert Schlüssel, deutsche Bezeichnungen und
// bekannte frühere Freitexte. undefined, wenn unbekannt.
function toActivityTypeKey(value) {
  if (typeof value !== "string") return undefined;
  const raw = value.trim();
  if (!raw) return undefined;
  if (ACTIVITY_TYPE_KEYS.includes(raw)) return raw;
  const simple = simplify(raw);
  const byLabel = ACTIVITY_TYPE_OPTIONS.find(o => o.label.toLowerCase() === simple);
  if (byLabel) return byLabel.value;
  if (Object.prototype.hasOwnProperty.call(LEGACY_ACTIVITY_TYPES, simple)) return LEGACY_ACTIVITY_TYPES[simple];
  return undefined;
}

// Übersetzt einen gespeicherten Freitext-Typ (Schema < 9) in { type, type_detail }.
// Unbekannte Texte gehen nicht verloren, sondern landen in type_detail.
function migrateLegacyActivityType(value) {
  const key = toActivityTypeKey(value);
  if (key) return { type: key, type_detail: null };
  const text = typeof value === "string" ? value.trim() : "";
  return { type: OTHER_ACTIVITY_TYPE, type_detail: text ? text.slice(0, MAX_ACTIVITY_TEXT_LENGTH) : null };
}

function activityTypeBaseLabel(key) {
  const hit = ACTIVITY_TYPE_OPTIONS.find(o => o.value === key);
  return hit ? hit.label : key || "";
}

// Anzeigetext einer Aktivität: bei "Sonstiges" die eigene Bezeichnung, falls
// vorhanden; sonst die Typbezeichnung.
function activityTypeLabel(activity) {
  if (!activity) return "";
  if (activity.type === OTHER_ACTIVITY_TYPE && activity.type_detail) return activity.type_detail;
  return activityTypeBaseLabel(activity.type);
}

function getActivityTypeOptions() {
  return ACTIVITY_TYPE_OPTIONS.map(o => ({ ...o }));
}

// Anzahl Aktivitäten je Typ, in der Reihenfolge der Auswahlliste.
function countActivitiesByType(activities = []) {
  const counts = new Map(ACTIVITY_TYPE_KEYS.map(key => [key, 0]));
  for (const activity of activities || []) {
    if (activity && counts.has(activity.type)) counts.set(activity.type, counts.get(activity.type) + 1);
  }
  return ACTIVITY_TYPE_OPTIONS.map(o => ({ value: o.value, label: o.label, count: counts.get(o.value) }));
}

module.exports = {
  ACTIVITY_TYPE_OPTIONS,
  ACTIVITY_TYPE_KEYS,
  OTHER_ACTIVITY_TYPE,
  LEGACY_ACTIVITY_TYPES,
  MAX_ACTIVITY_TEXT_LENGTH,
  toActivityTypeKey,
  migrateLegacyActivityType,
  activityTypeBaseLabel,
  activityTypeLabel,
  getActivityTypeOptions,
  countActivitiesByType,
};
