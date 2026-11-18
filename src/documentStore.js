"use strict";

// Dateiablage für Dokumente pro Bewerbung (Review Punkt 14).
//
// Dateien liegen unter <userData>/documents/<Bewerbungs-ID>/<Dokument-ID>-<Name>.
// Der Renderer sieht nie einen Pfad: Er bekommt nur Dokument-IDs, alle Pfade
// entstehen hier aus gespeicherten Metadaten und werden vor jedem Zugriff
// geprüft (nur erwartete Zeichen, nur unterhalb des Dokumentordners, keine
// Verknüpfungen nach außen).
//
// Erlaubt sind nur Dateitypen, die ein Betrachter öffnet. Ausführbare Dateien
// (.exe, .bat, .lnk, .js ...) oder Office-Dateien mit Makros würden sonst über
// shell.openPath gestartet.

const fs = require("node:fs");
const path = require("node:path");

const DOCUMENTS_DIR_NAME = "documents";

const ALLOWED_EXTENSIONS = Object.freeze([
  "pdf", "doc", "docx", "odt", "rtf", "txt", "md",
  "png", "jpg", "jpeg", "webp",
  "html", "htm", "mht", "mhtml",
]);

// Obergrenze je Datei. Bewerbungsunterlagen sind fast immer deutlich kleiner.
const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const MAX_FILE_NAME_LENGTH = 120;

// Unter Windows reservierte Gerätenamen, auch mit Endung (z. B. "con.txt").
const WINDOWS_RESERVED = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])$/i;

// Gespeicherter Name: "<id>-<bereinigter Name>.<endung>".
const STORED_NAME_PATTERN = /^[1-9][0-9]*-[^\\/:*?"<>|\u0000-\u001f]+$/;

function documentsRoot(userDataDir) {
  if (typeof userDataDir !== "string" || !userDataDir) throw new Error("userData-Ordner fehlt");
  return path.join(path.resolve(userDataDir), DOCUMENTS_DIR_NAME);
}

function extensionOf(fileName) {
  const ext = path.extname(String(fileName || "")).slice(1).toLowerCase();
  return ext;
}

function isAllowedExtension(fileName) {
  return ALLOWED_EXTENSIONS.includes(extensionOf(fileName));
}

// Macht aus einem beliebigen Dateinamen einen sicheren Namen für alle
// Betriebssysteme: nur der letzte Pfadteil, keine Steuer- und Sonderzeichen,
// keine Punkte/Leerzeichen am Ende, keine reservierten Namen, begrenzte Länge.
// Die Endung bleibt erhalten (klein geschrieben).
function sanitizeFileName(name) {
  const raw = typeof name === "string" ? name : "";
  const base = raw.split(/[\\/]/).pop() || "";
  const ext = extensionOf(base);
  let stem = ext ? base.slice(0, -(ext.length + 1)) : base;
  stem = stem
    .normalize("NFC")
    .replace(/[\u0000-\u001f\u007f<>:"/\\|?*]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[.\s]+/, "")
    .replace(/[.\s]+$/, "");
  if (!stem || WINDOWS_RESERVED.test(stem)) stem = stem ? `_${stem}` : "dokument";
  const suffix = ext ? `.${ext}` : "";
  const maxStem = Math.max(1, MAX_FILE_NAME_LENGTH - suffix.length);
  if (stem.length > maxStem) stem = stem.slice(0, maxStem).replace(/[.\s]+$/, "") || "dokument";
  return stem + suffix;
}

function storedNameFor(documentId, originalName) {
  const id = toPositiveInt(documentId);
  if (!id) throw new Error("Ungültige Dokument-ID");
  return `${id}-${sanitizeFileName(originalName)}`;
}

function toPositiveInt(value) {
  const num = Number(value);
  return Number.isSafeInteger(num) && num > 0 ? num : 0;
}

function isInside(root, candidate) {
  const rel = path.relative(root, candidate);
  return Boolean(rel) && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function applicationDir(root, applicationId) {
  const appId = toPositiveInt(applicationId);
  if (!appId) throw new Error("Ungültige Bewerbungs-ID");
  return path.join(root, String(appId));
}

// Pfad einer gespeicherten Datei. Wirft, wenn Name oder Ziel nicht passen,
// also auch bei manipulierten Metadaten wie "../../x.exe".
function resolveDocumentPath(root, applicationId, storedName) {
  if (typeof storedName !== "string" || !STORED_NAME_PATTERN.test(storedName) ||
      storedName !== path.basename(storedName) || /[.\s]$/.test(storedName)) {
    throw new Error("Ungültiger Dateiname");
  }
  if (!isAllowedExtension(storedName)) throw new Error("Dateityp nicht erlaubt");
  const dir = applicationDir(root, applicationId);
  const full = path.resolve(dir, storedName);
  if (path.dirname(full) !== dir || !isInside(root, full)) throw new Error("Pfad außerhalb des Dokumentordners");
  return full;
}

// Prüft einen vorhandenen Pfad zusätzlich nach Auflösung von Verknüpfungen
// (Symlinks/Junctions), damit der Dokumentordner nicht nach außen zeigt.
function assertRealPathInside(root, full) {
  const realRoot = fs.realpathSync(root);
  const realFull = fs.realpathSync(full);
  if (!isInside(realRoot, realFull)) throw new Error("Pfad außerhalb des Dokumentordners");
  const stat = fs.lstatSync(realFull);
  if (!stat.isFile()) throw new Error("Keine reguläre Datei");
  return realFull;
}

// Prüft eine vom Nutzer gewählte Quelldatei vor dem Kopieren.
function inspectSourceFile(sourcePath) {
  if (typeof sourcePath !== "string" || !sourcePath || !path.isAbsolute(sourcePath)) {
    throw new Error("Ungültiger Quellpfad");
  }
  const originalName = path.basename(sourcePath);
  if (!isAllowedExtension(originalName)) {
    throw new Error(`Dateityp nicht erlaubt: ${originalName}. Erlaubt sind ${ALLOWED_EXTENSIONS.join(", ")}.`);
  }
  const stat = fs.statSync(sourcePath);
  if (!stat.isFile()) throw new Error(`Keine Datei: ${originalName}`);
  if (stat.size > MAX_DOCUMENT_BYTES) {
    throw new Error(`${originalName} ist zu groß (höchstens ${Math.round(MAX_DOCUMENT_BYTES / 1024 / 1024)} MB).`);
  }
  return { originalName, size: stat.size };
}

// Kopiert eine Datei in den Ordner der Bewerbung. Überschreibt nie eine
// vorhandene Datei. Liefert den gespeicherten Namen und die Größe.
function copyIntoStore(root, applicationId, documentId, sourcePath) {
  const { originalName } = inspectSourceFile(sourcePath);
  const storedName = storedNameFor(documentId, originalName);
  const target = resolveDocumentPath(root, applicationId, storedName);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  assertDirInside(root, path.dirname(target));
  fs.copyFileSync(sourcePath, target, fs.constants.COPYFILE_EXCL);
  const size = fs.statSync(target).size;
  return { storedName, size, path: target };
}

function assertDirInside(root, dir) {
  const realRoot = fs.realpathSync(root);
  const realDir = fs.realpathSync(dir);
  if (!isInside(realRoot, realDir)) throw new Error("Pfad außerhalb des Dokumentordners");
}

// Vorhandene, geprüfte Datei eines Dokuments; null, wenn sie fehlt.
function existingDocumentPath(root, applicationId, storedName) {
  const full = resolveDocumentPath(root, applicationId, storedName);
  if (!fs.existsSync(full)) return null;
  return assertRealPathInside(root, full);
}

function removeDocumentFile(root, applicationId, storedName) {
  const full = resolveDocumentPath(root, applicationId, storedName);
  if (!fs.existsSync(full)) return false;
  assertRealPathInside(root, full);
  fs.rmSync(full, { force: true });
  removeDirIfEmpty(root, path.dirname(full));
  return true;
}

function removeDirIfEmpty(root, dir) {
  try {
    if (isInside(root, dir) && fs.readdirSync(dir).length === 0) fs.rmdirSync(dir);
  } catch {
    // Ordner bleibt stehen, nicht schlimm.
  }
}

// Entfernt den Ordner einer gelöschten Bewerbung samt Inhalt.
function removeApplicationDir(root, applicationId) {
  const dir = applicationDir(root, applicationId);
  if (!fs.existsSync(dir)) return false;
  const stat = fs.lstatSync(dir);
  if (stat.isSymbolicLink()) {
    // Nur die Verknüpfung entfernen, nie das Ziel.
    fs.unlinkSync(dir);
    return true;
  }
  assertDirInside(root, dir);
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

module.exports = {
  DOCUMENTS_DIR_NAME,
  ALLOWED_EXTENSIONS,
  MAX_DOCUMENT_BYTES,
  documentsRoot,
  isAllowedExtension,
  sanitizeFileName,
  storedNameFor,
  resolveDocumentPath,
  inspectSourceFile,
  copyIntoStore,
  existingDocumentPath,
  removeDocumentFile,
  removeApplicationDir,
};
