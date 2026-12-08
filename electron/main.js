"use strict";

// Main process for Electron. This file is used when running via Electron.
// It won't run in our tests or fallback path.

const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { dashboardData, renderDashboard, PRODUCT_NAME } = require("../src/dashboard");
const { safeExternalUrl, safeContactLink } = require("../src/htmlSafety");
const { describeApplicationDeleteImpact } = require("../src/deleteImpact");
const { computeMonthlyGoal, monthlyGoalText } = require("../src/monthlyGoal");
const { computeDashboardStats, dashboardStatsView } = require("../src/dashboardStats");
const { proofMonthStatus, compareWithLastSubmission } = require("../src/proofHistory");
const { buildProofReport, renderProofCsv, renderProofHtml, proofFileName, PDF_FOOTER_TEMPLATE } = require("../src/proofExport");
const { openDatabase, getStats, seedSampleData, createApplication, listApplications, getApplicationDeleteImpact, recordProofSubmission, listProofSubmissions, updateApplication, updateStatusHistoryEntry, listContacts, createContact, updateContact, deleteContact, linkContactToApplication, unlinkContactFromApplication, listCompanies, createCompany, updateCompany, deleteCompany, listActivities, createActivity, updateActivity, deleteActivity, getApplicationFull, listTags, getStatusOptions, getActivityTypeOptions, getApplicationFieldOptions, getSettings, updateSettings, getDocumentKinds, updateDocument } = require("../src/db");
const { documentsRoot, ALLOWED_EXTENSIONS } = require("../src/documentStore");
const { attachDocuments, documentFilePath, removeDocument, removeApplication, withFileStatus } = require("../src/documentService");
const { annotateNoResponseSuggestions } = require("../src/statusWorkflow");
const { collectReminders, groupReminders, dueForNotification, notificationContent, buildIcs, icsFileName } = require("../src/reminders");
const { applyReminderAction } = require("../src/reminderActions");
const { createBackup, backupFileName, writeBackupFile, readBackupFile, restoreBackup } = require("../src/backup");
const { decodeCsvBuffer, buildImportPreview, importApplications, MAX_CSV_BYTES } = require("../src/csvImport");
const { APP_ID } = require("../src/appId");
const crypto = require("node:crypto");

let dbHandle = null;
// Ablage für Dokumente pro Bewerbung (Review Punkt 14): <userData>/documents
let documentsDir = null;

// Erinnerungen (Review Punkt 9): beim Start und danach stündlich prüfen.
const REMINDER_CHECK_MS = 60 * 60 * 1000;
// Bereits gemeldete Erinnerungen dieser Sitzung (Schlüssel aus reminders.js).
const notifiedReminderKeys = new Set();

function currentReminders() {
  if (!dbHandle) return [];
  return collectReminders(listApplications(dbHandle), listActivities(dbHandle));
}

// Zeigt eine Desktop-Benachrichtigung für überfällige und heute fällige
// Erinnerungen, jede höchstens einmal pro Sitzung. Klick holt das Fenster nach vorn.
function notifyReminders(win) {
  try {
    if (!Notification.isSupported()) return;
    const due = dueForNotification(currentReminders(), notifiedReminderKeys);
    const content = notificationContent(due);
    if (!content) return;
    for (const item of due) notifiedReminderKeys.add(item.key);
    const notification = new Notification({ title: content.title, body: content.body });
    notification.on("click", () => {
      if (win && !win.isDestroyed()) {
        if (win.isMinimized()) win.restore();
        win.show();
        win.focus();
      }
    });
    notification.show();
  } catch (err) {
    console.error("Erinnerung konnte nicht angezeigt werden:", err && err.message ? err.message : err);
  }
}

// Dev-Läufe (electron .) bekommen einen eigenen userData-Ordner, damit der
// Beispieleintrag nicht in der Datenbank der installierten App landet.
// Hintergrund: Dev und gepackte App nutzen sonst denselben Ordner (%APPDATA%\bewerbungs-cockpit).
const isDev = !app.isPackaged;
// E2E-Tests (e2e/) setzen einen eigenen, leeren Ordner, damit sie nie die
// echten Daten oder das Dev-Profil berühren. Nur ungepackt wirksam.
const testUserData = isDev ? process.env.BEWERBUNGS_COCKPIT_USER_DATA : "";
if (testUserData) {
  app.setPath("userData", path.resolve(testUserData));
} else if (isDev) {
  app.setPath("userData", `${app.getPath("userData")}-dev`);
}

// Single-Instance-Lock (Review B1-1): Zwei Instanzen würden je ihren eigenen
// Stand im Speicher halten und sich gegenseitig überschreiben. Der Lock gilt
// pro userData-Ordner, daher erst nach dem setPath oben anfordern (so können
// Dev-, Test- und installierte App weiterhin parallel laufen).
const gotSingleInstanceLock = app.requestSingleInstanceLock();
let mainWindowRef = null;

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    const win = mainWindowRef;
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 1100,
    minHeight: 720,
    center: true,
    show: true,
    backgroundColor: "#0f1115",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      preload: path.join(__dirname, "../preload/index.js"),
    },
    title: PRODUCT_NAME,
  });

  // Tastaturfokus zentral: Bekommt das Fenster den Fokus zurück (nach einem
  // Datei- oder Speichern-Dialog, einer Benachrichtigung oder Alt+Tab), geht
  // er auch an die Seite. Unter Windows bleibt er sonst manchmal beim
  // Fenster hängen, und Eingabefelder nehmen keine Tasten mehr an (Electron-
  // Bug, früher ausgelöst durch window.confirm). Ersetzt die alten
  // Workarounds pro Button im Renderer.
  win.on("focus", () => {
    if (!win.webContents.isDevToolsFocused()) win.webContents.focus();
  });

  // If React build exists, load it; otherwise use fallback HTML
  const distIndex = path.resolve(__dirname, "../dist/index.html");
  try {
    require("node:fs").accessSync(distIndex);
    win.loadFile(distIndex);
  } catch {
    let stats = null;
    try { stats = dbHandle ? getStats(dbHandle) : null; } catch {}
    const html = renderDashboard(dashboardData(stats));
    const dataUrl = "data:text/html;charset=UTF-8," + encodeURIComponent(html);
    win.loadURL(dataUrl);
  }
  return win;
}

// Informiert den Nutzer, wenn die Datenbankdatei beim Start nicht lesbar war.
function notifyDatabaseRecovery(win) {
  const recovery = dbHandle && dbHandle.recovery;
  if (!recovery) return;
  const lines = recovery.newerSchema
    ? [
        `${recovery.error}.`,
        "",
        "Die Daten werden angezeigt, Änderungen können aber nicht gespeichert werden, damit nichts verloren geht. Bitte die App aktualisieren.",
      ]
    : [`Die Datei apptracker.json konnte nicht gelesen werden (${recovery.error}).`];
  if (recovery.corruptCopyPath) {
    lines.push("", "Die beschädigte Datei wurde gesichert unter:", recovery.corruptCopyPath);
  }
  if (recovery.newerSchema) {
    // Hinweis steht bereits oben.
  } else if (recovery.restoredFrom) {
    lines.push("", "Die Daten wurden aus dem letzten gültigen Backup wiederhergestellt:", recovery.restoredFrom);
  } else if (recovery.readOnly) {
    lines.push("", "Die Datei konnte nicht gesichert werden. Speichern ist deaktiviert, damit nichts überschrieben wird.");
  } else {
    lines.push("", "Es wurde kein gültiges Backup gefunden. Die App startet mit einer leeren Datenbank.");
  }
  const options = {
    type: "warning",
    title: PRODUCT_NAME,
    message: "Probleme beim Laden der Bewerbungsdaten",
    detail: lines.join("\n"),
    buttons: ["OK"],
  };
  const show = () => dialog.showMessageBox(win, options).catch(() => {});
  if (win.webContents.isLoading()) win.webContents.once("did-finish-load", show);
  else show();
}

// Links mit target="_blank" und Navigationen sollen nie neue App-Fenster mit
// fremden Inhalten erzeugen. http(s)-Links öffnen im Standardbrowser, alles
// andere (javascript:, file:, data: ...) wird verworfen.
app.on("web-contents-created", (_evt, contents) => {
  contents.setWindowOpenHandler(({ url }) => {
    const safe = safeExternalUrl(url);
    if (safe) shell.openExternal(safe).catch(() => {});
    return { action: "deny" };
  });
  contents.on("will-navigate", (event, url) => {
    event.preventDefault();
    const safe = safeExternalUrl(url) || safeContactLink(url);
    if (safe) shell.openExternal(safe).catch(() => {});
  });
});

app.whenReady().then(() => {
  // Zweite Instanz: nichts initialisieren, die App beendet sich bereits.
  if (!gotSingleInstanceLock) return;
  // Init DB under Electron userData
  try {
    const userDbPath = path.join(app.getPath("userData"), "apptracker.json");
    dbHandle = openDatabase({ path: userDbPath });
    documentsDir = documentsRoot(app.getPath("userData"));
    // Beispieldaten nur in der Entwicklung; die ausgelieferte App startet leer.
    if (isDev) seedSampleData(dbHandle);
  } catch (err) {
    // Ohne Datenbank gäbe es nur eine leere Oberfläche, die wie „keine Daten“
    // aussieht, und Eingaben gingen verloren. Darum Fehler zeigen und beenden.
    console.error("DB init error:", err.message || err);
    dialog.showErrorBox(
      PRODUCT_NAME,
      "Die Bewerbungsdaten konnten nicht geöffnet werden.\n\n" +
        (err && err.message ? err.message : String(err)) +
        "\n\nDie Datei wurde nicht verändert. Bitte die App neu starten; hilft das nicht, liegt in " +
        app.getPath("userData") +
        " ein Backup (apptracker.json.bak1)."
    );
    app.quit();
    return;
  }

  ipcMain.handle("get-stats", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const stats = await getStats(dbHandle);
    return stats;
  });

  ipcMain.handle("create-application", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const res = await createApplication(dbHandle, payload || {});
    return res;
  });

  ipcMain.handle("get-status-options", async () => getStatusOptions());

  ipcMain.handle("get-activity-type-options", async () => getActivityTypeOptions());

  ipcMain.handle("get-application-field-options", async () => getApplicationFieldOptions());

  ipcMain.handle("list-applications", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const rows = await listApplications(dbHandle);
    // Hinweis "Keine Rückmeldung?" für Bewerbungen, die seit Wochen auf
    // eine Antwort warten.
    return annotateNoResponseSuggestions(rows, listActivities(dbHandle));
  });

  ipcMain.handle("list-contacts", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return await listContacts(dbHandle);
  });

  ipcMain.handle("create-contact", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const res = await createContact(dbHandle, payload || {});
    return res;
  });

  ipcMain.handle("update-contact", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    if (!payload || typeof payload.id === "undefined") throw new Error("Missing id");
    const { id, ...patch } = payload;
    const res = await updateContact(dbHandle, id, patch);
    return res;
  });

  ipcMain.handle("delete-contact", async (_evt, id) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const res = await deleteContact(dbHandle, id);
    return res;
  });

  // Kontakt <-> Bewerbung (n:m, Review Punkt 13)
  ipcMain.handle("link-contact", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return linkContactToApplication(dbHandle, payload && payload.contactId, payload && payload.applicationId);
  });

  ipcMain.handle("unlink-contact", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return unlinkContactFromApplication(dbHandle, payload && payload.contactId, payload && payload.applicationId);
  });

  // Firmen (Review Punkt 13)
  ipcMain.handle("list-companies", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return listCompanies(dbHandle);
  });

  ipcMain.handle("create-company", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return createCompany(dbHandle, payload || {});
  });

  ipcMain.handle("update-company", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    if (!payload || typeof payload.id === "undefined") throw new Error("Missing id");
    const { id, ...patch } = payload;
    return updateCompany(dbHandle, id, patch);
  });

  ipcMain.handle("delete-company", async (_evt, id) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return deleteCompany(dbHandle, id);
  });

  ipcMain.handle("list-activities", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return await listActivities(dbHandle);
  });

  ipcMain.handle("create-activity", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const res = await createActivity(dbHandle, payload || {});
    return res;
  });

  ipcMain.handle("update-activity", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    if (!payload || typeof payload.id === "undefined") throw new Error("Missing id");
    const { id, ...patch } = payload;
    const res = await updateActivity(dbHandle, id, patch);
    return res;
  });

  ipcMain.handle("delete-activity", async (_evt, id) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const res = await deleteActivity(dbHandle, id);
    return res;
  });

  ipcMain.handle("get-application-delete-impact", async (_evt, id) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const impact = await getApplicationDeleteImpact(dbHandle, id);
    if (!impact) return null;
    return { ...impact, message: describeApplicationDeleteImpact(impact) };
  });

  ipcMain.handle("delete-application", async (_evt, id) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    // Entfernt auch den Dokumentordner der Bewerbung.
    const res = removeApplication(dbHandle, documentsDir, id);
    if (res.fileError) console.error("Dokumentordner konnte nicht gelöscht werden:", res.fileError);
    return res;
  });

  ipcMain.handle("update-application", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    if (!payload || typeof payload.id === 'undefined') throw new Error("Missing id");
    const { id, ...patch } = payload;
    const res = await updateApplication(dbHandle, id, patch);
    return res;
  });

  // Datum eines Statushistorie-Eintrags korrigieren (F2).
  ipcMain.handle("update-status-history-entry", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    if (!payload || typeof payload.id === 'undefined') throw new Error("Missing id");
    return await updateStatusHistoryEntry(dbHandle, payload.id, payload.index, payload.at);
  });

  // Verwendete Tags mit Anzahl (Review Punkt 11) für Filter und Vorschläge.
  ipcMain.handle("list-tags", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return listTags(dbHandle);
  });

  ipcMain.handle("get-application-full", async (_evt, id) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const res = await getApplicationFull(dbHandle, id);
    if (res) res.documents = withFileStatus(dbHandle, documentsDir, res.documents);
    return res;
  });

  // Dokumente pro Bewerbung (Review Punkt 14). Der Renderer schickt nur IDs;
  // Quelldateien wählt der Nutzer im Dialog des Main-Prozesses, Zielpfade
  // entstehen in src/documentStore.js und werden dort geprüft.
  ipcMain.handle("get-document-kinds", async () => getDocumentKinds());

  ipcMain.handle("attach-documents", async (evt, payload) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    const applicationId = Number(payload && payload.applicationId);
    if (!getApplicationFull(dbHandle, applicationId)) throw new Error("Bewerbung nicht gefunden");
    const win = BrowserWindow.fromWebContents(evt.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: "Dokumente anhängen",
      defaultPath: app.getPath("documents"),
      properties: ["openFile", "multiSelections"],
      filters: [{ name: "Dokumente und Bilder", extensions: ALLOWED_EXTENSIONS.slice() }],
    });
    if (canceled || !filePaths || !filePaths.length) return { ok: false, reason: "canceled" };
    const res = attachDocuments(dbHandle, documentsDir, { applicationId, kind: payload && payload.kind }, filePaths);
    return { ok: res.added.length > 0, added: res.added, errors: res.errors };
  });

  ipcMain.handle("open-document", async (_evt, id) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    const full = documentFilePath(dbHandle, documentsDir, id);
    const error = await shell.openPath(full);
    if (error) throw new Error(`Die Datei konnte nicht geöffnet werden: ${error}`);
    return { ok: true };
  });

  ipcMain.handle("show-document-in-folder", async (_evt, id) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    shell.showItemInFolder(documentFilePath(dbHandle, documentsDir, id));
    return { ok: true };
  });

  ipcMain.handle("update-document", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    if (!payload || typeof payload.id === "undefined") throw new Error("Missing id");
    return updateDocument(dbHandle, payload.id, { kind: payload.kind });
  });

  ipcMain.handle("delete-document", async (_evt, id) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    const res = removeDocument(dbHandle, documentsDir, id);
    if (res.fileError) console.error("Dokument konnte nicht gelöscht werden:", res.fileError);
    return res;
  });

  ipcMain.handle("get-settings", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return getSettings(dbHandle);
  });

  ipcMain.handle("update-settings", async (_evt, patch) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return updateSettings(dbHandle, patch || {});
  });

  // Kennzahlen fürs Dashboard (Review Punkt 10).
  ipcMain.handle("get-dashboard-stats", async () => {
    return dashboardStatsView(computeDashboardStats(dbHandle ? listApplications(dbHandle) : []));
  });

  // Monatsziel fürs Dashboard: Fortschritt im laufenden Kalendermonat.
  ipcMain.handle("get-monthly-goal", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const progress = computeMonthlyGoal(listApplications(dbHandle), getSettings(dbHandle).monthly_goal);
    return { ...progress, text: monthlyGoalText(progress) };
  });

  // Vorschau für die Nachweis-Seite: dieselben Zeilen wie im Export.
  ipcMain.handle("get-proof-preview", async (_evt, period) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const report = buildProofReport(listApplications(dbHandle), period, getSettings(dbHandle));
    // Gab es für genau diesen Zeitraum schon einen Nachweis? Dann zeigt die
    // Seite, was sich seither geändert hat.
    const previous = compareWithLastSubmission(
      listProofSubmissions(dbHandle),
      report.period,
      report.applications.map(a => a.id),
    );
    return { ...report, previous };
  });

  // Bisherige Nachweise (F3) und Monate, für die noch einer fehlt.
  ipcMain.handle("list-proof-submissions", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return listProofSubmissions(dbHandle).map(({ application_ids, entries, ...rest }) => rest);
  });

  ipcMain.handle("get-proof-status", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return proofMonthStatus(listApplications(dbHandle), listProofSubmissions(dbHandle));
  });

  ipcMain.handle("export-proof", async (evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const format = payload && payload.format;
    if (format !== "pdf" && format !== "csv") throw new Error("Unbekanntes Exportformat");
    const report = buildProofReport(listApplications(dbHandle), payload, getSettings(dbHandle));
    if (!report.rows.length) return { ok: false, reason: "empty" };
    const win = BrowserWindow.fromWebContents(evt.sender);
    const filters = format === "pdf"
      ? [{ name: "PDF-Dokument", extensions: ["pdf"] }]
      : [{ name: "CSV (Excel)", extensions: ["csv"] }];
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: "Nachweis speichern",
      defaultPath: path.join(app.getPath("documents"), proofFileName(report.period, format)),
      filters,
    });
    if (canceled || !filePath) return { ok: false, reason: "canceled" };
    if (format === "csv") {
      fs.writeFileSync(filePath, renderProofCsv(report), "utf8");
    } else {
      fs.writeFileSync(filePath, await renderPdf(renderProofHtml(report)));
    }
    // Export festhalten (F3). Scheitert das Speichern der Historie, ist die
    // Datei trotzdem geschrieben: der Export gilt als gelungen, die Seite
    // weist auf die fehlende Historie hin.
    let recorded = true;
    try {
      recordProofSubmission(dbHandle, { period: report.period, format, applications: report.applications });
    } catch (err) {
      recorded = false;
      console.error("Nachweis-Historie konnte nicht gespeichert werden:", err);
    }
    return { ok: true, path: filePath, count: report.rows.length, recorded };
  });


  // Block "Als Nächstes" im Dashboard.
  ipcMain.handle("get-reminders", async () => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    return groupReminders(currentReminders());
  });

  // Erinnerung abhaken oder verschieben (Review 2, F1).
  ipcMain.handle("act-on-reminder", async (_evt, payload) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const { applicationId, action } = payload || {};
    return applyReminderAction(dbHandle, applicationId, action);
  });

  // Termin (Aktivität mit Datum) als .ics-Datei speichern, z. B. für ein
  // Vorstellungsgespräch im Kalender.
  ipcMain.handle("export-activity-ics", async (evt, activityId) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const id = Number(activityId);
    const activity = listActivities(dbHandle).find(a => a.id === id);
    if (!activity) throw new Error("Aktivität nicht gefunden");
    if (!activity.date) throw new Error("Die Aktivität hat kein Datum");
    const full = getApplicationFull(dbHandle, activity.application_id);
    const application = full ? full.application : null;
    const ics = buildIcs(activity, application);
    const win = BrowserWindow.fromWebContents(evt.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: "Termin als Kalenderdatei speichern",
      defaultPath: path.join(app.getPath("documents"), icsFileName(activity, application)),
      filters: [{ name: "Kalenderdatei", extensions: ["ics"] }],
    });
    if (canceled || !filePath) return { ok: false, reason: "canceled" };
    fs.writeFileSync(filePath, ics, "utf8");
    return { ok: true, path: filePath };
  });

  // Datensicherung (Review: Backup, Import und Export). Dateien wählt der
  // Nutzer im Dialog des Main-Prozesses; geprüfte Sicherungen und
  // CSV-Vorschauen bleiben hier und werden nur per Token bestätigt, der
  // Renderer schickt nie Pfade oder Daten zurück.
  const pending = { restore: null, csv: null };
  const newToken = () => crypto.randomBytes(16).toString("hex");
  const takePending = (kind, token) => {
    const entry = pending[kind];
    if (!entry || typeof token !== "string" || entry.token !== token) {
      throw new Error("Die Auswahl ist abgelaufen. Bitte die Datei erneut wählen.");
    }
    pending[kind] = null;
    return entry;
  };

  ipcMain.handle("export-backup", async (evt) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    const win = BrowserWindow.fromWebContents(evt.sender);
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: "Sicherung speichern",
      defaultPath: path.join(app.getPath("documents"), backupFileName()),
      filters: [{ name: "Sicherung (JSON)", extensions: ["json"] }],
    });
    if (canceled || !filePath) return { ok: false, reason: "canceled" };
    const res = writeBackupFile(filePath, createBackup(dbHandle, documentsDir));
    return { ok: true, ...res };
  });

  ipcMain.handle("choose-restore-file", async (evt) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    pending.restore = null;
    const win = BrowserWindow.fromWebContents(evt.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: "Sicherung wiederherstellen",
      defaultPath: app.getPath("documents"),
      properties: ["openFile"],
      filters: [{ name: "Sicherung (JSON)", extensions: ["json"] }],
    });
    if (canceled || !filePaths || !filePaths.length) return { ok: false, reason: "canceled" };
    const parsed = readBackupFile(filePaths[0]);
    const token = newToken();
    pending.restore = { token, parsed };
    return { ok: true, token, fileName: path.basename(filePaths[0]), summary: parsed.summary };
  });

  ipcMain.handle("restore-backup", async (_evt, token) => {
    if (!dbHandle || !documentsDir) throw new Error("Datenbank nicht initialisiert");
    const { parsed } = takePending("restore", token);
    return { ok: true, ...restoreBackup(dbHandle, documentsDir, parsed) };
  });

  ipcMain.handle("cancel-pending-import", async () => {
    pending.restore = null;
    pending.csv = null;
    return { ok: true };
  });

  ipcMain.handle("choose-import-csv", async (evt) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    pending.csv = null;
    const win = BrowserWindow.fromWebContents(evt.sender);
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: "Bewerbungen aus CSV importieren",
      defaultPath: app.getPath("documents"),
      properties: ["openFile"],
      filters: [{ name: "CSV (Excel)", extensions: ["csv", "txt"] }],
    });
    if (canceled || !filePaths || !filePaths.length) return { ok: false, reason: "canceled" };
    const stat = fs.statSync(filePaths[0]);
    if (stat.size > MAX_CSV_BYTES) throw new Error("Die CSV-Datei ist zu groß.");
    const text = decodeCsvBuffer(fs.readFileSync(filePaths[0]));
    const preview = buildImportPreview(text, dbHandle);
    const token = newToken();
    pending.csv = { token, text };
    return {
      ok: true,
      token,
      fileName: path.basename(filePaths[0]),
      columns: preview.columns,
      counts: preview.counts,
      rows: preview.rows.map(r => ({
        line: r.line,
        company: r.input.company || "",
        role: r.input.role || "",
        applied_at: r.input.applied_at || null,
        status: r.input.status,
        errors: r.errors,
        warnings: r.warnings,
        duplicate: r.duplicate,
      })),
    };
  });

  ipcMain.handle("import-csv", async (_evt, token) => {
    if (!dbHandle) throw new Error("Datenbank nicht initialisiert");
    const { text } = takePending("csv", token);
    // Neu prüfen: Seit der Vorschau kann sich die Datenbank geändert haben.
    const res = importApplications(dbHandle, buildImportPreview(text, dbHandle));
    return { ok: true, imported: res.imported };
  });

  // Windows zeigt Benachrichtigungen nur mit gesetzter AppUserModelId an.
  if (process.platform === "win32") {
    app.setAppUserModelId(isDev ? process.execPath : APP_ID);
  }

  const mainWindow = createWindow();
  mainWindowRef = mainWindow;
  mainWindow.on("closed", () => { if (mainWindowRef === mainWindow) mainWindowRef = null; });
  notifyDatabaseRecovery(mainWindow);

  // Erinnerungen nach dem Laden des Fensters und danach stündlich. Der Timer
  // hält die App nicht am Leben (unref).
  mainWindow.webContents.once("did-finish-load", () => notifyReminders(mainWindow));
  const reminderTimer = setInterval(() => notifyReminders(mainWindow), REMINDER_CHECK_MS);
  if (typeof reminderTimer.unref === "function") reminderTimer.unref();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

module.exports = { createWindow };

// Rendert HTML in einem unsichtbaren Fenster ohne Preload und ohne JavaScript
// und druckt es als A4-PDF im Querformat.
async function renderPdf(html) {
  const win = new BrowserWindow({
    show: false,
    width: 1123,
    height: 794,
    backgroundColor: "#ffffff",
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      javascript: false,
    },
  });
  try {
    await win.loadURL("data:text/html;charset=UTF-8," + encodeURIComponent(html));
    return await win.webContents.printToPDF({
      landscape: true,
      pageSize: "A4",
      printBackground: true,
      preferCSSPageSize: true,
      displayHeaderFooter: true,
      headerTemplate: "<span></span>",
      footerTemplate: PDF_FOOTER_TEMPLATE,
    });
  } finally {
    win.destroy();
  }
}
