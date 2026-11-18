"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  openDatabase,
  createApplication,
  listApplications,
  getSettings,
  updateSettings,
  SCHEMA_VERSION,
  MAX_MONTHLY_GOAL,
} = require("../src/db");
const { daysLeftInMonth, computeMonthlyGoal, monthlyGoalText } = require("../src/monthlyGoal");

const NOV_18 = new Date(2026, 10, 18, 9, 30);

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-goal-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function seed(db) {
  createApplication(db, { company: "A", status: "Beworben", applied_at: "2026-11-01" });
  createApplication(db, { company: "B", status: "Abgelehnt", applied_at: "2026-11-18" });
  createApplication(db, { company: "C", status: "Beworben", applied_at: "2026-11-30", archived: true });
  // Zählen nicht: geplant, anderer Monat, ohne Bewerbungsdatum
  createApplication(db, { company: "D", status: "Geplant", applied_at: "2026-11-05" });
  createApplication(db, { company: "E", status: "Beworben", applied_at: "2026-10-31" });
  createApplication(db, { company: "F", status: "Beworben", applied_at: "2026-12-01" });
  createApplication(db, { company: "G", status: "Beworben", applied_at: null });
}

test("verbleibende Tage zählen ohne den heutigen Tag", () => {
  assert.strictEqual(daysLeftInMonth(NOV_18), 12);
  assert.strictEqual(daysLeftInMonth(new Date(2026, 10, 30, 23, 59)), 0);
  assert.strictEqual(daysLeftInMonth(new Date(2026, 10, 1)), 29);
  assert.strictEqual(daysLeftInMonth(new Date(2028, 1, 1)), 28); // Schaltjahr
});

test("zählt wie der Nachweis: nach Bewerbungsdatum, ohne geplante, mit archivierten", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  const p = computeMonthlyGoal(listApplications(db), 5, NOV_18);
  assert.strictEqual(p.count, 3);
  assert.strictEqual(p.goal, 5);
  assert.strictEqual(p.remaining, 2);
  assert.strictEqual(p.reached, false);
  assert.strictEqual(p.percent, 60);
  assert.strictEqual(p.monthLabel, "November");
  assert.strictEqual(p.daysLeft, 12);
  assert.deepStrictEqual(p.period, { from: "2026-11-01", to: "2026-11-30" });
  assert.strictEqual(monthlyGoalText(p), "3 von 5 im November, noch 12 Tage");
});

test("Ziel erreicht oder übertroffen: Balken bei 100 %", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  const p = computeMonthlyGoal(listApplications(db), 2, NOV_18);
  assert.strictEqual(p.reached, true);
  assert.strictEqual(p.remaining, 0);
  assert.strictEqual(p.percent, 100);
  assert.strictEqual(monthlyGoalText(p), "3 von 2 im November, Ziel erreicht");
});

test("ohne Ziel: nur Anzahl, kein Prozentwert", () => {
  const p = computeMonthlyGoal([], null, NOV_18);
  assert.strictEqual(p.goal, null);
  assert.strictEqual(p.percent, null);
  assert.strictEqual(p.remaining, null);
  assert.strictEqual(p.reached, false);
  assert.strictEqual(monthlyGoalText(p), "0 Bewerbungen im November, kein Monatsziel festgelegt");
  assert.strictEqual(computeMonthlyGoal(undefined, 0, NOV_18).goal, null);
});

test("Text für letzten Tag und einen verbleibenden Tag", () => {
  const last = computeMonthlyGoal([], 5, new Date(2026, 10, 30));
  assert.strictEqual(monthlyGoalText(last), "0 von 5 im November, heute ist der letzte Tag");
  const oneLeft = computeMonthlyGoal([], 5, new Date(2026, 10, 29));
  assert.strictEqual(monthlyGoalText(oneLeft), "0 von 5 im November, noch 1 Tag");
});

test("Monatsziel speichern: Zahl, Ziffern-String, leeren und validieren", () => {
  const db = openDatabase({ memory: true });
  assert.strictEqual(getSettings(db).monthly_goal, null);
  assert.deepStrictEqual(updateSettings(db, { monthly_goal: 5 }), { changes: 1 });
  assert.strictEqual(getSettings(db).monthly_goal, 5);
  assert.deepStrictEqual(updateSettings(db, { monthly_goal: " 5 " }), { changes: 0 });
  updateSettings(db, { monthly_goal: "8" });
  assert.strictEqual(getSettings(db).monthly_goal, 8);
  // Andere Einstellungen lassen das Ziel unberührt
  updateSettings(db, { applicant_name: "Max" });
  assert.strictEqual(getSettings(db).monthly_goal, 8);
  updateSettings(db, { monthly_goal: "" });
  assert.strictEqual(getSettings(db).monthly_goal, null);
  updateSettings(db, { monthly_goal: 3 });
  updateSettings(db, { monthly_goal: 0 });
  assert.strictEqual(getSettings(db).monthly_goal, null);
  for (const bad of [-1, 2.5, "abc", "5x", "-3", MAX_MONTHLY_GOAL + 1, true, {}]) {
    assert.throws(() => updateSettings(db, { monthly_goal: bad }), /Monatsziel/, String(bad));
  }
  assert.strictEqual(getSettings(db).monthly_goal, null);
});

test("Monatsziel überlebt einen Neustart (ab Schema 4)", t => {
  assert.ok(SCHEMA_VERSION >= 4);
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  updateSettings(db, { monthly_goal: 5 });
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(saved.meta.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(saved.settings.monthly_goal, 5);
  assert.strictEqual(getSettings(openDatabase({ path: file })).monthly_goal, 5);
});

test("Datei aus Schema 3 wird ohne Ziel auf die aktuelle Version gehoben, Angaben bleiben", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 3, nextApplicationId: 1, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    settings: { applicant_name: "Max", customer_number: "123", bg_number: null },
    applications: [], contacts: [], activities: [], tags: [], applicationTags: [],
  }));
  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery, null);
  assert.strictEqual(db.state.meta.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(getSettings(db), { applicant_name: "Max", customer_number: "123", bg_number: null, monthly_goal: null });
});

test("ungültiges Ziel in der Datei wird beim Laden verworfen", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 4, nextApplicationId: 1, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    settings: { monthly_goal: -4 },
    applications: [], contacts: [], activities: [], tags: [], applicationTags: [],
  }));
  assert.strictEqual(getSettings(openDatabase({ path: file })).monthly_goal, null);
});
