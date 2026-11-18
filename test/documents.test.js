"use strict";

// Dokumente pro Bewerbung (Review Punkt 14): Dateiablage, Pfadprüfung,
// Metadaten und Löschen.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  openDatabase,
  createApplication,
  updateApplication,
  getApplicationFull,
  getApplicationDeleteImpact,
  listDocuments,
  getDocument,
  addDocument,
  updateDocument,
  SCHEMA_VERSION,
} = require("../src/db");
const {
  documentsRoot,
  sanitizeFileName,
  storedNameFor,
  resolveDocumentPath,
  isAllowedExtension,
  inspectSourceFile,
  MAX_DOCUMENT_BYTES,
} = require("../src/documentStore");
const { attachDocuments, documentFilePath, removeDocument, removeApplication, withFileStatus } = require("../src/documentService");
const { describeApplicationDeleteImpact } = require("../src/deleteImpact");

function setup(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "bc-docs-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const userData = path.join(dir, "userData");
  const sources = path.join(dir, "sources");
  fs.mkdirSync(userData, { recursive: true });
  fs.mkdirSync(sources, { recursive: true });
  const db = openDatabase({ path: path.join(userData, "apptracker.json") });
  const root = documentsRoot(userData);
  const source = (name, content = "inhalt") => {
    const file = path.join(sources, name);
    fs.writeFileSync(file, content);
    return file;
  };
  return { dir, userData, sources, db, root, source };
}

test("sanitizeFileName entfernt Pfade, Sonderzeichen und reservierte Namen", () => {
  assert.strictEqual(sanitizeFileName("Anschreiben Firma.PDF"), "Anschreiben Firma.pdf");
  assert.strictEqual(sanitizeFileName("..\\..\\Windows\\evil.pdf"), "evil.pdf");
  assert.strictEqual(sanitizeFileName("../../etc/passwd.txt"), "passwd.txt");
  assert.strictEqual(sanitizeFileName('a<b>c:d"e|f?g*h.pdf'), "a_b_c_d_e_f_g_h.pdf");
  assert.strictEqual(sanitizeFileName("CON.txt"), "_CON.txt");
  assert.strictEqual(sanitizeFileName("  ...  .pdf"), "dokument.pdf");
  assert.strictEqual(sanitizeFileName("name. .pdf"), "name.pdf");
  assert.strictEqual(sanitizeFileName("x\u0000y\u001f.pdf"), "x_y_.pdf");
  const long = sanitizeFileName(`${"a".repeat(300)}.pdf`);
  assert.ok(long.length <= 120);
  assert.ok(long.endsWith(".pdf"));
});

test("nur Betrachter-Dateitypen sind erlaubt", () => {
  for (const ok of ["a.pdf", "b.DOCX", "c.odt", "d.txt", "e.png", "f.jpeg", "g.html", "h.mhtml"]) {
    assert.ok(isAllowedExtension(ok), ok);
  }
  for (const bad of ["a.exe", "b.bat", "c.cmd", "d.lnk", "e.js", "f.ps1", "g.docm", "h.xlsm", "i.url", "j", "k.pdf.exe", "l.hta", "m.svg"]) {
    assert.ok(!isAllowedExtension(bad), bad);
  }
});

test("resolveDocumentPath lässt nur Dateien im Ordner der Bewerbung zu", () => {
  const root = path.resolve(os.tmpdir(), "bc-root", "documents");
  const ok = resolveDocumentPath(root, 3, storedNameFor(7, "CV.pdf"));
  assert.strictEqual(ok, path.join(root, "3", "7-CV.pdf"));
  const bad = [
    [3, "../7-CV.pdf"],
    [3, "..\\7-CV.pdf"],
    [3, "7-../../x.pdf"],
    [3, "7-a/b.pdf"],
    [3, "CV.pdf"],
    [3, "7-CV.exe"],
    [3, "7-CV.pdf."],
    [3, path.join(root, "3", "7-CV.pdf")],
    [3, ""],
    [3, null],
    ["../3", "7-CV.pdf"],
    [0, "7-CV.pdf"],
    [-1, "7-CV.pdf"],
    [1.5, "7-CV.pdf"],
  ];
  for (const [appId, name] of bad) {
    assert.throws(() => resolveDocumentPath(root, appId, name), undefined, `${appId} / ${name}`);
  }
});

test("inspectSourceFile prüft Typ, Art und Größe der Quelldatei", t => {
  const { sources, source } = setup(t);
  assert.deepStrictEqual(inspectSourceFile(source("CV.pdf", "12345")), { originalName: "CV.pdf", size: 5 });
  assert.throws(() => inspectSourceFile(source("tool.exe")), /Dateityp nicht erlaubt/);
  assert.throws(() => inspectSourceFile("relativ/CV.pdf"), /Ungültiger Quellpfad/);
  fs.mkdirSync(path.join(sources, "ordner.pdf"));
  assert.throws(() => inspectSourceFile(path.join(sources, "ordner.pdf")), /Keine Datei/);
  const big = path.join(sources, "gross.pdf");
  fs.writeFileSync(big, "");
  fs.truncateSync(big, MAX_DOCUMENT_BYTES + 1);
  assert.throws(() => inspectSourceFile(big), /zu groß/);
});

test("attachDocuments kopiert Dateien in documents/<id>/ und speichert Metadaten", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme", role: "Dev" });
  const cv = source("Lebenslauf 2026.pdf", "CV-Inhalt");
  const res = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [cv]);
  assert.deepStrictEqual(res.errors, []);
  assert.strictEqual(res.added.length, 1);
  const doc = res.added[0];
  assert.strictEqual(doc.kind, "cv");
  assert.strictEqual(doc.original_name, "Lebenslauf 2026.pdf");
  assert.strictEqual(doc.size, 9);
  assert.strictEqual(doc.stored_name, undefined, "Renderer bekommt keinen Dateinamen der Ablage");

  const stored = path.join(root, String(app.id), `${doc.id}-Lebenslauf 2026.pdf`);
  assert.strictEqual(fs.readFileSync(stored, "utf8"), "CV-Inhalt");
  assert.strictEqual(documentFilePath(db, root, doc.id), fs.realpathSync(stored));
  // Original bleibt unberührt.
  assert.strictEqual(fs.readFileSync(cv, "utf8"), "CV-Inhalt");

  // Gespeichert und nach dem Neuladen vorhanden.
  const reopened = openDatabase({ path: db.path });
  assert.strictEqual(reopened.state.meta.schemaVersion, SCHEMA_VERSION);
  assert.deepStrictEqual(listDocuments(reopened, app.id), [doc]);
  const full = getApplicationFull(reopened, app.id);
  assert.deepStrictEqual(full.documents, [doc]);
});

test("gleicher Dateiname zweimal ergibt zwei Dokumente ohne Überschreiben", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const first = attachDocuments(db, root, { applicationId: app.id, kind: "cover_letter" }, [source("Anschreiben.pdf", "v1")]).added[0];
  const second = attachDocuments(db, root, { applicationId: app.id, kind: "cover_letter" }, [source("Anschreiben.pdf", "v2")]).added[0];
  assert.notStrictEqual(first.id, second.id);
  assert.strictEqual(fs.readFileSync(documentFilePath(db, root, first.id), "utf8"), "v1");
  assert.strictEqual(fs.readFileSync(documentFilePath(db, root, second.id), "utf8"), "v2");
});

test("attachDocuments meldet unzulässige Dateien einzeln und hängt den Rest an", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const res = attachDocuments(db, root, { applicationId: app.id, kind: "job_ad" }, [
    source("anzeige.html", "<p>Anzeige</p>"),
    source("setup.exe", "MZ"),
  ]);
  assert.strictEqual(res.added.length, 1);
  assert.strictEqual(res.errors.length, 1);
  assert.strictEqual(res.errors[0].name, "setup.exe");
  assert.match(res.errors[0].message, /Dateityp nicht erlaubt/);
  assert.deepStrictEqual(fs.readdirSync(path.join(root, String(app.id))), [`${res.added[0].id}-anzeige.html`]);
});

test("unbekannte Bewerbung oder Art legt weder Eintrag noch Datei an", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const file = source("CV.pdf");
  assert.match(attachDocuments(db, root, { applicationId: 999, kind: "cv" }, [file]).errors[0].message, /Application not found/);
  assert.match(attachDocuments(db, root, { applicationId: app.id, kind: "virus" }, [file]).errors[0].message, /Invalid document kind/);
  assert.strictEqual(db.state.documents.length, 0);
  assert.ok(!fs.existsSync(root));
});

test("scheitert das Speichern der Datenbank, wird die kopierte Datei entfernt", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  // Ziel der Datenbankdatei durch einen Ordner blockieren, damit persist() scheitert.
  const realPath = db.path;
  db.path = path.join(path.dirname(realPath), "blockiert");
  fs.mkdirSync(db.path);
  db.backupRotated = true;
  const res = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("CV.pdf")]);
  assert.strictEqual(res.added.length, 0);
  assert.strictEqual(res.errors.length, 1);
  assert.strictEqual(db.state.documents.length, 0);
  assert.deepStrictEqual(fs.existsSync(path.join(root, String(app.id))) ? fs.readdirSync(path.join(root, String(app.id))) : [], []);
});

test("nur lesbare Datenbank kopiert keine Dateien", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  db.readOnly = true;
  const res = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("CV.pdf")]);
  assert.strictEqual(res.added.length, 0);
  assert.match(res.errors[0].message, /Speichern ist deaktiviert/);
  assert.ok(!fs.existsSync(root));
});

test("manipulierte Metadaten führen nie aus dem Dokumentordner heraus", t => {
  const { db, root, source, dir } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const doc = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("CV.pdf")]).added[0];
  const outside = path.join(dir, "geheim.pdf");
  fs.writeFileSync(outside, "geheim");
  const row = db.state.documents.find(d => d.id === doc.id);
  for (const bad of ["../../geheim.pdf", "..\\..\\geheim.pdf", outside, `${doc.id}-CV.exe`]) {
    row.stored_name = bad;
    assert.throws(() => documentFilePath(db, root, doc.id), undefined, bad);
  }
  row.application_id = 0;
  assert.throws(() => documentFilePath(db, root, doc.id));
});

test("Verknüpfung im Dokumentordner, die nach außen zeigt, wird abgelehnt", t => {
  const { db, root, source, dir } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const doc = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("CV.pdf")]).added[0];
  const stored = path.join(root, String(app.id), `${doc.id}-CV.pdf`);
  const outside = path.join(dir, "fremd.pdf");
  fs.writeFileSync(outside, "fremd");
  fs.rmSync(stored);
  try {
    fs.symlinkSync(outside, stored, "file");
  } catch (err) {
    t.skip(`Symlinks nicht verfügbar (${err.code})`);
    return;
  }
  assert.throws(() => documentFilePath(db, root, doc.id), /außerhalb/);
});

test("fehlende Datei wird erkannt und gemeldet", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const doc = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("CV.pdf")]).added[0];
  assert.deepStrictEqual(withFileStatus(db, root, [doc]).map(d => d.missing), [false]);
  fs.rmSync(documentFilePath(db, root, doc.id));
  assert.deepStrictEqual(withFileStatus(db, root, [doc]).map(d => d.missing), [true]);
  assert.throws(() => documentFilePath(db, root, doc.id), /fehlt im Dokumentordner/);
});

test("updateDocument ändert nur die Art", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const doc = attachDocuments(db, root, { applicationId: app.id }, [source("x.pdf")]).added[0];
  assert.strictEqual(doc.kind, "other");
  assert.deepStrictEqual(updateDocument(db, doc.id, { kind: "job_ad" }), { changes: 1 });
  assert.deepStrictEqual(updateDocument(db, doc.id, { kind: "job_ad" }), { changes: 0 });
  assert.throws(() => updateDocument(db, doc.id, { kind: "exe" }), /Invalid document kind/);
  assert.strictEqual(getDocument(db, doc.id).kind, "job_ad");
});

test("removeDocument löscht Eintrag und Datei, leerer Ordner verschwindet", t => {
  const { db, root, source } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  const doc = attachDocuments(db, root, { applicationId: app.id, kind: "cv" }, [source("CV.pdf")]).added[0];
  assert.deepStrictEqual(removeDocument(db, root, doc.id), { changes: 1, fileRemoved: true });
  assert.strictEqual(getDocument(db, doc.id), null);
  assert.ok(!fs.existsSync(path.join(root, String(app.id))));
  assert.deepStrictEqual(removeDocument(db, root, doc.id), { changes: 0 });
});

test("Löschen einer Bewerbung entfernt ihre Dokumente samt Ordner, andere bleiben", t => {
  const { db, root, source } = setup(t);
  const a = createApplication(db, { company: "Acme" });
  const b = createApplication(db, { company: "Beta" });
  attachDocuments(db, root, { applicationId: a.id, kind: "cv" }, [source("CV.pdf"), source("Anschreiben.docx")]);
  const keep = attachDocuments(db, root, { applicationId: b.id, kind: "cv" }, [source("CV-b.pdf")]).added[0];
  const impact = getApplicationDeleteImpact(db, a.id);
  assert.strictEqual(impact.documents, 2);
  assert.match(describeApplicationDeleteImpact(impact), /2 Dokumente samt Dateien/);
  const res = removeApplication(db, root, a.id);
  assert.strictEqual(res.changes, 1);
  assert.strictEqual(res.documents, 2);
  assert.ok(!fs.existsSync(path.join(root, String(a.id))));
  assert.deepStrictEqual(db.state.documents.map(d => d.id), [keep.id]);
  assert.ok(fs.existsSync(documentFilePath(db, root, keep.id)));
});

test("Anzeigentext wird gespeichert, geleert und ist länger als normale Textfelder", t => {
  const { db } = setup(t);
  const app = createApplication(db, { company: "Acme" });
  assert.strictEqual(getApplicationFull(db, app.id).application.job_ad_text, null);
  const text = "Wir suchen …\n".repeat(400);
  updateApplication(db, app.id, { job_ad_text: text });
  assert.strictEqual(getApplicationFull(db, app.id).application.job_ad_text, text.trim());
  assert.throws(() => updateApplication(db, app.id, { job_ad_text: "x".repeat(50001) }), /too long/);
  // Andere Änderungen lassen den Text unberührt.
  updateApplication(db, app.id, { role: "Dev" });
  assert.strictEqual(getApplicationFull(db, app.id).application.job_ad_text, text.trim());
  updateApplication(db, app.id, { job_ad_text: "" });
  assert.strictEqual(getApplicationFull(db, app.id).application.job_ad_text, null);
});

test("Schema 7 wird ohne Dokumente auf 8 gehoben, IDs laufen hinter vorhandenen weiter", t => {
  const { userData } = setup(t);
  const file = path.join(userData, "alt.json");
  fs.writeFileSync(file, JSON.stringify({
    meta: { schemaVersion: 7, nextApplicationId: 2, nextContactId: 1, nextActivityId: 1, nextTagId: 1, nextCompanyId: 2 },
    companies: [{ id: 1, name: "Acme" }],
    applications: [{ id: 1, company: "Acme", company_id: 1, status: "applied", created_at: "2026-01-01T00:00:00.000Z" }],
  }));
  const db = openDatabase({ path: file });
  assert.deepStrictEqual(db.state.documents, []);
  assert.strictEqual(db.state.meta.nextDocumentId, 1);
  assert.strictEqual(db.state.applications[0].job_ad_text, null);

  const withDocs = path.join(userData, "neu.json");
  fs.writeFileSync(withDocs, JSON.stringify({
    meta: { schemaVersion: 8, nextApplicationId: 2, nextDocumentId: 1 },
    applications: [{ id: 1, company: "Acme", status: "applied" }],
    documents: [
      { id: 5, application_id: 1, kind: "cv", original_name: "CV.pdf", stored_name: "5-CV.pdf", size: 3 },
      { id: 6, application_id: 1, kind: "unbekannt", stored_name: "6-x.pdf" },
      { id: 0, application_id: 1, stored_name: "0-x.pdf" },
      { id: 7, application_id: 1 },
    ],
  }));
  const db2 = openDatabase({ path: withDocs });
  assert.deepStrictEqual(db2.state.documents.map(d => [d.id, d.kind]), [[5, "cv"], [6, "other"]]);
  assert.strictEqual(db2.state.meta.nextDocumentId, 7);
  const added = addDocument(db2, { applicationId: 1, kind: "cv", originalName: "neu.pdf" }, id => ({ storedName: `${id}-neu.pdf`, size: 1 }));
  assert.strictEqual(added.id, 7);
});
