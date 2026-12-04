"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { openDatabase, createApplication, listApplications, BACKUP_COUNT, DAILY_BACKUP_COUNT, WEEKLY_BACKUP_COUNT } = require("../src/db");

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "apptracker-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function companies(db) {
  return listApplications(db).map(row => row.company).sort();
}

function filesIn(dir) {
  return fs.readdirSync(dir).sort();
}

test("Speichern schreibt gültiges JSON und hinterlässt keine Temp-Dateien", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  createApplication(db, { company: "Acme" });
  createApplication(db, { company: "Beta" });

  const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.strictEqual(parsed.applications.length, 2);
  assert.ok(!filesIn(dir).some(name => name.includes(".tmp-")), "keine .tmp-Dateien");

  const reopened = openDatabase({ path: file });
  assert.strictEqual(reopened.recovery, null);
  assert.deepStrictEqual(companies(reopened), ["Acme", "Beta"]);
});

test("beschädigte Datei wird gesichert und nicht überschrieben", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const broken = '{"applications": [ {"id": 1, "company": "Acme"';
  fs.writeFileSync(file, broken, "utf8");

  const db = openDatabase({ path: file });
  assert.ok(db.recovery, "recovery-Info gesetzt");
  assert.ok(db.recovery.error);
  assert.ok(db.recovery.corruptCopyPath, "Sicherungskopie angelegt");
  assert.strictEqual(fs.readFileSync(db.recovery.corruptCopyPath, "utf8"), broken);
  assert.strictEqual(db.recovery.restoredFrom, null);
  assert.strictEqual(db.state.applications.length, 0);

  // Weiterarbeiten ist möglich, die Sicherung bleibt erhalten.
  createApplication(db, { company: "Neu" });
  assert.strictEqual(fs.readFileSync(db.recovery.corruptCopyPath, "utf8"), broken);
  // Der kaputte Stand darf nicht in die Backup-Rotation geraten.
  assert.ok(!fs.existsSync(`${file}.bak1`));
});

test("leere Datei gilt als beschädigt", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  fs.writeFileSync(file, "", "utf8");
  const db = openDatabase({ path: file });
  assert.ok(db.recovery);
  assert.ok(db.recovery.corruptCopyPath);
});

test("bei beschädigter Datei wird aus dem jüngsten gültigen Backup wiederhergestellt", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");

  // Sitzung 1: Daten anlegen.
  const s1 = openDatabase({ path: file });
  createApplication(s1, { company: "Acme" });
  // Sitzung 2: erster Schreibvorgang legt .bak1 mit dem Stand aus Sitzung 1 an.
  const s2 = openDatabase({ path: file });
  createApplication(s2, { company: "Beta" });
  assert.ok(fs.existsSync(`${file}.bak1`));

  fs.writeFileSync(file, "\u0000\u0000garbage", "utf8");
  const s3 = openDatabase({ path: file });
  assert.ok(s3.recovery);
  assert.strictEqual(s3.recovery.restoredFrom, `${file}.bak1`);
  assert.deepStrictEqual(companies(s3), ["Acme"]);
});

test("ungültige Backups werden übersprungen", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  fs.writeFileSync(file, "kaputt", "utf8");
  fs.writeFileSync(`${file}.bak1`, "auch kaputt", "utf8");
  fs.writeFileSync(
    `${file}.bak2`,
    JSON.stringify({ applications: [{ id: 7, company: "Gerettet", created_at: new Date().toISOString() }] }),
    "utf8"
  );
  const db = openDatabase({ path: file });
  assert.strictEqual(db.recovery.restoredFrom, `${file}.bak2`);
  assert.deepStrictEqual(companies(db), ["Gerettet"]);
  // ID-Sequenz läuft hinter vorhandenen Zeilen weiter.
  const created = createApplication(db, { company: "Neu" });
  assert.strictEqual(created.id, 8);
});

test("Backups rotieren einmal pro Sitzung und sind auf BACKUP_COUNT begrenzt", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");

  const sessions = BACKUP_COUNT + 3;
  for (let i = 1; i <= sessions; i++) {
    const db = openDatabase({ path: file });
    createApplication(db, { company: `Firma ${i}` });
    createApplication(db, { company: `Firma ${i}b` }); // zweiter Write: keine weitere Rotation
  }

  const backups = filesIn(dir).filter(name => /\.bak\d+$/.test(name));
  assert.strictEqual(backups.length, BACKUP_COUNT);
  assert.ok(!fs.existsSync(`${file}.bak${BACKUP_COUNT + 1}`));

  // .bak1 = Stand am Ende der vorletzten Sitzung.
  const bak1 = JSON.parse(fs.readFileSync(`${file}.bak1`, "utf8"));
  assert.strictEqual(bak1.applications.length, (sessions - 1) * 2);
  const bak2 = JSON.parse(fs.readFileSync(`${file}.bak2`, "utf8"));
  assert.strictEqual(bak2.applications.length, (sessions - 2) * 2);
});

test("readOnly-Datenbank verweigert das Speichern", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  db.readOnly = true;
  assert.throws(() => createApplication(db, { company: "Acme" }), /Speichern ist deaktiviert/);
  assert.ok(!fs.existsSync(file));
});

test("Fehlgeschlagenes Speichern nimmt jede Änderung zurück (alles oder nichts)", t => {
  const { updateApplication, deleteApplication, createContact, createCompany, updateSettings } = require("../src/db");
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  const app = createApplication(db, { company: "Acme" });
  const before = JSON.stringify(db.state);

  // Schreibziel unerreichbar machen, damit persist() wirft.
  const goodPath = db.path;
  db.path = path.join(dir, "gibt-es-nicht", "apptracker.json");
  const failing = [
    () => createApplication(db, { company: "Beta" }),
    () => updateApplication(db, app.id, { company: "Neu" }),
    () => deleteApplication(db, app.id),
    () => createContact(db, { applicationId: app.id, name: "Alex" }),
    () => createCompany(db, { name: "Gamma" }),
    () => updateSettings(db, { monthly_goal: 5 }),
  ];
  for (const run of failing) assert.throws(run);
  assert.strictEqual(JSON.stringify(db.state), before, "Speicherstand unverändert");

  // Nach dem Fehler funktioniert Speichern normal, ohne Dublette.
  db.path = goodPath;
  createApplication(db, { company: "Beta" });
  assert.deepStrictEqual(companies(db), ["Acme", "Beta"]);
  assert.deepStrictEqual(companies(openDatabase({ path: file })), ["Acme", "Beta"]);
});

test("zeitbasierte Backups: eines pro Tag, bei langer Laufzeit, begrenzt auf 7 Tage und 4 Wochen", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  let n = 0;
  // Eine einzige, wochenlang offene Sitzung: ein Schreibvorgang pro Tag.
  for (let day = 0; day < 40; day++) {
    db.now = () => new Date(2026, 0, 1 + day, 12, 0, 0);
    createApplication(db, { company: `Firma ${++n}` });
    createApplication(db, { company: `Firma ${++n}` }); // gleicher Tag: kein weiteres Backup
  }
  const daily = filesIn(dir).filter(x => x.includes(".daily-"));
  const weekly = filesIn(dir).filter(x => x.includes(".weekly-"));
  assert.strictEqual(daily.length, DAILY_BACKUP_COUNT);
  assert.strictEqual(weekly.length, WEEKLY_BACKUP_COUNT);
  // Das jüngste Tagesbackup ist vom 10. Februar (Tag 40) und enthält den Stand nach Tag 39.
  assert.deepStrictEqual(daily[daily.length - 1], "apptracker.json.daily-2026-02-09");
  const last = JSON.parse(fs.readFileSync(path.join(dir, "apptracker.json.daily-2026-02-09"), "utf8"));
  assert.strictEqual(last.applications.length, 2 * 39);
});

test("Wiederherstellung fällt auf zeitbasierte Backups zurück", t => {
  const dir = makeTempDir(t);
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  db.now = () => new Date(2026, 5, 1, 12);
  createApplication(db, { company: "Alt" });
  db.now = () => new Date(2026, 5, 2, 12);
  createApplication(db, { company: "Neu" });
  fs.writeFileSync(file, "{kaputt", "utf8");
  const db2 = openDatabase({ path: file });
  assert.ok(db2.recovery);
  assert.strictEqual(db2.recovery.restoredFrom, `${file}.daily-2026-06-02`);
  assert.deepStrictEqual(companies(db2), ["Alt"]);
});
