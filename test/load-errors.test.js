"use strict";

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");

// Lädt den Preload mit gemocktem Electron und liefert das exponierte api-Objekt.
function loadPreload(invoke) {
  let api = null;
  const electron = {
    contextBridge: { exposeInMainWorld: (_name, value) => { api = value; } },
    ipcRenderer: { invoke },
  };
  const origLoad = Module._load;
  Module._load = function (request, ...rest) {
    return request === "electron" ? electron : origLoad.call(this, request, ...rest);
  };
  const file = path.join(__dirname, "../preload/index.js");
  delete require.cache[require.resolve(file)];
  try {
    require(file);
  } finally {
    Module._load = origLoad;
    delete require.cache[require.resolve(file)];
  }
  return api;
}

test("Preload reicht Ladefehler durch, statt eine leere Liste zu liefern", async () => {
  const api = loadPreload(async () => { throw new Error("Datei gesperrt"); });
  for (const name of ["listApplications", "listTags", "listContacts", "listCompanies", "listActivities", "getStats"]) {
    await assert.rejects(() => api[name](), /Datei gesperrt/, name);
  }
});

test("Preload liefert bei Erfolg die Daten unverändert", async () => {
  const api = loadPreload(async () => [{ id: 1 }]);
  assert.deepStrictEqual(await api.listApplications(), [{ id: 1 }]);
});

test("Optionslisten behalten ihren Fallback (null)", async () => {
  const api = loadPreload(async () => { throw new Error("x"); });
  assert.strictEqual(await api.getStatusOptions(), null);
});

test("Main-Prozess: Lese-Handler melden fehlende Datenbank als Fehler", () => {
  const main = fs.readFileSync(path.join(__dirname, "../electron/main.js"), "utf8");
  const start = main.indexOf('ipcMain.handle("get-stats"');
  const handlers = main.slice(start);
  assert.ok(!/if \(!dbHandle\) return/.test(handlers), "kein stilles Leer-Ergebnis ohne Datenbank");
  assert.ok(/dialog\.showErrorBox\(/.test(main), "Dialog bei DB-Init-Fehler");
});
