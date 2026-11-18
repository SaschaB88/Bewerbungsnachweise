"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  openDatabase,
  createApplication,
  updateApplication,
  createActivity,
  listApplications,
  listActivities,
  SCHEMA_VERSION,
} = require("../src/db");
const {
  FOLLOW_UP_AFTER_DAYS,
  daysUntil,
  relativeDayText,
  collectReminders,
  groupReminders,
  dueForNotification,
  notificationContent,
  escapeIcsText,
  foldIcsLine,
  buildIcs,
  icsFileName,
} = require("../src/reminders");
const { renderApplicationDetail } = require("../src/detailView");

// Mittwoch, 18.11.2026, 09:00 Ortszeit
const NOW = new Date(2026, 10, 18, 9, 0);
const DAY_MS = 24 * 60 * 60 * 1000;

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-reminders-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function app(overrides) {
  return {
    id: 1,
    company: "Acme",
    role: "Entwickler",
    status: "planned",
    archived: false,
    deadline: null,
    follow_up_at: null,
    placement_proposal: false,
    vv_response_due: null,
    applied_at: null,
    status_history: [],
    created_at: new Date(2026, 10, 1).toISOString(),
    ...overrides,
  };
}

test("deadline und follow_up_at sind Datumsfelder, Schema 6", t => {
  assert.strictEqual(SCHEMA_VERSION, 6);
  const db = openDatabase({ path: path.join(makeTempDir(t), "apptracker.json") });
  const { id } = createApplication(db, { company: "Acme", deadline: "2026-11-30", follow_up_at: "2026-11-25" });
  let row = listApplications(db).find(a => a.id === id);
  assert.strictEqual(row.deadline, "2026-11-30");
  assert.strictEqual(row.follow_up_at, "2026-11-25");
  assert.throws(() => updateApplication(db, id, { deadline: "morgen" }), /Invalid date for 'deadline'/);
  updateApplication(db, id, { follow_up_at: "" });
  row = listApplications(db).find(a => a.id === id);
  assert.strictEqual(row.follow_up_at, null);
  const other = createApplication(db, { company: "Beta" });
  assert.strictEqual(listApplications(db).find(a => a.id === other.id).deadline, null);
});

test("Altdaten aus Schema 5 bekommen leere Fristen und werden auf 6 gehoben", t => {
  const file = path.join(makeTempDir(t), "apptracker.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 5, nextApplicationId: 2, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    applications: [{ id: 1, company: "Alt", status: "applied", created_at: "2026-10-01T10:00:00.000Z" }],
    contacts: [], activities: [], tags: [], applicationTags: [],
  }));
  const db = openDatabase({ path: file });
  const row = listApplications(db)[0];
  assert.strictEqual(row.deadline, null);
  assert.strictEqual(row.follow_up_at, null);
  assert.strictEqual(db.state.meta.schemaVersion, 6);
});

test("daysUntil und relativeDayText", () => {
  assert.strictEqual(daysUntil("2026-11-18", NOW), 0);
  assert.strictEqual(daysUntil("2026-11-19", NOW), 1);
  assert.strictEqual(daysUntil("2026-11-15", NOW), -3);
  // über die Zeitumstellung Ende Oktober hinweg
  assert.strictEqual(daysUntil("2026-10-18", NOW), -31);
  assert.strictEqual(daysUntil("kaputt", NOW), null);
  assert.strictEqual(relativeDayText(0), "heute");
  assert.strictEqual(relativeDayText(1), "morgen");
  assert.strictEqual(relativeDayText(4), "in 4 Tagen");
  assert.strictEqual(relativeDayText(-1), "seit gestern");
  assert.strictEqual(relativeDayText(-5), "seit 5 Tagen");
});

test("Fristen landen in überfällig, heute und nächste 7 Tage", () => {
  const apps = [
    app({ id: 1, company: "Überfällig GmbH", deadline: "2026-11-16" }),
    app({ id: 2, company: "Heute AG", status: "applied", applied_at: "2026-11-17", follow_up_at: "2026-11-18" }),
    app({ id: 3, company: "Woche KG", deadline: "2026-11-25" }),
    app({ id: 4, company: "Später", deadline: "2026-11-26" }),
    app({ id: 5, company: "VV", status: "applied", applied_at: "2026-11-17", placement_proposal: true, vv_response_due: "2026-11-20" }),
  ];
  const items = collectReminders(apps, [], NOW);
  const byCompany = Object.fromEntries(items.map(i => [i.company, i]));
  assert.strictEqual(byCompany["Überfällig GmbH"].bucket, "overdue");
  assert.strictEqual(byCompany["Überfällig GmbH"].kind, "deadline");
  assert.strictEqual(byCompany["Überfällig GmbH"].when, "fällig seit 2 Tagen");
  assert.strictEqual(byCompany["Heute AG"].bucket, "today");
  assert.strictEqual(byCompany["Heute AG"].kind, "follow_up");
  assert.strictEqual(byCompany["Woche KG"].bucket, "week");
  assert.strictEqual(byCompany["Woche KG"].when, "in 7 Tagen");
  assert.strictEqual(byCompany["Später"], undefined, "mehr als 7 Tage voraus erscheint nicht");
  assert.strictEqual(byCompany.VV.kind, "vv_response");
  assert.strictEqual(byCompany.VV.label, "Rückmeldung Vermittlungsvorschlag");
  assert.deepStrictEqual(items.map(i => i.bucket), ["overdue", "today", "week", "week"]);
});

test("Bewerbungsschluss zählt nur vor dem Bewerben; Archiv und Abschluss ohne Erinnerung", () => {
  const apps = [
    app({ id: 1, status: "applied", applied_at: "2026-11-17", deadline: "2026-11-18" }),
    app({ id: 2, archived: true, deadline: "2026-11-18", follow_up_at: "2026-11-18" }),
    app({ id: 3, status: "rejected", follow_up_at: "2026-11-18" }),
    app({ id: 4, status: "hired", follow_up_at: "2026-11-18" }),
  ];
  assert.deepStrictEqual(collectReminders(apps, [], NOW), []);
});

test("Aktivitäten ab heute sind Termine, vergangene nicht", () => {
  const apps = [app({ id: 1, status: "interview", applied_at: "2026-11-01" }), app({ id: 2, archived: true })];
  const activities = [
    { id: 10, application_id: 1, type: "Vorstellungsgespräch", date: new Date(2026, 10, 20, 14, 30).toISOString() },
    { id: 11, application_id: 1, type: "Telefonat", date: new Date(2026, 10, 18, 8, 0).toISOString() },
    { id: 12, application_id: 1, type: "Nachgefasst", date: new Date(2026, 10, 17, 10, 0).toISOString() },
    { id: 13, application_id: 2, type: "Archiviert", date: new Date(2026, 10, 19, 10, 0).toISOString() },
    { id: 14, application_id: 1, type: "Ohne Datum", date: null },
  ];
  const items = collectReminders(apps, activities, NOW);
  assert.deepStrictEqual(items.map(i => i.activity_id), [11, 10]);
  const interview = items.find(i => i.activity_id === 10);
  assert.strictEqual(interview.kind, "appointment");
  assert.strictEqual(interview.title, "Vorstellungsgespräch");
  assert.strictEqual(interview.when, "in 2 Tagen, 14:30 Uhr");
  assert.strictEqual(interview.bucket, "week");
  // Termin am heutigen Tag bleibt "heute", auch wenn die Uhrzeit vorbei ist.
  assert.strictEqual(items.find(i => i.activity_id === 11).bucket, "today");
});

test("Nachfassen? nach 14 Tagen auf Beworben ohne Aktivität", () => {
  const appliedDaysAgo = days => {
    const d = new Date(NOW.valueOf() - days * DAY_MS);
    return { applied_at: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}` };
  };
  assert.strictEqual(FOLLOW_UP_AFTER_DAYS, 14);
  const old = app({ id: 1, company: "Alt", status: "applied", ...appliedDaysAgo(15) });
  const fresh = app({ id: 2, company: "Frisch", status: "applied", ...appliedDaysAgo(10) });
  const withActivity = app({ id: 3, company: "Aktiv", status: "applied", ...appliedDaysAgo(20) });
  const withDate = app({ id: 4, company: "Datum", status: "applied", ...appliedDaysAgo(20), follow_up_at: "2026-12-01" });
  const interview = app({ id: 5, company: "Gespräch", status: "interview", ...appliedDaysAgo(30) });
  const activities = [{ id: 1, application_id: 3, type: "Nachgefasst", date: new Date(NOW.valueOf() - 3 * DAY_MS).toISOString() }];
  const hints = collectReminders([old, fresh, withActivity, withDate, interview], activities, NOW).filter(i => i.bucket === "hint");
  assert.deepStrictEqual(hints.map(i => i.company), ["Alt"]);
  assert.strictEqual(hints[0].label, "Nachfassen?");
  // Statuswechsel auf "Beworben" vor 15 Tagen zählt statt des Erfassungsdatums
  const viaHistory = app({
    id: 6, status: "applied",
    status_history: [{ from: "planned", to: "applied", at: new Date(NOW.valueOf() - 15 * DAY_MS).toISOString() }],
  });
  assert.strictEqual(collectReminders([viaHistory], [], NOW)[0].kind, "follow_up_hint");
});

test("groupReminders zählt je Gruppe", () => {
  const items = collectReminders([
    app({ id: 1, deadline: "2026-11-17" }),
    app({ id: 2, deadline: "2026-11-18" }),
    app({ id: 3, deadline: "2026-11-19" }),
  ], [], NOW);
  const grouped = groupReminders(items);
  assert.deepStrictEqual(grouped.counts, { overdue: 1, today: 1, week: 1, hint: 0 });
  assert.strictEqual(grouped.total, 3);
  assert.deepStrictEqual(groupReminders([]).counts, { overdue: 0, today: 0, week: 0, hint: 0 });
});

test("Benachrichtigung: nur überfällig, heute und Hinweise, jede nur einmal", () => {
  const items = collectReminders([
    app({ id: 1, company: "Alpha", deadline: "2026-11-17" }),
    app({ id: 2, company: "Beta", deadline: "2026-11-18" }),
    app({ id: 3, company: "Gamma", deadline: "2026-11-20" }),
  ], [], NOW);
  const due = dueForNotification(items);
  assert.deepStrictEqual(due.map(i => i.company), ["Alpha", "Beta"]);
  const content = notificationContent(due);
  assert.match(content.body, /1 Frist überfällig, 1 heute fällig/);
  assert.match(content.body, /Bewerbungsschluss: Alpha/);
  const notified = new Set(due.map(i => i.key));
  assert.deepStrictEqual(dueForNotification(items, notified), []);
  assert.strictEqual(notificationContent([]), null);
  assert.strictEqual(notificationContent([due[1]]).body, "Bewerbungsschluss: Beta");
});

test("ICS: Text wird maskiert, lange Zeilen umbrochen", () => {
  assert.strictEqual(escapeIcsText("a,b;c\\d\ne"), "a\\,b\\;c\\\\d\\ne");
  const long = "DESCRIPTION:" + "ä".repeat(80);
  const folded = foldIcsLine(long);
  for (const line of folded.split("\r\n")) assert.ok(Buffer.byteLength(line, "utf8") <= 75);
  assert.strictEqual(folded.split("\r\n").map((l, i) => (i ? l.slice(1) : l)).join(""), long);
});

test("ICS: Termin mit Start, Ende, Ort und Erinnerung", () => {
  const start = new Date(Date.UTC(2026, 10, 20, 13, 30));
  const ics = buildIcs(
    { id: 7, type: "Vorstellungsgespräch", date: start.toISOString(), notes: "Mappe mitbringen, 2. Stock" },
    { company: "Acme; GmbH", role: "Entwickler", url: "https://acme.example/job", employer_street: "Hauptstr. 1", employer_zip: "10115", employer_city: "Berlin" },
    new Date(Date.UTC(2026, 10, 18, 8, 0)),
  );
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\nVERSION:2.0\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  assert.ok(!/[^\r]\n/.test(ics), "nur CRLF-Zeilenenden");
  const unfolded = ics.replace(/\r\n /g, "");
  assert.match(unfolded, /\r\nDTSTART:20261120T133000Z\r\n/);
  assert.match(unfolded, /\r\nDTEND:20261120T143000Z\r\n/);
  assert.match(unfolded, /\r\nDTSTAMP:20261118T080000Z\r\n/);
  assert.match(unfolded, /\r\nUID:activity-7-20261120T133000Z@bewerbungs-cockpit\r\n/);
  assert.match(unfolded, /\r\nSUMMARY:Vorstellungsgespräch: Acme\\; GmbH\r\n/);
  assert.match(unfolded, /\r\nLOCATION:Hauptstr\. 1\\, 10115 Berlin\r\n/);
  assert.match(unfolded, /\r\nDESCRIPTION:Stelle: Entwickler\\nAnzeige: https:\/\/acme\.example\/job\\nMappe mitbringen\\, 2\. Stock\r\n/);
  assert.match(unfolded, /BEGIN:VALARM\r\nACTION:DISPLAY\r\n/);
  assert.throws(() => buildIcs({ id: 1, type: "x", date: null }, {}), /ohne Datum/);
});

test("ICS-Dateiname ohne verbotene Zeichen", () => {
  const name = icsFileName({ date: new Date(2026, 10, 20, 14, 0).toISOString() }, { company: 'A/B: "C" <D>' });
  assert.strictEqual(name, "Termin_AB_C_D_2026-11-20.ics");
  assert.strictEqual(icsFileName({ date: null }, null), "Termin_Termin_termin.ics");
});

test("Detailansicht zeigt Bewerbungsschluss und Nachfassen", () => {
  const html = renderApplicationDetail(1, {
    application: app({ deadline: "2026-11-30", follow_up_at: "2026-11-25" }),
    contacts: [], activities: [], tags: [],
  });
  assert.match(html, /Bewerbungsschluss<\/div><div class="value">30\.11\.2026/);
  assert.match(html, /Nachfassen am<\/div><div class="value">25\.11\.2026/);
});

test("End-to-End: Datenbank liefert Erinnerungen und Termine", t => {
  const db = openDatabase({ path: path.join(makeTempDir(t), "apptracker.json") });
  const a = createApplication(db, { company: "Acme", follow_up_at: "2026-11-18" });
  createActivity(db, { applicationId: a.id, type: "Vorstellungsgespräch", date: new Date(2026, 10, 19, 10, 0).toISOString() });
  const items = collectReminders(listApplications(db), listActivities(db), NOW);
  assert.deepStrictEqual(items.map(i => i.kind), ["follow_up", "appointment"]);
});
