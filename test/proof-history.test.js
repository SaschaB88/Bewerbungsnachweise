"use strict";

// Nachweis-Historie (Review 2, F3)

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  openDatabase,
  createApplication,
  updateApplication,
  deleteApplication,
  listApplications,
  getApplicationFull,
  getApplicationDeleteImpact,
  recordProofSubmission,
  listProofSubmissions,
  SCHEMA_VERSION,
} = require("../src/db");
const { buildProofReport } = require("../src/proofExport");
const { proofMonthStatus, compareWithLastSubmission, normalizeSubmissionRow, proofBadgeText } = require("../src/proofHistory");
const { describeApplicationDeleteImpact } = require("../src/deleteImpact");

const NOVEMBER = { from: "2026-11-01", to: "2026-11-30" };

function seed(db) {
  const a = createApplication(db, { company: "Alpha", role: "Dev", status: "Beworben", applied_at: "2026-11-03" });
  const b = createApplication(db, { company: "Beta", role: "Ops", status: "Beworben", applied_at: "2026-11-20" });
  return { a, b };
}

function exportNovember(db, format = "pdf", now) {
  const report = buildProofReport(listApplications(db), NOVEMBER, null);
  return recordProofSubmission(db, { period: report.period, format, applications: report.applications, now });
}

test("Export wird mit Zeitraum, Format, Anzahl und IDs festgehalten", () => {
  const db = openDatabase({ memory: true });
  const { a, b } = seed(db);
  const summary = exportNovember(db, "csv");
  assert.strictEqual(summary.count, 2);
  assert.strictEqual(summary.format, "csv");
  const [row] = listProofSubmissions(db);
  assert.deepStrictEqual(row.application_ids.sort(), [a.id, b.id].sort());
  assert.strictEqual(row.period_from, "2026-11-01");
  assert.strictEqual(row.period_to, "2026-11-30");
  assert.strictEqual(row.entries.find(e => e.id === a.id).applied_at, "2026-11-03");
  assert.throws(() => recordProofSubmission(db, { period: NOVEMBER, format: "docx", applications: [] }), /Exportformat/);
});

test("Bewerbungen tragen das Kennzeichen der Nachweise, in denen sie stehen", () => {
  const db = openDatabase({ memory: true });
  const { a } = seed(db);
  const late = createApplication(db, { company: "Gamma", status: "Beworben", applied_at: "2026-11-25" });
  assert.deepStrictEqual(listApplications(db).map(x => x.proof_submissions.length), [0, 0, 0]);
  exportNovember(db);
  const byId = Object.fromEntries(listApplications(db).map(x => [x.id, x]));
  assert.strictEqual(byId[a.id].proof_submissions.length, 1);
  assert.strictEqual(byId[late.id].proof_submissions.length, 1);
  assert.strictEqual(getApplicationFull(db, a.id).application.proof_submissions[0].format_label, "PDF");
  assert.match(proofBadgeText(byId[a.id].proof_submissions), /^im Nachweis vom \d{2}\.\d{2}\.\d{4} enthalten$/);
  exportNovember(db, "csv");
  assert.strictEqual(listApplications(db).find(x => x.id === a.id).proof_submissions.length, 2);
});

test("Löschen: Hinweis auf eingereichte Bewerbung, Historie bleibt erhalten", () => {
  const db = openDatabase({ memory: true });
  const { a, b } = seed(db);
  assert.strictEqual(getApplicationDeleteImpact(db, a.id).proofs, 0);
  exportNovember(db);
  const impact = getApplicationDeleteImpact(db, a.id);
  assert.strictEqual(impact.proofs, 1);
  assert.match(describeApplicationDeleteImpact(impact), /bereits in einem erstellten Nachweis/);
  assert.match(describeApplicationDeleteImpact({ proofs: 2 }), /in 2 erstellten Nachweisen/);
  deleteApplication(db, a.id);
  const [row] = listProofSubmissions(db);
  assert.strictEqual(row.count, 2);
  assert.ok(row.application_ids.includes(a.id));
  assert.ok(row.application_ids.includes(b.id));
});

test("Dashboard-Hinweis: fehlender, veralteter und vollständiger Monat", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  const now = new Date(2026, 11, 8); // 8. Dezember 2026
  let status = proofMonthStatus(listApplications(db), listProofSubmissions(db), now);
  assert.strictEqual(status.length, 1);
  assert.strictEqual(status[0].state, "missing");
  assert.strictEqual(status[0].text, "Nachweis für November noch nicht erstellt");

  exportNovember(db);
  assert.deepStrictEqual(proofMonthStatus(listApplications(db), listProofSubmissions(db), now), []);

  createApplication(db, { company: "Spät", status: "Beworben", applied_at: "2026-11-28" });
  status = proofMonthStatus(listApplications(db), listProofSubmissions(db), now);
  assert.strictEqual(status[0].state, "outdated");
  assert.strictEqual(status[0].added, 1);
  assert.match(status[0].text, /nicht mehr aktuell: 1 Bewerbung seither hinzugekommen/);
});

test("Dashboard-Hinweis: laufender Monat, geplante und ältere Monate bleiben still", () => {
  const db = openDatabase({ memory: true });
  createApplication(db, { company: "Jetzt", status: "Beworben", applied_at: "2026-12-02" });
  createApplication(db, { company: "Plan", status: "Geplant" });
  createApplication(db, { company: "Alt", status: "Beworben", applied_at: "2026-06-10" });
  const now = new Date(2026, 11, 8);
  assert.deepStrictEqual(proofMonthStatus(listApplications(db), [], now), []);
});

test("Ein Nachweis über mehrere Monate deckt jeden enthaltenen Monat ab", () => {
  const db = openDatabase({ memory: true });
  seed(db);
  createApplication(db, { company: "Okt", status: "Beworben", applied_at: "2026-10-12" });
  const report = buildProofReport(listApplications(db), { from: "2026-10-01", to: "2026-11-30" }, null);
  recordProofSubmission(db, { period: report.period, format: "pdf", applications: report.applications });
  assert.deepStrictEqual(proofMonthStatus(listApplications(db), listProofSubmissions(db), new Date(2026, 11, 8)), []);
});

test("Vergleich mit dem letzten Nachweis desselben Zeitraums", () => {
  const db = openDatabase({ memory: true });
  const { a } = seed(db);
  assert.strictEqual(compareWithLastSubmission(listProofSubmissions(db), NOVEMBER, [a.id]), null);
  exportNovember(db);
  createApplication(db, { company: "Neu", status: "Beworben", applied_at: "2026-11-27" });
  deleteApplication(db, a.id);
  const ids = buildProofReport(listApplications(db), NOVEMBER, null).applications.map(x => x.id);
  const cmp = compareWithLastSubmission(listProofSubmissions(db), NOVEMBER, ids);
  assert.strictEqual(cmp.added, 1);
  assert.strictEqual(cmp.removed, 1);
  assert.strictEqual(cmp.count, 2);
});

test("Historie überlebt Neustart; Altdaten (Format 9) haben eine leere Historie", t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-proofhist-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  seed(db);
  exportNovember(db);
  const reopened = openDatabase({ path: file });
  assert.strictEqual(listProofSubmissions(reopened).length, 1);
  assert.strictEqual(reopened.state.meta.schemaVersion, SCHEMA_VERSION);
  assert.strictEqual(reopened.state.meta.nextProofSubmissionId, 2);

  const old = JSON.parse(fs.readFileSync(file, "utf8"));
  delete old.proofSubmissions;
  delete old.meta.nextProofSubmissionId;
  old.meta.schemaVersion = 9;
  fs.writeFileSync(file, JSON.stringify(old));
  const migrated = openDatabase({ path: file });
  assert.deepStrictEqual(listProofSubmissions(migrated), []);
  assert.strictEqual(exportNovember(migrated).id, 1);
});

test("Unbrauchbare Zeilen werden beim Laden verworfen", () => {
  assert.strictEqual(normalizeSubmissionRow(null), null);
  assert.strictEqual(normalizeSubmissionRow({ id: 1, period_from: "x", period_to: "2026-01-01", exported_at: "2026-01-02T00:00:00Z" }), null);
  const ok = normalizeSubmissionRow({
    id: 3, period_from: "2026-11-01", period_to: "2026-11-30", exported_at: "2026-12-01T10:00:00.000Z",
    format: "zip", entries: [{ id: 5, applied_at: "2026-11-02", company: "X" }, { id: -1 }],
  });
  assert.strictEqual(ok.format, "pdf");
  assert.deepStrictEqual(ok.application_ids, [5]);
});
