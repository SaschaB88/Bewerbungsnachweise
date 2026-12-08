"use strict";

// Fristen und Erinnerungen (Review Punkt 9).
//
// Sammelt alles, was ansteht, für den Dashboard-Block "Als Nächstes" und die
// Desktop-Benachrichtigung:
// - Bewerbungsschluss (deadline) geplanter Bewerbungen
// - Nachfassen am (follow_up_at)
// - Rückmeldefrist eines Vermittlungsvorschlags (vv_response_due)
// - Termine: Aktivitäten mit Datum ab heute
// - Hinweis "Nachfassen?": 14 Tage auf "Beworben" ohne Aktivität
//
// Dazu der iCalendar-Export (.ics) für Termine wie Vorstellungsgespräche.
//
// Rein (kein Electron), damit testbar.

const { localDayString } = require("./applicationFields");
const { suggestsNoResponse } = require("./statusWorkflow");

const DAY_MS = 24 * 60 * 60 * 1000;

// Nach so vielen Tagen auf "Beworben" ohne Aktivität wird Nachfassen
// vorgeschlagen.
const FOLLOW_UP_AFTER_DAYS = 14;

// "Als Nächstes" zeigt Fälliges bis so viele Tage im Voraus.
const UPCOMING_DAYS = 7;

// Abgeschlossene Bewerbungen brauchen keine Erinnerungen mehr.
const CLOSED_STATUSES = Object.freeze(["hired", "rejected", "withdrawn"]);

// Dauer eines exportierten Termins ohne Endzeit.
const DEFAULT_EVENT_MINUTES = 60;

const KIND_LABELS = Object.freeze({
  deadline: "Bewerbungsschluss",
  follow_up: "Nachfassen",
  vv_response: "Rückmeldung Vermittlungsvorschlag",
  appointment: "Termin",
  follow_up_hint: "Nachfassen?",
});

function dayStart(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

// Ganze Kalendertage von heute bis `day` (negativ = vergangen). Rundung,
// damit Sommer-/Winterzeit (23 bzw. 25 Stunden) nicht stört.
function daysUntil(day, now) {
  const target = dayStart(day);
  if (!target) return null;
  const today = dayStart(localDayString(now));
  return Math.round((target - today) / DAY_MS);
}

function bucketFor(days) {
  if (days < 0) return "overdue";
  if (days === 0) return "today";
  if (days <= UPCOMING_DAYS) return "week";
  return null;
}

// "heute", "morgen", "in 3 Tagen", "seit gestern", "seit 4 Tagen".
function relativeDayText(days) {
  if (days === 0) return "heute";
  if (days === 1) return "morgen";
  if (days === -1) return "seit gestern";
  if (days < 0) return `seit ${-days} Tagen`;
  return `in ${days} Tagen`;
}

function formatDayDe(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day || "");
  return m ? `${m[3]}.${m[2]}.${m[1]}` : "";
}

function formatTimeDe(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function isOpen(app) {
  return !!app && !app.archived && !CLOSED_STATUSES.includes(app.status);
}

function groupActivities(activities) {
  const byApp = new Map();
  for (const activity of activities || []) {
    if (!activity) continue;
    const list = byApp.get(activity.application_id) || [];
    list.push(activity);
    byApp.set(activity.application_id, list);
  }
  return byApp;
}

function appInfo(app) {
  return { application_id: app.id, company: app.company || "", role: app.role || null };
}

// Alle Erinnerungen, sortiert nach Fälligkeit. Liefert Einträge der Form
// { key, kind, label, bucket, day, days, when, at, time, application_id,
//   company, role, activity_id, title }.
// bucket: "overdue" | "today" | "week" | "hint".
function collectReminders(applications, activities = [], now = new Date()) {
  const items = [];
  const byApp = groupActivities(activities);
  const apps = (applications || []).filter(Boolean);
  const appsById = new Map(apps.map(a => [a.id, a]));

  const addDated = (app, kind, day) => {
    const days = daysUntil(day, now);
    if (days === null) return;
    const bucket = bucketFor(days);
    if (!bucket) return;
    items.push({
      key: `${kind}:${app.id}:${day}`,
      kind,
      label: KIND_LABELS[kind],
      bucket,
      day,
      days,
      when: days < 0 ? `fällig ${relativeDayText(days)}` : relativeDayText(days),
      at: null,
      time: null,
      ...appInfo(app),
      activity_id: null,
      title: null,
    });
  };

  for (const app of apps) {
    if (!isOpen(app)) continue;
    // Der Bewerbungsschluss zählt nur, solange noch nicht beworben wurde.
    if (app.deadline && app.status === "planned") addDated(app, "deadline", app.deadline);
    if (app.follow_up_at) addDated(app, "follow_up", app.follow_up_at);
    if (app.placement_proposal && app.vv_response_due) addDated(app, "vv_response", app.vv_response_due);

    // Hinweis nur, wenn kein eigenes Nachfass-Datum gesetzt ist; sonst
    // erinnert follow_up_at zum gewählten Tag.
    if (app.status === "applied" && !app.follow_up_at
        && suggestsNoResponse(app, byApp.get(app.id) || [], now, FOLLOW_UP_AFTER_DAYS)) {
      items.push({
        key: `follow_up_hint:${app.id}`,
        kind: "follow_up_hint",
        label: KIND_LABELS.follow_up_hint,
        bucket: "hint",
        day: null,
        days: null,
        when: `seit mindestens ${FOLLOW_UP_AFTER_DAYS} Tagen ohne Rückmeldung`,
        at: null,
        time: null,
        ...appInfo(app),
        activity_id: null,
        title: null,
      });
    }
  }

  // Termine: Aktivitäten mit Datum ab heute. Vergangene Aktivitäten sind
  // erledigt und erscheinen nicht als überfällig.
  for (const activity of activities || []) {
    if (!activity || !activity.date) continue;
    const at = new Date(activity.date);
    if (Number.isNaN(at.valueOf())) continue;
    const app = appsById.get(activity.application_id);
    if (!app || app.archived) continue;
    // Ein bereits erfolgtes Nachfassen (z. B. über "Erledigt") ist kein Termin.
    if (activity.type === "follow_up" && at.valueOf() <= now.valueOf()) continue;
    const day = localDayString(at);
    const days = daysUntil(day, now);
    if (days < 0) continue;
    const bucket = bucketFor(days);
    if (!bucket) continue;
    const time = formatTimeDe(at);
    items.push({
      key: `appointment:${activity.id}:${at.toISOString()}`,
      kind: "appointment",
      label: KIND_LABELS.appointment,
      bucket,
      day,
      days,
      when: `${relativeDayText(days)}, ${time} Uhr`,
      at: at.toISOString(),
      time,
      ...appInfo(app),
      activity_id: activity.id,
      title: activity.type_label || activity.type || KIND_LABELS.appointment,
    });
  }

  return items.sort(compareReminders);
}

function compareReminders(a, b) {
  const order = { overdue: 0, today: 1, week: 2, hint: 3 };
  if (order[a.bucket] !== order[b.bucket]) return order[a.bucket] - order[b.bucket];
  if (a.day !== b.day) return (a.day || "") < (b.day || "") ? -1 : 1;
  // Ganztägige Fristen vor Terminen mit Uhrzeit am selben Tag.
  if ((a.at || "") !== (b.at || "")) return (a.at || "") < (b.at || "") ? -1 : 1;
  return a.company.localeCompare(b.company, "de");
}

// Für das Dashboard: Einträge nach Gruppen.
function groupReminders(items) {
  const groups = { overdue: [], today: [], week: [], hint: [] };
  for (const item of items) groups[item.bucket].push(item);
  return {
    groups,
    counts: {
      overdue: groups.overdue.length,
      today: groups.today.length,
      week: groups.week.length,
      hint: groups.hint.length,
    },
    total: items.length,
  };
}

// Einträge, die eine Benachrichtigung auslösen: überfällig oder heute fällig,
// außerdem Nachfass-Hinweise. Bereits gemeldete Schlüssel werden ausgelassen,
// damit der Timer nicht stündlich dasselbe meldet.
function dueForNotification(items, alreadyNotified = new Set()) {
  return items.filter(item => item.bucket !== "week" && !alreadyNotified.has(item.key));
}

function plural(count, one, many) {
  return `${count} ${count === 1 ? one : many}`;
}

// Titel und Text der Desktop-Benachrichtigung, null wenn nichts ansteht.
function notificationContent(items) {
  if (!items.length) return null;
  const overdue = items.filter(i => i.bucket === "overdue").length;
  const today = items.filter(i => i.bucket === "today").length;
  const hints = items.filter(i => i.bucket === "hint").length;
  const parts = [];
  if (overdue) parts.push(`${plural(overdue, "Frist", "Fristen")} überfällig`);
  if (today) parts.push(`${today} heute fällig`);
  if (hints) parts.push(`${plural(hints, "Bewerbung", "Bewerbungen")} zum Nachfassen`);
  const first = items[0];
  const firstLine = `${first.label}: ${first.company}${first.kind === "appointment" ? ` (${first.title}, ${first.time} Uhr)` : ""}`;
  return {
    title: "Bewerbungs-Cockpit: Als Nächstes",
    body: items.length === 1 ? firstLine : `${parts.join(", ")}. Zuerst: ${firstLine}`,
  };
}

// --- iCalendar (.ics), RFC 5545 ---

function escapeIcsText(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

// Zeilen länger als 75 Oktette werden umbrochen; Folgezeilen beginnen mit
// einem Leerzeichen. Mehrbyte-Zeichen werden nicht zerteilt.
function foldIcsLine(line) {
  const out = [];
  let current = "";
  let bytes = 0;
  for (const ch of line) {
    const size = Buffer.byteLength(ch, "utf8");
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + size > limit) {
      out.push(current);
      current = "";
      bytes = 0;
    }
    current += ch;
    bytes += size;
  }
  out.push(current);
  return out.join("\r\n ");
}

function icsUtc(date) {
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

// Kalenderdatei für einen Termin (Aktivität mit Datum).
// activity: { id, type, date, notes }, application: { company, role, url, ... }
function buildIcs(activity, application, now = new Date(), durationMinutes = DEFAULT_EVENT_MINUTES) {
  if (!activity || !activity.date) throw new Error("Aktivität ohne Datum");
  const start = new Date(activity.date);
  if (Number.isNaN(start.valueOf())) throw new Error("Aktivität ohne gültiges Datum");
  const end = new Date(start.valueOf() + durationMinutes * 60 * 1000);
  const app = application || {};
  const summary = [activity.type_label || activity.type || "Termin", app.company].filter(Boolean).join(": ");
  const description = [
    app.role ? `Stelle: ${app.role}` : "",
    app.url ? `Anzeige: ${app.url}` : "",
    activity.participants ? `Teilnehmer: ${activity.participants}` : "",
    activity.notes || "",
  ].filter(Boolean).join("\n");
  // Ort: Ort/Link der Aktivität, sonst Anschrift des Arbeitgebers, sonst der Arbeitsort.
  const address = [app.employer_street, [app.employer_zip, app.employer_city].filter(Boolean).join(" ")]
    .filter(Boolean)
    .join(", ");
  const location = activity.location || address || app.location || "";
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Bewerbungs-Cockpit//DE",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:activity-${activity.id}-${icsUtc(start)}@bewerbungs-cockpit`,
    `DTSTAMP:${icsUtc(now)}`,
    `DTSTART:${icsUtc(start)}`,
    `DTEND:${icsUtc(end)}`,
    `SUMMARY:${escapeIcsText(summary)}`,
  ];
  if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
  if (location) lines.push(`LOCATION:${escapeIcsText(location)}`);
  lines.push(
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeIcsText(summary)}`,
    "TRIGGER:-PT1H",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  );
  return lines.map(foldIcsLine).join("\r\n") + "\r\n";
}

// Dateiname ohne Zeichen, die Windows nicht erlaubt.
function icsFileName(activity, application) {
  const day = activity && activity.date ? localDayString(new Date(activity.date)) : "termin";
  const company = String((application && application.company) || "Termin")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "")
    .replace(/\s+/g, "_")
    .slice(0, 60) || "Termin";
  return `Termin_${company}_${day}.ics`;
}

module.exports = {
  FOLLOW_UP_AFTER_DAYS,
  UPCOMING_DAYS,
  KIND_LABELS,
  daysUntil,
  relativeDayText,
  formatDayDe,
  collectReminders,
  groupReminders,
  dueForNotification,
  notificationContent,
  escapeIcsText,
  foldIcsLine,
  buildIcs,
  icsFileName,
};
