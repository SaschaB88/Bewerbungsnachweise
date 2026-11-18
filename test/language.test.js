"use strict";

// Review P4 "Sprache vereinheitlichen": ein Produktname, deutsche Oberfläche
// mit echten Umlauten, deutsche Fehlermeldungen.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const { openDatabase, createApplication, createActivity, createContact } = require("../src/db");

const root = path.join(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const load = () => import("../src/userMessage.mjs");

const RENDERER_FILES = ["renderer/App.jsx", "renderer/ProofPage.jsx", "renderer/DataPage.jsx", "renderer/index.html"];

// Sichtbarer Text ohne Kommentare und Import-Zeilen.
function visibleSource(rel) {
  return read(rel)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split(/\r?\n/)
    .filter(line => !/^\s*(\/\/|import )/.test(line))
    .join("\n");
}

test("ein Produktname: Fenster, HTML-Titel und Ersatzseite", () => {
  const { PRODUCT_NAME } = require("../src/dashboard");
  assert.strictEqual(PRODUCT_NAME, "Bewerbungs-Cockpit");
  const pkg = JSON.parse(read("package.json"));
  assert.strictEqual(pkg.build.productName, PRODUCT_NAME);
  const html = read("renderer/index.html");
  assert.match(html, /<html lang="de">/);
  assert.match(html, /<title>Bewerbungs-Cockpit<\/title>/);
  const main = read("electron/main.js");
  assert.match(main, /title: PRODUCT_NAME,/);
  for (const old of ["Application Tracker", "Bewerbungsmaster"]) {
    for (const rel of [...RENDERER_FILES, "electron/main.js"]) {
      assert.ok(!read(rel).includes(old), `${rel} enthält noch "${old}"`);
    }
  }
});

test("keine Umschreibungen ohne Umlaute in der Oberfläche", () => {
  const forbidden = /\b(Aktivitaet\w*|L(o|ae)esch\w*|Loeschen|Schliessen|hinzufuegen|Laedt|Gespraech\w*|Moechtest|rueckgaengig|Aenderung\w*|ueber\w*|fuer)\b/;
  for (const rel of RENDERER_FILES) {
    const lines = visibleSource(rel).split("\n");
    lines.forEach((line, i) => {
      assert.ok(!forbidden.test(line), `${rel}: "${line.trim()}"`);
    });
  }
});

test("Navigation und Seite heißen beide Aktivitäten", () => {
  const app = read("renderer/App.jsx");
  assert.match(app, /setPage\('actions'\)}>Aktivitäten<\/button>/);
  assert.match(app, /<h1>Aktivitäten<\/h1>/);
});

test("Fehler im Renderer laufen über userMessage", () => {
  for (const rel of ["renderer/App.jsx", "renderer/ProofPage.jsx"]) {
    const src = read(rel);
    assert.ok(!/\.message \|\| String\(/.test(src), `${rel} zeigt Fehlertexte ungefiltert`);
    assert.ok(!src.includes("Error invoking remote method"), `${rel} entfernt den IPC-Präfix selbst`);
  }
});

test("userMessage entfernt den IPC-Präfix", async () => {
  const { userMessage } = await load();
  assert.strictEqual(
    userMessage(new Error("Error invoking remote method 'create-application': Error: 'company' is required")),
    "„Unternehmen“ ist erforderlich."
  );
  assert.strictEqual(userMessage("Error invoking remote method 'x': TypeError: kaputt"), "kaputt");
});

test("userMessage übersetzt typische Backend-Meldungen", async () => {
  const { userMessage } = await load();
  assert.strictEqual(userMessage("Invalid date for 'applied_at' (expected YYYY-MM-DD)"), "„Beworben am“: Bitte ein gültiges Datum angeben.");
  assert.strictEqual(userMessage("Invalid value for 'channel'. Allowed: email, post"), "„Art der Bewerbung“: ungültiger Wert.");
  assert.strictEqual(userMessage("'notes' is too long (max. 500 characters)"), "„Notizen“ ist zu lang (höchstens 500 Zeichen).");
  assert.strictEqual(userMessage("'name' cannot be empty"), "„Name“ darf nicht leer sein.");
  assert.strictEqual(userMessage("Website must be a valid http(s) URL"), "Website muss eine gültige http(s)-URL sein.");
  assert.strictEqual(userMessage("Application not found"), "Die Bewerbung wurde nicht gefunden.");
  assert.strictEqual(userMessage("Invalid status 'x'. Allowed: planned"), "Ungültiger Status ausgewählt.");
});

test("userMessage lässt deutsche Meldungen unverändert", async () => {
  const { userMessage } = await load();
  assert.strictEqual(userMessage(new Error("Die Firma \"Acme\" gibt es bereits.")), "Die Firma \"Acme\" gibt es bereits.");
  assert.strictEqual(userMessage(null), "");
});

test("echte Backend-Fehler kommen auf Deutsch an", async () => {
  const { userMessage } = await load();
  const db = openDatabase({ memory: true });
  const errorOf = (fn) => { try { fn(); } catch (err) { return err; } assert.fail("kein Fehler"); };
  const { id } = createApplication(db, { company: "Acme" });
  const messages = [
    errorOf(() => createApplication(db, {})),
    errorOf(() => createApplication(db, { company: "A", url: "ftp://x" })),
    errorOf(() => createApplication(db, { company: "A", applied_at: "03.11.2026" })),
    errorOf(() => createActivity(db, { applicationId: id, type: "Kaffee" })),
    errorOf(() => createActivity(db, { applicationId: 999, type: "other" })),
    errorOf(() => createContact(db, { name: "" })),
  ].map(userMessage);
  for (const msg of messages) {
    assert.ok(!/\b(is required|Invalid|not found|must be|cannot be)\b/.test(msg), `noch englisch: ${msg}`);
  }
});
