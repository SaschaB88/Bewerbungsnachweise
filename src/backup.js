"use strict";

// Datensicherung (Review: Backup, Import und Export).
//
// Eine Sicherung ist eine einzige JSON-Datei mit dem kompletten Datenbestand
// und allen Dokumenten (Base64, mit SHA-256-Prüfsumme). Die automatischen
// .bak-Kopien neben apptracker.json enthalten nur die Daten, nicht die
// Dokumente; diese Datei ist die vollständige Sicherung zum Mitnehmen.
//
// Wiederherstellen ersetzt alles: Daten und Dokumentordner. Vorher werden
// der aktuelle Stand (apptracker.json.before-restore) und der bisherige
// Dokumentordner (documents.before-restore) aufgehoben.
//
// Eingelesen werden auch einfache apptracker.json-Dateien (z. B. eine
// .bak-Kopie), dann ohne Dokumente.

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { exportState, stateFromObject, replaceState, SCHEMA_VERSION } = require("./db");
const { resolveDocumentPath, existingDocumentPath, MAX_DOCUMENT_BYTES } = require("./documentStore");
const { localDayString } = require("./applicationFields");

const BACKUP_FORMAT = "bewerbungs-cockpit-backup";
const BACKUP_FORMAT_VERSION = 1;
// Schutz vor versehentlich gewählten Riesendateien beim Einlesen.
const MAX_BACKUP_BYTES = 1024 * 1024 * 1024;
const BEFORE_RESTORE_SUFFIX = ".before-restore";

function sha256(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function countsOf(state) {
  return {
    applications: state.applications.length,
    companies: state.companies.length,
    contacts: state.contacts.length,
    activities: state.activities.length,
    documents: state.documents.length,
  };
}

// Erstellt die Sicherung als Objekt. Fehlende oder unlesbare Dokumentdateien
// brechen nicht ab, sie stehen in missingDocuments.
function createBackup(db, documentsDir, now = new Date()) {
  const data = exportState(db);
  const files = [];
  const missingDocuments = [];
  for (const doc of data.documents) {
    try {
      const full = existingDocumentPath(documentsDir, doc.application_id, doc.stored_name);
      if (!full) {
        missingDocuments.push(doc.original_name);
        continue;
      }
      const buffer = fs.readFileSync(full);
      files.push({
        document_id: doc.id,
        application_id: doc.application_id,
        stored_name: doc.stored_name,
        size: buffer.length,
        sha256: sha256(buffer),
        content: buffer.toString("base64"),
      });
    } catch {
      missingDocuments.push(doc.original_name);
    }
  }
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: now.toISOString(),
    schemaVersion: data.meta.schemaVersion,
    counts: countsOf(data),
    data,
    files,
    missingDocuments,
  };
}

function serializeBackup(backup) {
  return JSON.stringify(backup);
}

function backupFileName(now = new Date()) {
  return `Bewerbungs-Cockpit-Sicherung_${localDayString(now)}.json`;
}

// Schreibt die Sicherung atomar (temporäre Datei, dann umbenennen).
function writeBackupFile(filePath, backup) {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  try {
    fs.writeFileSync(tmp, serializeBackup(backup), "utf8");
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
    throw err;
  }
  return { path: filePath, counts: backup.counts, files: backup.files.length, missingDocuments: backup.missingDocuments };
}

// Liest eine Sicherung (oder eine einfache apptracker.json) und prüft alles,
// bevor etwas verändert wird. Liefert { state, files, summary }.
function parseBackup(text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("Die Datei ist leer.");
  let parsed;
  try {
    parsed = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new Error("Die Datei ist keine gültige JSON-Datei.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("Die Datei ist keine Sicherung des Bewerbungs-Cockpits.");
  }

  let rawData;
  let rawFiles = [];
  let createdAt = null;
  let kind;
  if (parsed.format === BACKUP_FORMAT) {
    const version = Number(parsed.formatVersion);
    if (!Number.isInteger(version) || version < 1) throw new Error("Unbekannte Version der Sicherungsdatei.");
    if (version > BACKUP_FORMAT_VERSION) {
      throw new Error("Die Sicherung stammt aus einer neueren Version der App. Bitte die App aktualisieren.");
    }
    rawData = parsed.data;
    rawFiles = Array.isArray(parsed.files) ? parsed.files : [];
    createdAt = typeof parsed.createdAt === "string" ? parsed.createdAt : null;
    kind = "backup";
  } else if (parsed.meta && typeof parsed.meta === "object" && Array.isArray(parsed.applications)) {
    rawData = parsed;
    kind = "database";
  } else {
    throw new Error("Die Datei ist keine Sicherung des Bewerbungs-Cockpits.");
  }

  const state = stateFromObject(rawData);
  const docsById = new Map(state.documents.map(doc => [doc.id, doc]));
  const files = [];
  const seen = new Set();
  for (const entry of rawFiles) {
    if (!entry || typeof entry !== "object") throw new Error("Die Sicherung enthält ungültige Dokumentdaten.");
    const doc = docsById.get(Number(entry.document_id));
    if (!doc || doc.application_id !== Number(entry.application_id) || doc.stored_name !== entry.stored_name) {
      throw new Error("Die Sicherung enthält ein Dokument ohne passenden Eintrag.");
    }
    if (seen.has(doc.id)) throw new Error("Die Sicherung enthält ein Dokument doppelt.");
    seen.add(doc.id);
    // Wirft bei manipulierten Namen wie "../../x.exe" oder verbotenen Endungen.
    resolveDocumentPath(path.resolve("/"), doc.application_id, doc.stored_name);
    if (typeof entry.content !== "string") throw new Error(`Dokument „${doc.original_name}“: Inhalt fehlt.`);
    const buffer = Buffer.from(entry.content, "base64");
    if (buffer.length > MAX_DOCUMENT_BYTES) throw new Error(`Dokument „${doc.original_name}“ ist zu groß.`);
    if (typeof entry.sha256 !== "string" || sha256(buffer) !== entry.sha256.toLowerCase()) {
      throw new Error(`Dokument „${doc.original_name}“ ist beschädigt (Prüfsumme stimmt nicht).`);
    }
    files.push({ application_id: doc.application_id, stored_name: doc.stored_name, buffer });
  }

  return {
    state,
    files,
    summary: {
      kind,
      createdAt,
      schemaVersion: SCHEMA_VERSION,
      counts: countsOf(state),
      files: files.length,
      documentsWithoutFile: state.documents.length - files.length,
    },
  };
}

function readBackupFile(filePath) {
  const stat = fs.statSync(filePath);
  if (!stat.isFile()) throw new Error("Keine Datei ausgewählt.");
  if (stat.size > MAX_BACKUP_BYTES) throw new Error("Die Datei ist zu groß für eine Sicherung.");
  return parseBackup(fs.readFileSync(filePath, "utf8"));
}

function uniqueSibling(base) {
  let candidate = base;
  let n = 1;
  while (fs.existsSync(candidate)) candidate = `${base}-${n++}`;
  return candidate;
}

// Spielt eine mit parseBackup geprüfte Sicherung ein.
// Reihenfolge, damit bei einem Fehler nichts halb ersetzt ist:
//  1. Dokumente in einen neuen Ordner neben dem Dokumentordner schreiben
//  2. aktuelle Datenbankdatei als *.before-restore kopieren
//  3. bisherigen Dokumentordner zu documents.before-restore umbenennen,
//     neuen Ordner an seine Stelle
//  4. Daten ersetzen und speichern; schlägt das fehl, Ordner zurücktauschen
function restoreBackup(db, documentsDir, parsedBackup) {
  if (!parsedBackup || !parsedBackup.state) throw new Error("Keine geprüfte Sicherung");
  const root = path.resolve(documentsDir);
  const parent = path.dirname(root);
  fs.mkdirSync(parent, { recursive: true });
  const stamp = `${Date.now()}`;
  const staging = uniqueSibling(`${root}.restore-${stamp}`);
  fs.mkdirSync(staging);
  let swapped = false;
  const previousDocs = `${root}${BEFORE_RESTORE_SUFFIX}`;
  let parkedOld = null;
  try {
    for (const file of parsedBackup.files) {
      const target = resolveDocumentPath(staging, file.application_id, file.stored_name);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, file.buffer, { flag: "wx" });
    }

    let previousDbCopy = null;
    if (db.path && fs.existsSync(db.path)) {
      previousDbCopy = `${db.path}${BEFORE_RESTORE_SUFFIX}`;
      fs.copyFileSync(db.path, previousDbCopy);
    }

    // Nur die jeweils letzte Vorher-Kopie der Dokumente wird aufgehoben.
    if (fs.existsSync(root)) {
      parkedOld = uniqueSibling(`${root}.old-${stamp}`);
      fs.renameSync(root, parkedOld);
    }
    fs.renameSync(staging, root);
    swapped = true;

    replaceState(db, parsedBackup.state);

    // Ab hier ist die Wiederherstellung erfolgreich; Fehler beim Aufräumen
    // lassen die alten Dokumente nur unter ihrem Zwischennamen liegen.
    let previousDocsDir = parkedOld;
    if (parkedOld) {
      try {
        fs.rmSync(previousDocs, { recursive: true, force: true });
        fs.renameSync(parkedOld, previousDocs);
        previousDocsDir = previousDocs;
      } catch { /* bleibt unter parkedOld */ }
    }
    return {
      counts: countsOf(db.state),
      files: parsedBackup.files.length,
      previousDatabase: previousDbCopy,
      previousDocuments: previousDocsDir,
    };
  } catch (err) {
    if (swapped) {
      try {
        fs.rmSync(root, { recursive: true, force: true });
        if (parkedOld) fs.renameSync(parkedOld, root);
      } catch { /* Ordner bleibt unter parkedOld erhalten */ }
    } else {
      try { fs.rmSync(staging, { recursive: true, force: true }); } catch { /* ignore */ }
      if (parkedOld && !fs.existsSync(root)) {
        try { fs.renameSync(parkedOld, root); } catch { /* ignore */ }
      }
    }
    throw err;
  }
}

module.exports = {
  BACKUP_FORMAT,
  BACKUP_FORMAT_VERSION,
  createBackup,
  serializeBackup,
  backupFileName,
  writeBackupFile,
  parseBackup,
  readBackupFile,
  restoreBackup,
};
