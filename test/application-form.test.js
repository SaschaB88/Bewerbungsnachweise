"use strict";

// Review P4 "Pflichtfelder angleichen": Formular und Backend verlangen
// dieselben Pflichtfelder. Die Rolle ist überall freiwillig.

const test = require("node:test");
const assert = require("node:assert");

const { openDatabase, createApplication, updateApplication, listApplications } = require("../src/db");

const load = () => import("../src/applicationForm.mjs");

const STATUS = [{ value: "planned", label: "Geplant" }, { value: "applied", label: "Beworben" }];

function form(fields = {}) {
  return { company: "Acme", role: "", status: "planned", url: "", ...fields };
}

test("Formular: nur Unternehmen und Status sind Pflicht", async () => {
  const { REQUIRED_APPLICATION_FIELDS, isRequiredApplicationField } = await load();
  assert.deepStrictEqual([...REQUIRED_APPLICATION_FIELDS], ["company", "status"]);
  assert.strictEqual(isRequiredApplicationField("role"), false);
});

test("Formular: ohne Rolle gültig, ohne Unternehmen nicht", async () => {
  const { validateApplicationForm } = await load();
  assert.strictEqual(validateApplicationForm(form(), STATUS), null);
  assert.strictEqual(validateApplicationForm(form({ company: "   " }), STATUS), "Unternehmen ist erforderlich");
});

test("Formular: Status und URL werden geprüft", async () => {
  const { validateApplicationForm } = await load();
  assert.strictEqual(validateApplicationForm(form({ status: "kaputt" }), STATUS), "Ungültiger Status ausgewählt");
  assert.match(validateApplicationForm(form({ url: "javascript:alert(1)" }), STATUS), /gültige URL/);
  assert.strictEqual(validateApplicationForm(form({ url: " https://example.com/job " }), STATUS), null);
});

test("Backend nimmt an, was das Formular als gültig ansieht (ohne Rolle)", async () => {
  const { validateApplicationForm } = await load();
  const f = form();
  assert.strictEqual(validateApplicationForm(f, STATUS), null);
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: f.company, role: f.role, status: f.status });
  assert.strictEqual(listApplications(db).find(a => a.id === id).role, null);
});

test("Backend lehnt ab, was das Formular ablehnt (ohne Unternehmen)", async () => {
  const { validateApplicationForm } = await load();
  assert.notStrictEqual(validateApplicationForm(form({ company: "" }), STATUS), null);
  const db = openDatabase({ memory: true });
  assert.throws(() => createApplication(db, { company: "", role: "Entwickler" }), /'company' is required/);
});

test("Bearbeiten: leere Rolle leert die gespeicherte Rolle", () => {
  const db = openDatabase({ memory: true });
  const { id } = createApplication(db, { company: "Acme", role: "Entwickler" });
  updateApplication(db, id, { role: "" });
  assert.strictEqual(listApplications(db).find(a => a.id === id).role, null);
});
