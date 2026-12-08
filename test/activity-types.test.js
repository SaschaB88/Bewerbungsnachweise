"use strict";

// Review Punkt 15: Aktivitätstypen als Auswahl, Felder Ort/Link, Teilnehmer
// und Ergebnis; Migration der bisherigen Freitext-Typen (Schema 9).

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  SCHEMA_VERSION,
  openDatabase,
  createApplication,
  createActivity,
  updateActivity,
  listActivities,
  getApplicationFull,
  getActivityTypeOptions,
} = require("../src/db");
const {
  ACTIVITY_TYPE_KEYS,
  toActivityTypeKey,
  migrateLegacyActivityType,
  activityTypeLabel,
  countActivitiesByType,
} = require("../src/activityTypes");
const { collectReminders, buildIcs } = require("../src/reminders");

function makeDb() {
  return openDatabase({ memory: true });
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-activity-types-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("Auswahlliste enthält die Typen aus dem Review in fester Reihenfolge", () => {
  assert.deepStrictEqual(getActivityTypeOptions().map(o => o.label), [
    "Telefoninterview",
    "Vorstellungsgespräch",
    "Assessment",
    "Nachfassen",
    "Eingangsbestätigung",
    "Absage erhalten",
    "Sonstiges",
  ]);
  // Kopie: Änderungen am Ergebnis wirken nicht auf die Liste zurück.
  getActivityTypeOptions()[0].label = "x";
  assert.strictEqual(getActivityTypeOptions()[0].label, "Telefoninterview");
});

test("toActivityTypeKey akzeptiert Schlüssel, Bezeichnungen und bekannte Freitexte", () => {
  for (const key of ACTIVITY_TYPE_KEYS) assert.strictEqual(toActivityTypeKey(key), key);
  assert.strictEqual(toActivityTypeKey("Vorstellungsgespräch"), "interview");
  assert.strictEqual(toActivityTypeKey("  absage   ERHALTEN "), "rejection");
  assert.strictEqual(toActivityTypeKey("Phone Screen"), "phone_interview");
  assert.strictEqual(toActivityTypeKey("Telefonat"), "phone_interview");
  assert.strictEqual(toActivityTypeKey("Nachgefasst"), "follow_up");
  assert.strictEqual(toActivityTypeKey("Assessment Center"), "assessment");
  assert.strictEqual(toActivityTypeKey("Probearbeit"), undefined);
  assert.strictEqual(toActivityTypeKey(""), undefined);
  assert.strictEqual(toActivityTypeKey(null), undefined);
});

test("migrateLegacyActivityType behält unbekannte Texte als Bezeichnung", () => {
  assert.deepStrictEqual(migrateLegacyActivityType("Vorstellungsgespräch"), { type: "interview", type_detail: null });
  assert.deepStrictEqual(migrateLegacyActivityType(" Probearbeit "), { type: "other", type_detail: "Probearbeit" });
  assert.deepStrictEqual(migrateLegacyActivityType(""), { type: "other", type_detail: null });
  assert.deepStrictEqual(migrateLegacyActivityType(undefined), { type: "other", type_detail: null });
});

test("activityTypeLabel zeigt bei Sonstiges die eigene Bezeichnung", () => {
  assert.strictEqual(activityTypeLabel({ type: "interview" }), "Vorstellungsgespräch");
  assert.strictEqual(activityTypeLabel({ type: "other", type_detail: "Probearbeit" }), "Probearbeit");
  assert.strictEqual(activityTypeLabel({ type: "other", type_detail: null }), "Sonstiges");
});

test("countActivitiesByType zählt je Typ in Listenreihenfolge", () => {
  const counts = countActivitiesByType([{ type: "interview" }, { type: "interview" }, { type: "other" }, null]);
  assert.strictEqual(counts.length, ACTIVITY_TYPE_KEYS.length);
  assert.deepStrictEqual(counts.find(c => c.value === "interview"), { value: "interview", label: "Vorstellungsgespräch", count: 2 });
  assert.strictEqual(counts.find(c => c.value === "other").count, 1);
  assert.strictEqual(counts.find(c => c.value === "assessment").count, 0);
});

test("createActivity speichert Schlüssel und die neuen Felder", () => {
  const db = makeDb();
  const app = createApplication(db, { company: "Acme" });
  const { id } = createActivity(db, {
    applicationId: app.id,
    type: "Vorstellungsgespräch",
    date: "2026-11-20T09:00:00.000Z",
    location: "  https://meet.example/abc ",
    participants: "Frau Meier (HR)",
    outcome: "Zweite Runde",
    notes: "Mappe mitbringen",
  });
  const row = db.state.activities.find(a => a.id === id);
  assert.strictEqual(row.type, "interview");
  assert.strictEqual(row.type_detail, null);
  assert.strictEqual(row.location, "https://meet.example/abc");
  assert.strictEqual(row.participants, "Frau Meier (HR)");
  assert.strictEqual(row.outcome, "Zweite Runde");

  const listed = listActivities(db)[0];
  assert.strictEqual(listed.type_label, "Vorstellungsgespräch");
  assert.strictEqual(getApplicationFull(db, app.id).activities[0].type_label, "Vorstellungsgespräch");
});

test("createActivity lehnt unbekannte Typen und zu lange Texte ab", () => {
  const db = makeDb();
  const app = createApplication(db, { company: "Acme" });
  assert.throws(() => createActivity(db, { applicationId: app.id, type: "Probearbeit" }), /Invalid activity type 'Probearbeit'/);
  assert.throws(() => createActivity(db, { applicationId: app.id, type: "" }), /'type' is required/);
  assert.throws(() => createActivity(db, { applicationId: app.id, type: "other", outcome: "x".repeat(501) }), /'outcome' is too long/);
  assert.throws(() => createActivity(db, { applicationId: app.id, type: "other", location: 42 }), /Invalid 'location'/);
  assert.strictEqual(db.state.activities.length, 0);
});

test("Bezeichnung gibt es nur bei Sonstiges", () => {
  const db = makeDb();
  const app = createApplication(db, { company: "Acme" });
  const other = createActivity(db, { applicationId: app.id, type: "other", typeDetail: "Probearbeit" });
  assert.strictEqual(listActivities(db)[0].type_label, "Probearbeit");
  const interview = createActivity(db, { applicationId: app.id, type: "interview", type_detail: "wird ignoriert" });
  assert.strictEqual(db.state.activities.find(a => a.id === interview.id).type_detail, null);

  // Wechsel weg von Sonstiges leert die Bezeichnung.
  assert.strictEqual(updateActivity(db, other.id, { type: "assessment" }).changes, 1);
  const row = db.state.activities.find(a => a.id === other.id);
  assert.strictEqual(row.type, "assessment");
  assert.strictEqual(row.type_detail, null);
});

test("updateActivity ändert Typ und neue Felder einzeln", () => {
  const db = makeDb();
  const app = createApplication(db, { company: "Acme" });
  const { id } = createActivity(db, { applicationId: app.id, type: "phone_interview", outcome: "offen" });
  assert.throws(() => updateActivity(db, id, { type: "Kaffee" }), /Invalid activity type/);
  assert.throws(() => updateActivity(db, id, { type: " " }), /'type' cannot be empty/);
  assert.strictEqual(updateActivity(db, id, { outcome: "offen" }).changes, 0);
  assert.strictEqual(updateActivity(db, id, { outcome: "Zusage", participants: "Team", location: "" }).changes, 1);
  const row = db.state.activities.find(a => a.id === id);
  assert.deepStrictEqual([row.type, row.outcome, row.participants, row.location], ["phone_interview", "Zusage", "Team", null]);
  assert.strictEqual(updateActivity(db, id, { outcome: null }).changes, 1);
  assert.strictEqual(db.state.activities.find(a => a.id === id).outcome, null);
});

// Datei im Format von Schema 8: Aktivitätstyp als Freitext.
function writeSchema8File(file) {
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 8, nextApplicationId: 2, nextContactId: 1, nextActivityId: 6, nextTagId: 1, nextCompanyId: 2, nextDocumentId: 1 },
    settings: {},
    companies: [{ id: 1, name: "Acme GmbH", created_at: "2026-09-01T10:00:00.000Z" }],
    applications: [
      { id: 1, company: "Acme GmbH", company_id: 1, role: "Dev", status: "interview", applied_at: "2026-09-01", created_at: "2026-09-01T10:00:00.000Z" },
    ],
    contacts: [],
    contactApplications: [],
    activities: [
      { id: 1, application_id: 1, type: "Phone Screen", date: "2026-09-05T10:00:00.000Z", notes: "Intro", created_at: "2026-09-05T10:00:00.000Z" },
      { id: 2, application_id: 1, type: "Vorstellungsgespräch", date: "2026-09-10T10:00:00.000Z", created_at: "2026-09-06T10:00:00.000Z" },
      { id: 3, application_id: 1, type: "Probearbeit", date: null, notes: "einen Tag", created_at: "2026-09-12T10:00:00.000Z" },
      { id: 4, application_id: 1, type: "nachfassen", date: null, created_at: "2026-09-13T10:00:00.000Z" },
      { id: 5, application_id: 1, type: "", date: null, created_at: "2026-09-14T10:00:00.000Z" },
    ],
    tags: [],
    applicationTags: [],
    documents: [],
  }));
}

test("Schema 9: Migration übersetzt Freitext-Typen ohne Datenverlust", t => {
  assert.strictEqual(SCHEMA_VERSION, 10);
  const file = path.join(makeTempDir(t), "apptracker.json");
  writeSchema8File(file);
  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery, null);
  assert.strictEqual(db.state.meta.schemaVersion, 10);

  const byId = Object.fromEntries(db.state.activities.map(a => [a.id, a]));
  assert.deepStrictEqual(Object.keys(byId).map(Number), [1, 2, 3, 4, 5]);
  assert.deepStrictEqual([byId[1].type, byId[1].type_detail, byId[1].notes], ["phone_interview", null, "Intro"]);
  assert.deepStrictEqual([byId[2].type, byId[2].type_detail], ["interview", null]);
  assert.deepStrictEqual([byId[3].type, byId[3].type_detail, byId[3].notes], ["other", "Probearbeit", "einen Tag"]);
  assert.deepStrictEqual([byId[4].type, byId[4].type_detail], ["follow_up", null]);
  assert.deepStrictEqual([byId[5].type, byId[5].type_detail], ["other", null]);
  for (const a of db.state.activities) {
    assert.deepStrictEqual([a.location, a.participants, a.outcome], [null, null, null]);
  }
  // Datum und Erfassungszeit bleiben unverändert.
  assert.strictEqual(byId[2].date, "2026-09-10T10:00:00.000Z");
  assert.strictEqual(byId[3].created_at, "2026-09-12T10:00:00.000Z");

  // Nach dem Speichern bleibt alles beim erneuten Öffnen gleich (idempotent).
  createActivity(db, { applicationId: 1, type: "assessment" });
  const reopened = openDatabase({ path: file });
  const again = Object.fromEntries(reopened.state.activities.map(a => [a.id, a]));
  assert.strictEqual(again[3].type_detail, "Probearbeit");
  assert.strictEqual(again[1].type, "phone_interview");
  assert.strictEqual(again[6].type, "assessment");
  assert.strictEqual(JSON.parse(fs.readFileSync(file, "utf8")).meta.schemaVersion, 10);
});

test("Erinnerungen und Kalenderdatei nutzen Bezeichnung und Ort der Aktivität", () => {
  const now = new Date(2026, 10, 18, 9, 0);
  const start = new Date(2026, 10, 20, 10, 0);
  const activity = {
    id: 7,
    application_id: 1,
    type: "interview",
    type_label: "Vorstellungsgespräch",
    date: start.toISOString(),
    location: "Hauptstr. 1, Berlin",
    participants: "Frau Meier",
  };
  const app = { id: 1, company: "Acme", role: "Dev", status: "interview", employer_city: "Hamburg" };
  const reminder = collectReminders([app], [activity], now).find(r => r.activity_id === 7);
  assert.strictEqual(reminder.title, "Vorstellungsgespräch");
  const ics = buildIcs(activity, app, now);
  assert.match(ics, /SUMMARY:Vorstellungsgespräch: Acme/);
  assert.match(ics, /LOCATION:Hauptstr\. 1\\, Berlin/);
  assert.match(ics, /Teilnehmer: Frau Meier/);
});
