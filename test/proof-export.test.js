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
} = require("../src/db");
const {
  parsePeriod,
  monthPeriod,
  selectProofApplications,
  buildProofReport,
  proofFileName,
  csvCell,
  renderProofCsv,
  renderProofHtml,
  formatDayDe,
} = require("../src/proofExport");

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-proof-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function seed(db) {
  createApplication(db, {
    company: "Beta GmbH",
    role: "Buchhalter",
    status: "Beworben",
    applied_at: "2026-11-10",
    channel: "email",
    source: "StepStone",
    employer_street: "Hauptstr. 1",
    employer_zip: "10115",
    employer_city: "Berlin",
  });
  createApplication(db, {
    company: "Alpha AG",
    role: "Controller",
    status: "Abgelehnt",
    applied_at: "2026-11-01",
    channel: "online_portal",
    placement_proposal: true,
    vv_number: "VV-4711",
    result: "rejected",
    closed_at: "2026-11-15",
  });
  createApplication(db, { company: "Gamma", status: "Beworben", applied_at: "2026-11-30", archived: true });
  createApplication(db, { company: "Zu früh", status: "Beworben", applied_at: "2026-10-31" });
  createApplication(db, { company: "Zu spät", status: "Beworben", applied_at: "2026-12-01" });
  createApplication(db, { company: "Nur geplant", status: "Geplant", applied_at: "2026-11-05" });
  createApplication(db, { company: "Ohne Datum", status: "Beworben" });
}

const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };

test("parsePeriod prüft Pflichtangaben, Format und Reihenfolge", () => {
  assert.deepStrictEqual(parsePeriod(NOVEMBER), NOVEMBER);
  assert.throws(() => parsePeriod({ from: "2026-11-01" }), /Zeitraum/);
  assert.throws(() => parsePeriod({ from: "2026-02-30", to: "2026-03-01" }), /Zeitraum/);
  assert.throws(() => parsePeriod({ from: "2026-12-01", to: "2026-11-01" }), /nach dem Ende/);
});

test("monthPeriod liefert ersten und letzten Tag des Monats", () => {
  assert.deepStrictEqual(monthPeriod(new Date(2026, 10, 18)), NOVEMBER);
  assert.deepStrictEqual(monthPeriod(new Date(2026, 0, 15), -1), { from: "2025-12-01", to: "2025-12-31" });
  assert.deepStrictEqual(monthPeriod(new Date(2028, 1, 3)), { from: "2028-02-01", to: "2028-02-29" });
});

test("Auswahl: nur Bewerbungen im Zeitraum, ohne geplante, inkl. archivierter, chronologisch", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  const selected = selectProofApplications(listApplications(db), NOVEMBER);
  assert.deepStrictEqual(selected.map(a => a.company), ["Alpha AG", "Beta GmbH", "Gamma"]);
});

test("buildProofReport erzeugt Zeilen im Stil des Vordrucks", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  updateSettings(db, { applicant_name: "Max Muster", customer_number: "123D456789", bg_number: "12345BG0001234" });
  const report = buildProofReport(listApplications(db), NOVEMBER, getSettings(db), new Date(2026, 11, 2));
  assert.strictEqual(report.periodLabel, "01.11.2026 bis 30.11.2026");
  assert.strictEqual(report.createdAt, "02.12.2026");
  assert.deepStrictEqual(report.profile, {
    applicantName: "Max Muster",
    customerNumber: "123D456789",
    bgNumber: "12345BG0001234",
  });
  assert.strictEqual(report.rows.length, 3);
  const [alpha, beta, gamma] = report.rows;
  assert.strictEqual(alpha.number, 1);
  assert.strictEqual(alpha.date, "01.11.2026");
  assert.strictEqual(alpha.channel, "Online-Portal");
  assert.strictEqual(alpha.placement, "Ja, Nr. VV-4711");
  assert.strictEqual(alpha.result, "Absage erhalten (15.11.2026)");
  assert.strictEqual(beta.number, 2);
  assert.strictEqual(beta.channel, "E-Mail");
  assert.strictEqual(beta.street, "Hauptstr. 1");
  assert.strictEqual(beta.zip, "10115");
  assert.strictEqual(beta.city, "Berlin");
  // Ohne Ergebnis steht der aktuelle Status in der Spalte "Ergebnis / Stand".
  assert.strictEqual(beta.result, "Beworben");
  assert.strictEqual(gamma.placement, "");
});

test("proofFileName enthält den Zeitraum", () => {
  assert.strictEqual(proofFileName(NOVEMBER, "pdf"), "Eigenbemuehungen_2026-11-01_bis_2026-11-30.pdf");
});

test("formatDayDe wandelt ISO-Tage um und ignoriert anderes", () => {
  assert.strictEqual(formatDayDe("2026-01-05"), "05.01.2026");
  assert.strictEqual(formatDayDe(null), "");
  assert.strictEqual(formatDayDe("gestern"), "");
});

test("CSV: Semikolon, CRLF, BOM und korrektes Quoting", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  createApplication(db, { company: 'Firma "Quote"; mit Semikolon', role: "=HYPERLINK(\"x\")", status: "Beworben", applied_at: "2026-11-20" });
  const csv = renderProofCsv(buildProofReport(listApplications(db), NOVEMBER, getSettings(db)));
  assert.ok(csv.startsWith("﻿"), "BOM für Excel");
  const lines = csv.slice(1).split("\r\n");
  assert.strictEqual(lines[lines.length - 1], "", "endet mit CRLF");
  assert.strictEqual(lines[0], "Lfd. Nr.;Bewerbungsdatum;Arbeitgeber;Straße;PLZ;Ort;Stelle;Kennziffer;Art der Bewerbung;Fundstelle;Vermittlungsvorschlag;Ergebnis / Stand");
  assert.strictEqual(lines[2], "2;10.11.2026;Beta GmbH;Hauptstr. 1;10115;Berlin;Buchhalter;;E-Mail;StepStone;;Beworben");
  const quoted = lines.find(l => l.includes("Quote"));
  assert.ok(quoted.includes('"Firma ""Quote""; mit Semikolon"'));
  // Formeln werden entschärft
  assert.ok(quoted.includes(`"'=HYPERLINK(""x"")"`));
});

test("csvCell entschärft Formelzeichen und lässt Normales unverändert", () => {
  assert.strictEqual(csvCell("Acme"), "Acme");
  assert.strictEqual(csvCell(3), "3");
  assert.strictEqual(csvCell(null), "");
  assert.strictEqual(csvCell("+49 30 123"), "'+49 30 123");
  assert.strictEqual(csvCell("-1"), "'-1");
  assert.strictEqual(csvCell("@SUM(A1)"), "'@SUM(A1)");
  assert.strictEqual(csvCell("Zeile1\nZeile2"), '"Zeile1\nZeile2"');
});

test("PDF-HTML: helles Layout, Kopfzeile, maskierte Inhalte, keine Skripte", () => {
  const db = openDatabase({ memory: true });
  createApplication(db, {
    company: "<img src=x onerror=alert(1)>",
    role: "<script>alert(1)</script>",
    status: "Beworben",
    applied_at: "2026-11-03",
    employer_city: "Köln & Bonn",
  });
  updateSettings(db, { applicant_name: "Erika <b>Muster</b>", customer_number: "K-1", bg_number: "BG-2" });
  const html = renderProofHtml(buildProofReport(listApplications(db), NOVEMBER, getSettings(db)));
  assert.ok(html.includes("Nachweis über Eigenbemühungen"));
  assert.ok(html.includes("Erika &lt;b&gt;Muster&lt;/b&gt;"));
  assert.ok(html.includes("K-1") && html.includes("BG-2"));
  assert.ok(html.includes("01.11.2026 bis 30.11.2026"));
  assert.ok(html.includes("&lt;img src=x onerror=alert(1)&gt;"));
  assert.ok(html.includes("Köln &amp; Bonn"));
  assert.ok(!/<script/i.test(html), "kein Script-Tag");
  assert.ok(!html.includes("<img"), "kein ungefiltertes HTML");
  assert.ok(html.includes('http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;'), "CSP gesetzt");
  assert.ok(/size:A4 landscape/.test(html));
  assert.ok(/background:#fff/.test(html), "helles Drucklayout");
  for (const heading of ["Nr.", "Datum", "Arbeitgeber mit Anschrift", "Stelle", "Art der Bewerbung", "Ergebnis / Stand"]) {
    assert.ok(html.includes(`>${heading}</th>`), heading);
  }
});

test("PDF-HTML zeigt einen Hinweis bei leerem Zeitraum", () => {
  const html = renderProofHtml(buildProofReport([], NOVEMBER, null));
  assert.ok(html.includes("Keine Bewerbungen im gewählten Zeitraum."));
});

test("Einstellungen: Standard leer, speichern, leeren und validieren", () => {
  const db = openDatabase({ memory: true });
  assert.deepStrictEqual(getSettings(db), { applicant_name: null, customer_number: null, bg_number: null, monthly_goal: null });
  assert.deepStrictEqual(updateSettings(db, { applicant_name: "  Max  ", unknown: "x" }), { changes: 1 });
  assert.deepStrictEqual(getSettings(db), { applicant_name: "Max", customer_number: null, bg_number: null, monthly_goal: null });
  assert.deepStrictEqual(updateSettings(db, { applicant_name: "Max" }), { changes: 0 });
  updateSettings(db, { applicant_name: "" });
  assert.strictEqual(getSettings(db).applicant_name, null);
  assert.throws(() => updateSettings(db, { bg_number: 42 }), /Invalid value/);
  assert.throws(() => updateSettings(db, { bg_number: "x".repeat(201) }), /too long/);
});

test("Einstellungen werden gespeichert und überleben einen Neustart", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  updateSettings(db, { applicant_name: "Max", customer_number: "123", bg_number: "BG9" });
  const saved = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(saved.meta.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(saved.settings, { applicant_name: "Max", customer_number: "123", bg_number: "BG9", monthly_goal: null });
  const reopened = openDatabase({ path: file });
  assert.deepStrictEqual(getSettings(reopened), { applicant_name: "Max", customer_number: "123", bg_number: "BG9", monthly_goal: null });
});

test("Datei aus Schema 2 wird ohne Einstellungen auf das aktuelle Schema gehoben", t => {
  assert.ok(SCHEMA_VERSION >= 3);
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 2, nextApplicationId: 2, nextContactId: 1, nextActivityId: 1, nextTagId: 1 },
    applications: [{ id: 1, company: "Alt", status: "Beworben", applied_at: "2026-11-02", created_at: "2026-11-02T10:00:00.000Z" }],
    contacts: [], activities: [], tags: [], applicationTags: [],
  }));
  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery, null);
  assert.strictEqual(db.state.meta.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(getSettings(db), { applicant_name: null, customer_number: null, bg_number: null, monthly_goal: null });
  assert.strictEqual(buildProofReport(listApplications(db), NOVEMBER, getSettings(db)).rows.length, 1);
});
