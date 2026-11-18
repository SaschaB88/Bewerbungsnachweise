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
  listApplications,
  getApplicationFull,
  getApplicationFieldOptions,
  SCHEMA_VERSION,
} = require("../src/db");
const { parseDay, localDayString } = require("../src/applicationFields");

function makeDb() {
  return openDatabase({ memory: true });
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-fields-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function getApp(db, id) {
  return listApplications(db).find(row => row.id === id);
}

test("neue Bewerbung hat alle zusätzlichen Felder mit Leerwerten", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme" });
  const app = getApp(db, id);
  assert.strictEqual(app.applied_at, null);
  assert.strictEqual(app.channel, null);
  assert.strictEqual(app.source, null);
  assert.strictEqual(app.placement_proposal, false);
  assert.strictEqual(app.vv_number, null);
  assert.strictEqual(app.vv_response_due, null);
  assert.strictEqual(app.employer_street, null);
  assert.strictEqual(app.employer_zip, null);
  assert.strictEqual(app.employer_city, null);
  assert.strictEqual(app.location, null);
  assert.strictEqual(app.work_mode, null);
  assert.strictEqual(app.employment_type, null);
  assert.strictEqual(app.salary_range, null);
  assert.strictEqual(app.reference_number, null);
  assert.strictEqual(app.result, null);
  assert.strictEqual(app.closed_at, null);
  assert.strictEqual(app.archived, false);
  assert.strictEqual(app.updated_at, app.created_at);
});

test("createApplication speichert die Nachweis-Felder", () => {
  const db = makeDb();
  const { id } = createApplication(db, {
    company: "Acme",
    status: "Beworben",
    applied_at: "2026-11-03",
    channel: "email",
    source: " StepStone ",
    placement_proposal: true,
    vv_number: "VV-123",
    vv_response_due: "2026-11-20",
    employer_street: "Hauptstr. 1",
    employer_zip: "10115",
    employer_city: "Berlin",
    location: "Berlin",
    work_mode: "hybrid",
    employment_type: "full_time",
    salary_range: "50–60 k€",
    reference_number: "JOB-42",
  });
  const app = getApplicationFull(db, id).application;
  assert.strictEqual(app.applied_at, "2026-11-03");
  assert.strictEqual(app.channel, "email");
  assert.strictEqual(app.source, "StepStone");
  assert.strictEqual(app.placement_proposal, true);
  assert.strictEqual(app.vv_number, "VV-123");
  assert.strictEqual(app.vv_response_due, "2026-11-20");
  assert.strictEqual(app.employer_city, "Berlin");
  assert.strictEqual(app.work_mode, "hybrid");
  assert.strictEqual(app.employment_type, "full_time");
  assert.strictEqual(app.reference_number, "JOB-42");
});

test("ungültige Werte werden abgelehnt", () => {
  const db = makeDb();
  assert.throws(() => createApplication(db, { company: "A", applied_at: "03.11.2026" }), /Invalid date for 'applied_at'/);
  assert.throws(() => createApplication(db, { company: "A", applied_at: "2026-02-30" }), /Invalid date/);
  assert.throws(() => createApplication(db, { company: "A", channel: "Brieftaube" }), /Invalid value for 'channel'/);
  assert.throws(() => createApplication(db, { company: "A", employment_type: "Vollzeit" }), /Invalid value for 'employment_type'/);
  assert.throws(() => createApplication(db, { company: "A", archived: "ja" }), /Invalid value for 'archived'/);
  assert.throws(() => createApplication(db, { company: "A", source: "x".repeat(2001) }), /too long/);
  // Fehlgeschlagene Anlagen hinterlassen nichts.
  assert.strictEqual(listApplications(db).length, 0);
});

test("updateApplication ändert, leert und setzt updated_at", async () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme", channel: "post", source: "Indeed" });
  const before = getApp(db, id);
  await new Promise(resolve => setTimeout(resolve, 5));
  const res = updateApplication(db, id, { channel: "online_portal", source: "", applied_at: "2026-10-01" });
  assert.strictEqual(res.changes, 1);
  const after = getApp(db, id);
  assert.strictEqual(after.channel, "online_portal");
  assert.strictEqual(after.source, null);
  assert.strictEqual(after.applied_at, "2026-10-01");
  assert.ok(after.updated_at > before.updated_at, "updated_at wird fortgeschrieben");
  assert.strictEqual(after.created_at, before.created_at);
  // Unveränderte Werte zählen nicht als Änderung.
  assert.strictEqual(updateApplication(db, id, { channel: "online_portal" }).changes, 0);
  // Nicht übergebene Felder bleiben erhalten.
  updateApplication(db, id, { company: "Acme GmbH" });
  assert.strictEqual(getApp(db, id).applied_at, "2026-10-01");
  assert.throws(() => updateApplication(db, id, { closed_at: "gestern" }), /Invalid date for 'closed_at'/);
});

test("Ergebnis ohne Abschlussdatum setzt closed_at auf heute", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme" });
  updateApplication(db, id, { result: "rejected" });
  assert.strictEqual(getApp(db, id).closed_at, localDayString());
  // Ein vorhandenes oder explizit angegebenes Datum wird nicht überschrieben.
  updateApplication(db, id, { closed_at: "2026-09-01" });
  updateApplication(db, id, { result: "withdrawn" });
  assert.strictEqual(getApp(db, id).closed_at, "2026-09-01");
  const other = createApplication(db, { company: "Beta", result: "no_response", closed_at: "2026-08-15" });
  assert.strictEqual(getApp(db, other.id).closed_at, "2026-08-15");
});

test("archived lässt sich setzen und zurücknehmen", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme" });
  updateApplication(db, id, { archived: true });
  assert.strictEqual(getApp(db, id).archived, true);
  updateApplication(db, id, { archived: false });
  assert.strictEqual(getApp(db, id).archived, false);
});

test("parseDay akzeptiert nur gültige Kalendertage", () => {
  assert.strictEqual(parseDay("2024-02-29"), "2024-02-29");
  assert.strictEqual(parseDay("2023-02-29"), undefined);
  assert.strictEqual(parseDay(""), null);
  assert.strictEqual(parseDay(null), null);
  assert.strictEqual(parseDay("morgen"), undefined);
  assert.strictEqual(parseDay(42), undefined);
  const local = new Date(2026, 10, 18, 12, 0, 0);
  assert.strictEqual(parseDay(local.toISOString()), "2026-11-18");
});

test("Optionen für die Oberfläche enthalten Schlüssel und Bezeichnungen", () => {
  const opts = getApplicationFieldOptions();
  assert.ok(opts.channels.some(o => o.value === "online_portal" && o.label === "Online-Portal"));
  assert.ok(opts.sources.includes("Jobbörse der BA"));
  assert.ok(opts.employmentTypes.some(o => o.value === "apprenticeship"));
  assert.ok(opts.results.length > 0);
  // Änderungen an der Kopie wirken nicht auf die Originale.
  opts.channels[0].label = "x";
  assert.notStrictEqual(getApplicationFieldOptions().channels[0].label, "x");
});

test("neue Datei wird mit aktueller schemaVersion gespeichert", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  createApplication(db, { company: "Acme" });
  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(parsed.meta.schemaVersion, SCHEMA_VERSION);
  assert.ok(Object.prototype.hasOwnProperty.call(parsed.applications[0], "applied_at"));
});

test("Migration von Version 1 ergänzt Felder und übernimmt das Bewerbungsdatum", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const createdLocalNoon = new Date(2026, 9, 5, 12, 0, 0).toISOString();
  const v1 = {
    meta: { nextApplicationId: 3, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    applications: [
      { id: 1, company: "Acme", role: "Dev", status: "Beworben", url: null, notes: null, created_at: createdLocalNoon },
      { id: 2, company: "Beta", role: null, status: "Geplant", url: null, notes: null, created_at: createdLocalNoon },
    ],
    contacts: [],
    activities: [],
    tags: [],
    applicationTags: [],
  };
  fs.writeFileSync(file, JSON.stringify(v1));

  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery, null);
  assert.strictEqual(db.state.meta.schemaVersion, SCHEMA_VERSION);
  const acme = getApp(db, 1);
  const beta = getApp(db, 2);
  assert.strictEqual(acme.applied_at, "2026-10-05", "abgeschickte Bewerbung bekommt created_at als Bewerbungsdatum");
  assert.strictEqual(beta.applied_at, null, "geplante Bewerbung bleibt ohne Datum");
  assert.strictEqual(acme.archived, false);
  assert.strictEqual(acme.channel, null);
  assert.strictEqual(acme.updated_at, acme.created_at);

  // Nach dem ersten Speichern steht die neue Version in der Datei, das Backup
  // enthält noch den alten Stand.
  updateApplication(db, 2, { notes: "neu" });
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(saved.meta.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(saved.applications.find(a => a.id === 1).applied_at, "2026-10-05");
  const backup = JSON.parse(fs.readFileSync(`${file}.bak1`, "utf8"));
  assert.strictEqual(backup.meta.schemaVersion, undefined);

  // Ein bewusst geleertes Bewerbungsdatum wird beim nächsten Laden nicht neu befüllt.
  updateApplication(db, 1, { applied_at: "" });
  const reopened = openDatabase({ path: file });
  assert.strictEqual(getApp(reopened, 1).applied_at, null);
});

test("Datei aus einer neueren App-Version wird nur lesend geöffnet", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const future = {
    meta: { schemaVersion: SCHEMA_VERSION + 1, nextApplicationId: 2, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    applications: [{ id: 1, company: "Acme", status: "Beworben", created_at: "2026-11-01T10:00:00.000Z", future_field: "x" }],
  };
  const raw = JSON.stringify(future);
  fs.writeFileSync(file, raw);

  const db = openDatabase({ path: file });
  assert.ok(db.recovery);
  assert.strictEqual(db.recovery.newerSchema, true);
  assert.strictEqual(db.readOnly, true);
  assert.strictEqual(db.recovery.corruptCopyPath, null);
  assert.deepStrictEqual(listApplications(db).map(a => a.company), ["Acme"]);
  assert.throws(() => createApplication(db, { company: "Beta" }), /neueren Version/);
  assert.strictEqual(fs.readFileSync(file, "utf8"), raw, "Datei bleibt unverändert");
  assert.deepStrictEqual(fs.readdirSync(dir), ["apptracker.json"], "keine Kopien oder Backups");
});
