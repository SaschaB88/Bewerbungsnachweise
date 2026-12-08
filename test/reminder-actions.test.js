"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { openDatabase, createApplication, createActivity, listApplications, listActivities } = require("../src/db");
const { collectReminders } = require("../src/reminders");
const { applyReminderAction } = require("../src/reminderActions");

// Mittwoch, 18.11.2026, 09:00 Ortszeit
const NOW = new Date(2026, 10, 18, 9, 0);

function makeDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-reminder-actions-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return openDatabase({ path: path.join(dir, "apptracker.json") });
}

const find = (db, id) => listApplications(db).find(a => a.id === id);
const kinds = (db) => collectReminders(listApplications(db), listActivities(db), NOW).map(i => i.kind);

test("Erledigt legt Aktivität Nachfassen an und leert follow_up_at", t => {
  const db = makeDb(t);
  const { id } = createApplication(db, { company: "Acme", status: "applied", follow_up_at: "2026-11-10" });
  assert.deepStrictEqual(kinds(db), ["follow_up"]);
  applyReminderAction(db, id, "done", NOW);
  assert.strictEqual(find(db, id).follow_up_at, null);
  const acts = listActivities(db).filter(a => a.application_id === id);
  assert.strictEqual(acts.length, 1);
  assert.strictEqual(acts[0].type, "follow_up");
  assert.strictEqual(new Date(acts[0].date).toISOString(), NOW.toISOString());
  assert.deepStrictEqual(kinds(db), []);
});

test("Ein erfolgtes Nachfassen erscheint nicht als Termin, ein geplantes schon", t => {
  const db = makeDb(t);
  const { id } = createApplication(db, { company: "Acme", status: "applied" });
  createActivity(db, { applicationId: id, type: "follow_up", date: new Date(2026, 10, 18, 8, 0).toISOString() });
  assert.deepStrictEqual(kinds(db), []);
  createActivity(db, { applicationId: id, type: "follow_up", date: new Date(2026, 10, 19, 10, 0).toISOString() });
  assert.deepStrictEqual(kinds(db), ["appointment"]);
});

test("+3 Tage und +1 Woche zählen ab heute, auch bei lange überfälligem Eintrag", t => {
  const db = makeDb(t);
  const { id } = createApplication(db, { company: "Acme", status: "applied", follow_up_at: "2026-10-01" });
  applyReminderAction(db, id, "snooze3", NOW);
  assert.strictEqual(find(db, id).follow_up_at, "2026-11-21");
  applyReminderAction(db, id, "snooze7", NOW);
  assert.strictEqual(find(db, id).follow_up_at, "2026-11-25");
  assert.strictEqual(listActivities(db).length, 0);
});

test("Verschieben über den Monatswechsel", t => {
  const db = makeDb(t);
  const { id } = createApplication(db, { company: "Acme", status: "applied" });
  applyReminderAction(db, id, "snooze7", new Date(2026, 11, 28, 20, 0));
  assert.strictEqual(find(db, id).follow_up_at, "2027-01-04");
});

test("Hinweis Nachfassen?: Erledigt und Verschieben lassen ihn verschwinden", t => {
  const db = makeDb(t);
  const a = createApplication(db, { company: "Acme", status: "applied", applied_at: "2026-10-20" });
  const b = createApplication(db, { company: "Beta", status: "applied", applied_at: "2026-10-20" });
  const since = new Date(2026, 9, 20).toISOString();
  for (const row of db.state.applications) row.status_history = [{ from: "planned", to: "applied", at: since }];
  assert.deepStrictEqual(kinds(db), ["follow_up_hint", "follow_up_hint"]);
  applyReminderAction(db, a.id, "done", NOW);
  applyReminderAction(db, b.id, "snooze3", NOW);
  // Der Hinweis ist weg; B erscheint als Erinnerung zum gewählten Tag.
  assert.deepStrictEqual(kinds(db), ["follow_up"]);
  assert.strictEqual(find(db, b.id).follow_up_at, "2026-11-21");
});

test("Unbekannte Aktion oder Bewerbung wirft und ändert nichts", t => {
  const db = makeDb(t);
  const { id } = createApplication(db, { company: "Acme", follow_up_at: "2026-11-10" });
  assert.throws(() => applyReminderAction(db, id, "löschen", NOW), /Unbekannte Aktion/);
  assert.throws(() => applyReminderAction(db, 999, "done", NOW), /nicht gefunden/);
  assert.strictEqual(find(db, id).follow_up_at, "2026-11-10");
  assert.strictEqual(listActivities(db).length, 0);
});
