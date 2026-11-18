"use strict";

// Review P4, kleiner Bug: listActivities lieferte kein application_role, die
// Aktivitätenliste zeigte deshalb nie die Rolle der Bewerbung.

const test = require("node:test");
const assert = require("node:assert");

const {
  openDatabase,
  createApplication,
  updateApplication,
  createActivity,
  listActivities,
} = require("../src/db");

test("listActivities liefert Firma und Rolle der Bewerbung", () => {
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: "Acme", role: "Entwickler" });
  createActivity(db, { applicationId: id, type: "follow_up" });
  const [row] = listActivities(db);
  assert.strictEqual(row.application_company, "Acme");
  assert.strictEqual(row.application_role, "Entwickler");
});

test("listActivities liefert null als Rolle, wenn die Bewerbung keine hat", () => {
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: "Acme" });
  createActivity(db, { applicationId: id, type: "follow_up" });
  assert.strictEqual(listActivities(db)[0].application_role, null);
});

test("listActivities zeigt eine geänderte Rolle sofort", () => {
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: "Acme", role: "Alt" });
  createActivity(db, { applicationId: id, type: "follow_up" });
  updateApplication(db, id, { role: "Neu" });
  assert.strictEqual(listActivities(db)[0].application_role, "Neu");
});
