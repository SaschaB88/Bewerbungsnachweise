"use strict";

// CSV-Import von Bewerbungen aus einer Excel-Liste.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { openDatabase, createApplication, listApplications, updateApplication } = require("../src/db");
const {
  decodeCsvBuffer,
  detectDelimiter,
  parseCsv,
  mapColumns,
  parseImportDate,
  buildImportPreview,
  importApplications,
} = require("../src/csvImport");
const { buildProofReport, renderProofCsv } = require("../src/proofExport");

test("decodeCsvBuffer liest UTF-8 mit BOM und Windows-1252 aus Excel", () => {
  assert.strictEqual(decodeCsvBuffer(Buffer.from("﻿Firma;Straße\n", "utf8")), "Firma;Straße\n");
  const ansi = Buffer.from([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72, 0x3b, 0xdf]); // "Müller;ß" in Windows-1252
  assert.strictEqual(decodeCsvBuffer(ansi), "Müller;ß");
});

test("detectDelimiter erkennt Semikolon, Komma und Tab", () => {
  assert.strictEqual(detectDelimiter("Firma;Stelle;Datum\nA;B;C"), ";");
  assert.strictEqual(detectDelimiter("Firma,Stelle,Datum\n"), ",");
  assert.strictEqual(detectDelimiter("Firma\tStelle\n"), "\t");
  assert.strictEqual(detectDelimiter('"A;B",C,D\n'), ",");
});

test("parseCsv versteht Anführungszeichen, Umbrüche und leere Zeilen", () => {
  const rows = parseCsv('Firma;Notiz\r\n"Acme; GmbH";"Zeile 1\nZeile ""2"""\r\n;\r\nBeta;x', ";");
  assert.deepStrictEqual(rows.map(r => r.cells), [
    ["Firma", "Notiz"],
    ["Acme; GmbH", 'Zeile 1\nZeile "2"'],
    ["Beta", "x"],
  ]);
  assert.deepStrictEqual(rows.map(r => r.line), [1, 2, 5]);
});

test("mapColumns ordnet übliche Überschriften zu", () => {
  const cols = mapColumns(["Firma", "Stelle", "Beworben am", "Status", "Art der Bewerbung", "Link", "Gehalt", "Bemerkung", "Lieblingsfarbe", "Unternehmen"]);
  assert.deepStrictEqual(cols.map(c => c.field), [
    "company", "role", "applied_at", "status", "channel", "url", "salary_range", "notes", null, null,
  ]);
});

test("parseImportDate akzeptiert deutsche und ISO-Daten", () => {
  assert.strictEqual(parseImportDate("18.11.2026"), "2026-11-18");
  assert.strictEqual(parseImportDate("1.2.26"), "2026-02-01");
  assert.strictEqual(parseImportDate("2026-11-18"), "2026-11-18");
  assert.strictEqual(parseImportDate("18.11.2026 14:30"), "2026-11-18");
  assert.strictEqual(parseImportDate(""), null);
  assert.strictEqual(parseImportDate("31.02.2026"), undefined);
  assert.strictEqual(parseImportDate("morgen"), undefined);
});

test("buildImportPreview wandelt Zeilen um und meldet Fehler je Zeile", () => {
  const csv = [
    "Firma;Stelle;Datum;Status;Bewerbungsweg;Vermittlungsvorschlag;Link;Bemerkung;Ansprechpartner",
    "Acme GmbH;Entwickler;03.11.2026;Absage;E-Mail;ja;www.acme.de/jobs;nett;Frau Muster",
    ";Ohne Firma;04.11.2026;;;;;;",
    "Beta AG;Admin;35.11.2026;;;;;;",
    "Gamma KG;Support;;;;;;;",
    "Delta;Test;05.11.2026;Wartet noch;Brieftaube;;kein link;;",
  ].join("\n");
  const preview = buildImportPreview(csv);
  assert.strictEqual(preview.delimiter, ";");
  assert.deepStrictEqual(preview.counts, { total: 5, importable: 3, errors: 2, duplicates: 0 });

  const [acme, noCompany, badDate, gamma, delta] = preview.rows;
  assert.deepStrictEqual(acme.input, {
    company: "Acme GmbH",
    role: "Entwickler",
    applied_at: "2026-11-03",
    result: "rejected",
    status: "rejected",
    channel: "email",
    placement_proposal: true,
    url: "https://www.acme.de/jobs",
    notes: "nett\nAnsprechpartner: Frau Muster",
  });
  assert.deepStrictEqual(noCompany.errors, ["Unternehmen fehlt"]);
  assert.match(badDate.errors[0], /kein gültiges Datum/);
  assert.strictEqual(gamma.input.status, "planned");
  assert.strictEqual(delta.input.status, "applied");
  assert.strictEqual(delta.warnings.length, 2);
  assert.strictEqual(delta.input.notes, "Status: Wartet noch\nBewerbungsweg: Brieftaube\nLink: kein link");
});

function tempDb(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-csv-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "apptracker.json");
  return { db: openDatabase({ path: file }), file };
}

test("importApplications legt Bewerbungen an und überspringt Doppelte", t => {
  const { db, file } = tempDb(t);
  createApplication(db, { company: "Acme GmbH", role: "Entwickler", applied_at: "2026-11-03", status: "applied" });
  const csv = "Firma;Stelle;Datum;Tags\nacme gmbh;Entwickler;03.11.2026;\nNeu AG;Dev;04.11.2026;IT, Remote\nNeu AG;Dev;04.11.2026;\n";
  const preview = buildImportPreview(csv, db);
  assert.deepStrictEqual(preview.counts, { total: 3, importable: 1, errors: 0, duplicates: 2 });
  const res = importApplications(db, preview);
  assert.strictEqual(res.imported, 1);
  const neu = listApplications(openDatabase({ path: file })).find(a => a.company === "Neu AG");
  assert.ok(neu);
  assert.strictEqual(neu.status, "applied");
  assert.deepStrictEqual(neu.tags.slice().sort(), ["IT", "Remote"]);
});

test("Vorschau zeigt Fehler aus der Datenbankprüfung, Import ist alles oder nichts", t => {
  const { db } = tempDb(t);
  const csv = `Firma;Ort\nOk GmbH;Berlin\nZu lang AG;${"x".repeat(2100)}\n`;
  const preview = buildImportPreview(csv, db);
  assert.strictEqual(preview.counts.importable, 1);
  assert.match(preview.rows[1].errors[0], /too long/);
  assert.strictEqual(db.state.applications.length, 0, "Vorschau ändert nichts");

  // Wird eine fehlerhafte Zeile trotzdem übergeben, bleibt alles unverändert.
  const forced = { rows: preview.rows.map(r => ({ ...r, errors: [] })) };
  assert.throws(() => importApplications(db, forced), /Zeile 3/);
  assert.strictEqual(db.state.applications.length, 0);
});

test("der eigene CSV-Nachweis lässt sich wieder importieren", t => {
  const { db } = tempDb(t);
  const app = createApplication(db, {
    company: "=Formel GmbH", role: "Dev", status: "applied", applied_at: "2026-11-02",
    channel: "online_portal", source: "StepStone", placement_proposal: true, vv_number: "VV-1",
    employer_street: "Hauptstr. 1", employer_zip: "10115", employer_city: "Berlin", reference_number: "K-7",
  });
  updateApplication(db, app.id, { result: "rejected", closed_at: "2026-11-10" });
  const csv = renderProofCsv(buildProofReport(listApplications(db), { from: "2026-11-01", to: "2026-11-30" }, {}));
  const target = tempDb(t).db;
  const preview = buildImportPreview(decodeCsvBuffer(Buffer.from(csv, "utf8")), target);
  assert.strictEqual(preview.counts.importable, 1);
  const input = preview.rows[0].input;
  assert.strictEqual(input.company, "=Formel GmbH");
  assert.strictEqual(input.applied_at, "2026-11-02");
  assert.strictEqual(input.channel, "online_portal");
  assert.strictEqual(input.placement_proposal, true);
  assert.strictEqual(input.vv_number, "VV-1");
  assert.strictEqual(input.employer_city, "Berlin");
  assert.strictEqual(input.result, "rejected");
  assert.strictEqual(input.status, "rejected");
  assert.strictEqual(input.closed_at, "2026-11-10");
  assert.strictEqual(input.notes, undefined);
});

test("ohne Unternehmensspalte gibt es eine verständliche Meldung", () => {
  assert.throws(() => buildImportPreview("Name;Telefon\nA;B\n"), /Keine Spalte für das Unternehmen/);
  assert.throws(() => buildImportPreview("\n\n"), /keine Daten/);
});
