"use strict";

// Review Punkt 13: Firmen als eigene Entität, Kontakte n:m mit Bewerbungen.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  SCHEMA_VERSION,
  openDatabase,
  createApplication,
  listApplications,
  updateApplication,
  deleteApplication,
  getApplicationDeleteImpact,
  createContact,
  listContacts,
  updateContact,
  deleteContact,
  linkContactToApplication,
  unlinkContactFromApplication,
  createActivity,
  getApplicationFull,
  listCompanies,
  createCompany,
  updateCompany,
  deleteCompany,
  getStats,
} = require("../src/db");
const { buildProofReport } = require("../src/proofExport");

function makeDb() {
  return openDatabase({ memory: true });
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-companies-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// Datei im Format von Schema 6: Kontakte hängen über application_id an genau
// einer Bewerbung, Firmen gibt es nur als Namen.
function writeSchema6File(file) {
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 6, nextApplicationId: 5, nextContactId: 5, nextActivityId: 2, nextTagId: 1 },
    settings: {},
    applications: [
      { id: 1, company: "Acme GmbH", role: "Dev", status: "applied", applied_at: "2026-09-01", created_at: "2026-09-01T10:00:00.000Z",
        employer_street: "Altweg 1", employer_zip: "10115", employer_city: "Berlin" },
      { id: 2, company: "  acme   gmbh ", role: "Lead", status: "applied", applied_at: "2026-11-01", created_at: "2026-11-01T10:00:00.000Z" },
      { id: 3, company: "Beta AG", role: "QA", status: "planned", created_at: "2026-10-01T10:00:00.000Z",
        employer_street: "Betastr. 5", employer_zip: "20095", employer_city: "Hamburg" },
      { id: 4, company: "Acme GmbH", role: "Ops", status: "applied", applied_at: "2026-10-01", created_at: "2026-10-01T10:00:00.000Z",
        employer_street: "Neuweg 9", employer_zip: "10117", employer_city: "Berlin" },
    ],
    contacts: [
      { id: 1, application_id: 1, name: "Rita Recruiter", email: "rita@acme.example", created_at: "2026-09-02T10:00:00.000Z" },
      { id: 2, application_id: 3, name: "Bernd Beta", phone: "+49 40 123", created_at: "2026-10-02T10:00:00.000Z" },
      { id: 3, application_id: 99, name: "Verwaist", created_at: "2026-10-03T10:00:00.000Z" },
    ],
    activities: [{ id: 1, application_id: 1, type: "Telefonat", date: "2026-09-05T10:00:00.000Z", created_at: "2026-09-05T10:00:00.000Z" }],
    tags: [],
    applicationTags: [],
  }));
}

test("Schema 7: Migration bildet Firmen und Verknüpfungen ohne Datenverlust", t => {
  assert.ok(SCHEMA_VERSION >= 7);
  const file = path.join(makeTempDir(t), "apptracker.json");
  writeSchema6File(file);
  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery, null);
  assert.strictEqual(db.state.meta.schemaVersion, SCHEMA_VERSION);

  // Gleiche Namen (Groß-/Kleinschreibung, Leerraum) ergeben eine Firma.
  const companies = listCompanies(db);
  assert.deepStrictEqual(companies.map(c => [c.name, c.application_count, c.contact_count]), [
    ["Acme GmbH", 3, 1],
    ["Beta AG", 1, 1],
  ]);
  // Name in der häufigsten Schreibweise, Anschrift aus der jüngsten Bewerbung mit Anschrift (id 4).
  const acme = companies[0];
  assert.deepStrictEqual([acme.street, acme.zip, acme.city], ["Neuweg 9", "10117", "Berlin"]);
  assert.strictEqual(acme.last_applied_at, "2026-11-01");
  assert.deepStrictEqual([companies[1].street, companies[1].city], ["Betastr. 5", "Hamburg"]);

  // Bewerbungen: Firmenname folgt der Firma, eigene Anschriften bleiben unverändert.
  const apps = listApplications(db);
  assert.ok(apps.filter(a => a.id !== 3).every(a => a.company_id === acme.id && a.company === "Acme GmbH"));
  const first = apps.find(a => a.id === 1);
  assert.deepStrictEqual([first.employer_street, first.employer_zip, first.employer_city], ["Altweg 1", "10115", "Berlin"]);
  assert.strictEqual(apps.find(a => a.id === 2).employer_street, null);

  // Alle Kontakte sind noch da, mit Firma und Verknüpfung; der verwaiste ohne beides.
  const contacts = listContacts(db);
  assert.strictEqual(contacts.length, 3);
  const byName = Object.fromEntries(contacts.map(c => [c.name, c]));
  assert.strictEqual(byName["Rita Recruiter"].company_id, acme.id);
  assert.deepStrictEqual(byName["Rita Recruiter"].application_ids, [1]);
  assert.strictEqual(byName["Rita Recruiter"].email, "rita@acme.example");
  assert.strictEqual(byName["Bernd Beta"].company_name, "Beta AG");
  assert.deepStrictEqual(byName["Bernd Beta"].application_ids, [3]);
  assert.strictEqual(byName.Verwaist.company_id, null);
  assert.deepStrictEqual(byName.Verwaist.application_ids, []);
  assert.ok(!("application_id" in db.state.contacts[0]), "altes Feld application_id entfällt");
  assert.deepStrictEqual(getStats(db), { applications: 4, contacts: 3, activities: 1 });

  // Neue IDs kollidieren nicht mit migrierten Firmen.
  const created = createCompany(db, { name: "Gamma" });
  assert.ok(created.id > Math.max(...companies.map(c => c.id)));

  // Nach dem Speichern liest sich die Datei identisch wieder ein (keine doppelte Migration).
  const reopened = openDatabase({ path: file });
  assert.strictEqual(reopened.state.meta.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(listCompanies(reopened).length, 3);
  assert.deepStrictEqual(reopened.state.contactApplications, db.state.contactApplications);
});

test("Integrität: fehlende Firmen und kaputte Verknüpfungen werden beim Laden repariert", t => {
  const file = path.join(makeTempDir(t), "apptracker.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 7, nextApplicationId: 3, nextContactId: 2, nextActivityId: 1, nextTagId: 1, nextCompanyId: 2 },
    companies: [{ id: 1, name: "Acme" }],
    applications: [
      { id: 1, company: "Alter Name", company_id: 1, status: "applied", created_at: "2026-11-01T10:00:00.000Z" },
      { id: 2, company: "Ohne Firma", company_id: 77, status: "applied", created_at: "2026-11-02T10:00:00.000Z" },
    ],
    contacts: [{ id: 1, name: "Max", company_id: 55, created_at: "2026-11-01T10:00:00.000Z" }],
    contactApplications: [
      { contact_id: 1, application_id: 1 },
      { contact_id: 1, application_id: 1 },
      { contact_id: 1, application_id: 9 },
      { contact_id: 8, application_id: 2 },
    ],
    activities: [], tags: [], applicationTags: [],
  }));
  const db = openDatabase({ path: file });
  const apps = listApplications(db);
  assert.strictEqual(apps.find(a => a.id === 1).company, "Acme");
  const second = apps.find(a => a.id === 2);
  assert.strictEqual(second.company, "Ohne Firma");
  assert.ok(db.state.companies.some(c => c.id === second.company_id && c.name === "Ohne Firma"));
  assert.strictEqual(db.state.contacts[0].company_id, null);
  assert.deepStrictEqual(db.state.contactApplications, [{ contact_id: 1, application_id: 1 }]);
});

test("Bewerbungen verwenden vorhandene Firmen über den Namen oder company_id", () => {
  const db = makeDb();
  const a = createApplication(db, { company: "Acme GmbH" });
  const b = createApplication(db, { company: " acme  GMBH" });
  const apps = listApplications(db);
  assert.strictEqual(listCompanies(db).length, 1);
  assert.strictEqual(apps.find(x => x.id === b.id).company, "Acme GmbH");
  const companyId = apps.find(x => x.id === a.id).company_id;
  const c = createApplication(db, { company_id: companyId });
  assert.strictEqual(listApplications(db).find(x => x.id === c.id).company, "Acme GmbH");
  assert.throws(() => createApplication(db, { company_id: 999 }), /Company not found/);
  // Eine ungültige Eingabe legt keine Firma an.
  assert.throws(() => createApplication(db, { company: "Neu AG", url: "kein-link" }), /Invalid URL/);
  assert.strictEqual(listCompanies(db).length, 1);

  // Anderer Name ordnet einer anderen Firma zu, gleicher Name (andere Schreibweise) ändert nichts.
  assert.strictEqual(updateApplication(db, a.id, { company: "ACME gmbh" }).changes, 0);
  updateApplication(db, a.id, { company: "Beta AG" });
  const moved = listApplications(db).find(x => x.id === a.id);
  assert.strictEqual(moved.company, "Beta AG");
  assert.notStrictEqual(moved.company_id, companyId);
  assert.deepStrictEqual(listCompanies(db).map(x => [x.name, x.application_count]), [["Acme GmbH", 2], ["Beta AG", 1]]);
  assert.throws(() => updateApplication(db, a.id, { company: "  " }), /cannot be empty/);
});

test("Firmen anlegen, umbenennen und löschen", () => {
  const db = makeDb();
  assert.throws(() => createCompany(db, { name: " " }), /'name' is required/);
  assert.throws(() => createCompany(db, { name: "X", website: "ftp://x" }), /Website must be/);
  const { id } = createCompany(db, { name: "Muster GmbH", street: "Hauptstr. 1", zip: "12345", city: "Musterstadt", website: "https://muster.example" });
  assert.throws(() => createCompany(db, { name: "muster gmbh" }), /gibt es bereits/);
  const app = createApplication(db, { company: "Muster GmbH", role: "Dev" });
  const contact = createContact(db, { name: "Max", company_id: id });

  // Umbenennen gilt für alle Bewerbungen der Firma.
  assert.strictEqual(updateCompany(db, id, { name: "Muster AG", city: "Neustadt" }).changes, 1);
  assert.strictEqual(listApplications(db)[0].company, "Muster AG");
  assert.strictEqual(listApplications(db)[0].company_address.city, "Neustadt");
  assert.strictEqual(updateCompany(db, id, { name: "Muster AG" }).changes, 0);
  createCompany(db, { name: "Andere" });
  assert.throws(() => updateCompany(db, id, { name: "andere" }), /gibt es bereits/);

  // Mit Bewerbungen nicht löschbar, danach schon; Kontakte bleiben ohne Firma.
  assert.throws(() => deleteCompany(db, id), /eine Bewerbung/);
  deleteApplication(db, app.id);
  assert.strictEqual(deleteCompany(db, id).changes, 1);
  assert.strictEqual(deleteCompany(db, id).changes, 0);
  const kept = listContacts(db).find(c => c.id === contact.id);
  assert.strictEqual(kept.company_id, null);
  assert.strictEqual(kept.company_name, null);
});

test("Kontakte sind n:m mit Bewerbungen verknüpft", () => {
  const db = makeDb();
  const a1 = createApplication(db, { company: "Acme", role: "Dev" });
  const a2 = createApplication(db, { company: "Acme", role: "Ops" });
  const b1 = createApplication(db, { company: "Beta", role: "QA" });

  // Ohne Firmenangabe gilt die Firma der ersten Bewerbung.
  const { id } = createContact(db, { name: "Rita", application_ids: [a1.id, a2.id, a1.id] });
  let rita = listContacts(db).find(c => c.id === id);
  assert.strictEqual(rita.company_name, "Acme");
  assert.deepStrictEqual(rita.application_ids.slice().sort(), [a1.id, a2.id].sort());
  assert.throws(() => createContact(db, { name: "X", application_ids: [999] }), /Application not found/);
  assert.throws(() => createContact(db, { name: "X", company_id: 999 }), /Company not found/);
  // Freie Personalvermittlerin ohne Firma und ohne Bewerbung.
  const free = createContact(db, { name: "Frei" });
  assert.strictEqual(listContacts(db).find(c => c.id === free.id).company_id, null);

  // Verknüpfen und Lösen.
  assert.strictEqual(linkContactToApplication(db, id, b1.id).changes, 1);
  assert.strictEqual(linkContactToApplication(db, id, b1.id).changes, 0);
  assert.throws(() => linkContactToApplication(db, id, 999), /Application not found/);
  assert.throws(() => linkContactToApplication(db, 999, b1.id), /Contact not found/);
  assert.strictEqual(unlinkContactFromApplication(db, id, a2.id).changes, 1);
  assert.strictEqual(unlinkContactFromApplication(db, id, a2.id).changes, 0);
  rita = listContacts(db).find(c => c.id === id);
  assert.deepStrictEqual(rita.applications.map(app => app.role).sort(), ["Dev", "QA"]);

  // updateContact ersetzt die Verknüpfungen und kann die Firma entfernen.
  updateContact(db, id, { application_ids: [a2.id], company_id: null, phone: "+49 30 1" });
  rita = listContacts(db).find(c => c.id === id);
  assert.deepStrictEqual(rita.application_ids, [a2.id]);
  assert.strictEqual(rita.company_id, null);
  assert.strictEqual(updateContact(db, id, { application_ids: [a2.id] }).changes, 0);
  // Früheres Einzelfeld applicationId bleibt nutzbar.
  updateContact(db, id, { applicationId: b1.id });
  assert.deepStrictEqual(listContacts(db).find(c => c.id === id).application_ids, [b1.id]);
  // Leere Felder löschen eine Angabe.
  updateContact(db, id, { phone: "" });
  assert.strictEqual(listContacts(db).find(c => c.id === id).phone, null);

  // Löschen einer Bewerbung lässt den Kontakt bestehen, Löschen des Kontakts entfernt die Verknüpfungen.
  linkContactToApplication(db, id, a1.id);
  assert.deepStrictEqual(getApplicationDeleteImpact(db, b1.id), { contacts: 1, activities: 0, documents: 0, proofs: 0 });
  deleteApplication(db, b1.id);
  assert.deepStrictEqual(listContacts(db).find(c => c.id === id).application_ids, [a1.id]);
  deleteContact(db, id);
  assert.ok(!db.state.contactApplications.some(row => row.contact_id === id));
});

test("getApplicationFull liefert Firma, weitere Bewerbungen und Kontakte der Firma", () => {
  const db = makeDb();
  const old = createApplication(db, { company: "Acme", role: "Dev", applied_at: "2025-03-01", result: "rejected" });
  const current = createApplication(db, { company: "Acme", role: "Lead", applied_at: "2026-11-01" });
  const newer = createApplication(db, { company: "acme", role: "CTO", applied_at: "2026-11-10" });
  createApplication(db, { company: "Beta", role: "QA" });
  const rita = createContact(db, { name: "Rita", application_ids: [old.id] });
  const max = createContact(db, { name: "Max", application_ids: [current.id] });
  createActivity(db, { applicationId: current.id, type: "Telefonat" });

  const full = getApplicationFull(db, current.id);
  assert.strictEqual(full.company.name, "Acme");
  assert.deepStrictEqual(full.contacts.map(c => c.id), [max.id]);
  assert.deepStrictEqual(full.company_contacts.map(c => c.id), [rita.id]);
  assert.deepStrictEqual(full.other_applications.map(a => a.role), ["CTO", "Dev"]);
  assert.strictEqual(full.other_applications[1].result, "rejected");
  assert.strictEqual(full.activities.length, 1);
  assert.ok(!full.other_applications.some(a => a.id === current.id));
  assert.strictEqual(getApplicationFull(db, newer.id).other_applications.length, 2);
});

test("Nachweis nutzt die Firmenanschrift, eine eigene Anschrift der Bewerbung hat Vorrang", () => {
  const db = makeDb();
  const { id: companyId } = createCompany(db, { name: "Acme", street: "Firmenweg 1", zip: "10115", city: "Berlin" });
  createApplication(db, { company_id: companyId, role: "Dev", status: "applied", applied_at: "2026-11-03" });
  createApplication(db, { company: "Acme", role: "Ops", status: "applied", applied_at: "2026-11-04", employer_city: "München" });
  const report = buildProofReport(listApplications(db), { from: "2026-11-01", to: "2026-11-30" }, {});
  const rows = Object.fromEntries(report.rows.map(r => [r.role, r]));
  assert.deepStrictEqual([rows.Dev.street, rows.Dev.zip, rows.Dev.city], ["Firmenweg 1", "10115", "Berlin"]);
  assert.deepStrictEqual([rows.Ops.street, rows.Ops.zip, rows.Ops.city], ["", "", "München"]);
});
