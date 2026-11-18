"use strict";

// Verbindet Datenbank (Metadaten) und Dateiablage (src/documentStore.js) für
// Dokumente pro Bewerbung (Review Punkt 14). Wird vom Main-Prozess benutzt;
// der Renderer kennt nur Dokument-IDs, nie Pfade.

const path = require("node:path");
const {
  copyIntoStore,
  existingDocumentPath,
  removeDocumentFile,
  removeApplicationDir,
  inspectSourceFile,
} = require("./documentStore");
const { addDocument, getDocument, deleteDocument, deleteApplication } = require("./db");

// Kopiert die gewählten Dateien in die Ablage und legt je Datei einen
// Eintrag an. Fehler einzelner Dateien brechen die übrigen nicht ab.
function attachDocuments(db, root, { applicationId, kind } = {}, sourcePaths = []) {
  const added = [];
  const errors = [];
  for (const sourcePath of Array.isArray(sourcePaths) ? sourcePaths : []) {
    const name = typeof sourcePath === "string" ? path.basename(sourcePath) : String(sourcePath);
    let copied = null;
    try {
      const { originalName } = inspectSourceFile(sourcePath);
      const doc = addDocument(db, { applicationId, kind, originalName }, (id) => {
        copied = copyIntoStore(root, applicationId, id, sourcePath);
        return copied;
      });
      added.push(doc);
    } catch (err) {
      if (copied) {
        try { removeDocumentFile(root, applicationId, copied.storedName); } catch { /* ignore */ }
      }
      errors.push({ name, message: err && err.message ? err.message : String(err) });
    }
  }
  return { added, errors };
}

// Geprüfter Pfad der Datei eines Dokuments. Wirft mit verständlicher
// Meldung, wenn Eintrag oder Datei fehlen.
function documentFilePath(db, root, id) {
  const doc = getDocument(db, id);
  if (!doc) throw new Error("Dokument nicht gefunden");
  const full = existingDocumentPath(root, doc.application_id, doc.stored_name);
  if (!full) throw new Error(`Die Datei „${doc.original_name}“ fehlt im Dokumentordner.`);
  return full;
}

// Entfernt erst den Eintrag (gespeichert), dann die Datei. Kann die Datei
// nicht gelöscht werden, bleibt sie als Waise liegen; der Eintrag ist weg.
function removeDocument(db, root, id) {
  const doc = deleteDocument(db, id);
  if (!doc) return { changes: 0 };
  let fileRemoved = false;
  try {
    fileRemoved = removeDocumentFile(root, doc.application_id, doc.stored_name);
  } catch (err) {
    return { changes: 1, fileRemoved: false, fileError: err && err.message ? err.message : String(err) };
  }
  return { changes: 1, fileRemoved };
}

// Löscht die Bewerbung und danach ihren Dokumentordner.
function removeApplication(db, root, id) {
  const res = deleteApplication(db, id);
  if (!res.changes) return res;
  try {
    removeApplicationDir(root, id);
  } catch (err) {
    return { ...res, fileError: err && err.message ? err.message : String(err) };
  }
  return res;
}

// Ergänzt je Dokument, ob die Datei vorhanden ist (z. B. nach dem
// Wiederherstellen eines älteren Backups oder manuellem Löschen).
function withFileStatus(db, root, documents) {
  return (Array.isArray(documents) ? documents : []).map(view => {
    let missing = true;
    try {
      const doc = getDocument(db, view.id);
      missing = !doc || !existingDocumentPath(root, doc.application_id, doc.stored_name);
    } catch {
      missing = true;
    }
    return { ...view, missing };
  });
}

module.exports = {
  attachDocuments,
  documentFilePath,
  removeDocument,
  removeApplication,
  withFileStatus,
};
