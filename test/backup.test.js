"use strict";

// Datensicherung: Export als JSON inkl. Dokumente und Wiederherstellen.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  openDatabase,
  createApplication,
  createContact,
  createActivity,
  listApplications,
  getSettings,
  updateSettings,
  runInTransaction,
  SCHEMA_VERSION,
} = require("../src/db");
const { documentsRoot } = require("../src/documentStore");
const { attachDocuments, documentFilePath } = require("../src/documentService");
const {
  BACKUP_FORMAT,
  createBackup,
  serializeBackup,
  backupFileName,
  writeBackupFile,
  parseBackup,
  readBackupFile,
  restoreBackup,
} = require("../src/backup");

function setup(t, name = "userData") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-backup-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const userData = path.join(dir, name);
  fs.mkdirSync(userData, { recursive: true });
  const dbPath = path.join(userData, "apptracker.json");
  const db = openDatabase({ path: dbPath });
  const root = documentsRoot(userData);
  const source = (file, content) => {
    const full = path.join(dir, file);
    fs.writeFileSync(full, content);
    return full;
  };
  return { dir, userData, dbPath, db, root, source };
}

function fillSample(env) {
  const { db, root, source } = env;
  const app = createApplication(db, { company: "Acme GmbH", role: "Entwickler", status: "applied", applied_at: "2026-10-01" });
  createContact(db, { name: "Frau Muster", application_ids: [app.id] });
  createActivity(db, { application_id: app.id, type: "interview", date: "2026-10-10" });
  updateSettings(db, { applicant_name: "Max Mustermann", monthly_goal: 8 });
  const res = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("Lebenslauf.pdf", "PDF-INHALT")]);
  assert.strictEqual(res.errors.length, 0);
  return { app, doc: res.added[0] };
}

test("createBackup enthält alle Daten und die Dokumente mit Prüfsumme", t => {
  const env = setup(t);
  fillSample(env);
  const backup = createBackup(env.db, env.root, new Date("2026-11-18T10:00:00Z"));
  assert.strictEqual(backup.format, BACKUP_FORMAT);
  assert.strictEqual(backup.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(backup.counts, { applications: 1, companies: 1, contacts: 1, activities: 1, documents: 1 });
  assert.strictEqual(backup.files.length, 1);
  assert.strictEqual(Buffer.from(backup.files[0].content, "base64").toString(), "PDF-INHALT");
  assert.match(backup.files[0].sha256, /^[0-9a-f]{64}$/);
  assert.deepStrictEqual(backup.missingDocuments, []);
  assert.strictEqual(backup.data.settings.applicant_name, "Max Mustermann");
});

test("createBackup meldet fehlende Dokumentdateien, statt abzubrechen", t => {
  const env = setup(t);
  const { doc } = fillSample(env);
  fs.rmSync(documentFilePath(env.db, env.root, doc.id));
  const backup = createBackup(env.db, env.root);
  assert.strictEqual(backup.files.length, 0);
  assert.deepStrictEqual(backup.missingDocuments, ["Lebenslauf.pdf"]);
});

test("backupFileName nutzt das lokale Datum", () => {
  assert.strictEqual(backupFileName(new Date(2026, 10, 18, 23, 30)), "Bewerbungs-Cockpit-Sicherung_2026-11-18.json");
});

test("Sicherung und Wiederherstellung ergeben denselben Stand mit Dokumenten", t => {
  const source = setup(t, "quelle");
  fillSample(source);
  const file = path.join(source.dir, "sicherung.json");
  const written = writeBackupFile(file, createBackup(source.db, source.root));
  assert.strictEqual(written.files, 1);

  const target = setup(t, "ziel");
  createApplication(target.db, { company: "Alt AG" });
  fs.mkdirSync(path.join(target.root, "99"), { recursive: true });
  fs.writeFileSync(path.join(target.root, "99", "1-alt.pdf"), "ALT");

  const parsed = readBackupFile(file);
  assert.strictEqual(parsed.summary.kind, "backup");
  assert.strictEqual(parsed.summary.counts.applications, 1);
  const res = restoreBackup(target.db, target.root, parsed);
  assert.strictEqual(res.files, 1);

  const apps = listApplications(target.db);
  assert.deepStrictEqual(apps.map(a => a.company), ["Acme GmbH"]);
  assert.strictEqual(getSettings(target.db).monthly_goal, 8);
  const docPath = documentFilePath(target.db, target.root, target.db.state.documents[0].id);
  assert.strictEqual(fs.readFileSync(docPath, "utf8"), "PDF-INHALT");

  // Vorheriger Stand ist aufgehoben.
  assert.ok(res.previousDatabase && fs.existsSync(res.previousDatabase));
  assert.match(fs.readFileSync(res.previousDatabase, "utf8"), /Alt AG/);
  assert.strictEqual(fs.readFileSync(path.join(res.previousDocuments, "99", "1-alt.pdf"), "utf8"), "ALT");
  assert.ok(!fs.existsSync(path.join(target.root, "99")));

  // Gespeichert: Neu geöffnet ist der wiederhergestellte Stand da.
  const reopened = openDatabase({ path: target.dbPath });
  assert.deepStrictEqual(listApplications(reopened).map(a => a.company), ["Acme GmbH"]);
});

test("parseBackup liest auch eine einfache apptracker.json (z. B. .bak)", t => {
  const env = setup(t);
  createApplication(env.db, { company: "Bak GmbH" });
  const parsed = parseBackup(fs.readFileSync(env.dbPath, "utf8"));
  assert.strictEqual(parsed.summary.kind, "database");
  assert.strictEqual(parsed.files.length, 0);
  assert.strictEqual(parsed.state.applications[0].company, "Bak GmbH");
});

test("parseBackup weist ungültige und manipulierte Dateien ab", t => {
  const env = setup(t);
  fillSample(env);
  const good = createBackup(env.db, env.root);
  const variant = (fn) => {
    const copy = JSON.parse(serializeBackup(good));
    fn(copy);
    return JSON.stringify(copy);
  };
  assert.throws(() => parseBackup(""), /leer/);
  assert.throws(() => parseBackup("kein json"), /keine gültige JSON/);
  assert.throws(() => parseBackup("[]"), /keine Sicherung/);
  assert.throws(() => parseBackup(JSON.stringify({ foo: 1 })), /keine Sicherung/);
  assert.throws(() => parseBackup(variant(b => { b.formatVersion = 99; })), /neueren Version/);
  assert.throws(() => parseBackup(variant(b => { b.data.meta.schemaVersion = SCHEMA_VERSION + 1; })), /neueren Version/);
  assert.throws(() => parseBackup(variant(b => { b.files[0].sha256 = "0".repeat(64); })), /Prüfsumme/);
  assert.throws(() => parseBackup(variant(b => { b.files[0].stored_name = "../../evil.exe"; })), /ohne passenden Eintrag/);
  assert.throws(
    () => parseBackup(variant(b => {
      b.data.documents[0].stored_name = "1-evil.exe";
      b.files[0].stored_name = "1-evil.exe";
    })),
    /Dateityp nicht erlaubt/
  );
  assert.throws(() => parseBackup(variant(b => { b.files.push(b.files[0]); })), /doppelt/);
});

test("restoreBackup lässt bei einem Speicherfehler alles beim Alten", t => {
  const source = setup(t, "quelle");
  fillSample(source);
  const parsed = parseBackup(serializeBackup(createBackup(source.db, source.root)));

  const target = setup(t, "ziel");
  createApplication(target.db, { company: "Bleibt AG" });
  fs.mkdirSync(path.join(target.root, "5"), { recursive: true });
  fs.writeFileSync(path.join(target.root, "5", "1-bleibt.pdf"), "BLEIBT");
  target.db.readOnly = true;
  assert.throws(() => restoreBackup(target.db, target.root, parsed), /Speichern ist deaktiviert/);
  assert.deepStrictEqual(listApplications(target.db).map(a => a.company), ["Bleibt AG"]);
  assert.strictEqual(fs.readFileSync(path.join(target.root, "5", "1-bleibt.pdf"), "utf8"), "BLEIBT");
  const leftovers = fs.readdirSync(target.userData).filter(n => n.startsWith("documents."));
  assert.deepStrictEqual(leftovers, []);
});

test("runInTransaction speichert einmal und rollt bei Fehlern zurück", t => {
  const env = setup(t);
  runInTransaction(env.db, db => {
    createApplication(db, { company: "Eins" });
    createApplication(db, { company: "Zwei" });
  });
  assert.strictEqual(openDatabase({ path: env.dbPath }).state.applications.length, 2);
  assert.throws(() => runInTransaction(env.db, db => {
    createApplication(db, { company: "Drei" });
    throw new Error("Abbruch");
  }), /Abbruch/);
  assert.strictEqual(env.db.state.applications.length, 2);
  assert.strictEqual(openDatabase({ path: env.dbPath }).state.applications.length, 2);
  // Nach dem Abbruch speichert die Datenbank wieder normal.
  createApplication(env.db, { company: "Vier" });
  assert.strictEqual(openDatabase({ path: env.dbPath }).state.applications.length, 3);
});
