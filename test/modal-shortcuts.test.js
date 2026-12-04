"use strict";

// Review P4: Formulare als Dialog, Esc schließt, Strg+N neue Bewerbung,
// Strg+F Suche; Fokusfalle im Dialog.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const { rendererSource } = require("./rendererSource");

const loadShortcuts = () => import("../src/shortcuts.mjs");
const loadTrap = () => import("../src/focusTrap.mjs");
const app = () => rendererSource();

const key = (k, mods = {}) => ({ key: k, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...mods });

test("shortcutFor: Strg+N und Strg+F, Cmd auf dem Mac", async () => {
  const { shortcutFor } = await loadShortcuts();
  assert.strictEqual(shortcutFor(key("n", { ctrlKey: true })), "new-application");
  assert.strictEqual(shortcutFor(key("N", { ctrlKey: true })), "new-application");
  assert.strictEqual(shortcutFor(key("f", { ctrlKey: true })), "search");
  assert.strictEqual(shortcutFor(key("f", { metaKey: true })), "search");
});

test("shortcutFor: andere Kombinationen lösen nichts aus", async () => {
  const { shortcutFor } = await loadShortcuts();
  assert.strictEqual(shortcutFor(key("n")), null);
  assert.strictEqual(shortcutFor(key("n", { ctrlKey: true, altKey: true })), null, "AltGr-Kombinationen");
  assert.strictEqual(shortcutFor(key("n", { ctrlKey: true, shiftKey: true })), null);
  assert.strictEqual(shortcutFor(key("s", { ctrlKey: true })), null);
  assert.strictEqual(shortcutFor(null), null);
});

test("nextFocusIndex: Tab springt vom letzten zum ersten Element und zurück", async () => {
  const { nextFocusIndex } = await loadTrap();
  assert.strictEqual(nextFocusIndex(3, 2, false), 0);
  assert.strictEqual(nextFocusIndex(3, 0, true), 2);
  assert.strictEqual(nextFocusIndex(3, 1, false), -1, "dazwischen übernimmt der Browser");
  assert.strictEqual(nextFocusIndex(3, -1, false), 0, "Fokus außerhalb holt ihn zurück");
  assert.strictEqual(nextFocusIndex(3, -1, true), 2);
  assert.strictEqual(nextFocusIndex(0, -1, false), -1);
});

test("trapTabKey hält den Fokus im Container", async () => {
  const { trapTabKey } = await loadTrap();
  const focused = [];
  const el = (name) => ({ name, focus() { focused.push(name); doc.activeElement = this; }, closest: () => null, getAttribute: () => null });
  const items = [el("erstes"), el("mitte"), el("letztes")];
  const doc = { activeElement: items[2] };
  const container = { ownerDocument: doc, querySelectorAll: () => items };
  let prevented = false;
  trapTabKey({ key: "Tab", shiftKey: false, preventDefault() { prevented = true; } }, container);
  assert.ok(prevented);
  assert.deepStrictEqual(focused, ["erstes"]);
  prevented = false;
  trapTabKey({ key: "Tab", shiftKey: true, preventDefault() { prevented = true; } }, container);
  assert.deepStrictEqual(focused, ["erstes", "letztes"]);
  prevented = false;
  trapTabKey({ key: "Enter", preventDefault() { prevented = true; } }, container);
  assert.ok(!prevented);
});

test("Renderer: Formulare öffnen als Dialog statt unter der Tabelle", () => {
  const src = app();
  for (const label of [
    "Neue Bewerbung", "Bewerbung bearbeiten", "Neuer Kontakt", "Kontakt bearbeiten",
    "Neue Firma", "Firma bearbeiten", "Neue Aktivität", "Aktivität bearbeiten",
  ]) {
    assert.ok(src.includes(`<Modal label="${label}"`), `Dialog "${label}" fehlt`);
  }
  assert.ok(!/<div className="panel" style=\{\{ margin(Top|Bottom): 16 \}\}>\s*<(Add|Edit)ApplicationForm/.test(src));
  assert.ok(!/'Schließen' : '(Bewerbung eintragen|Kontakt hinzufügen|Firma hinzufügen|Aktivität erfassen)'/.test(src), "Umschalt-Buttons gibt es nicht mehr");
});

test("Renderer: Esc schließt den Dialog, Tastenkürzel gelten app-weit", () => {
  const src = app();
  assert.match(src, /if \(e\.key === 'Escape'\) \{\s*e\.preventDefault\(\)\s*e\.stopPropagation\(\)\s*if \(askDiscard\) keepEditing\(\)\s*else if \(dirty && role !== 'alertdialog'\) setAskDiscard\(true\)\s*else onCloseRef\.current\(\)/);
  assert.match(src, /trapTabKey\(e, ref\.current\)/);
  assert.match(src, /const action = shortcutFor\(e\)/);
  assert.match(src, /title="Strg\+N"/);
  // nur noch ein globaler Strg+F-Handler
  assert.strictEqual((src.match(/key\.toLowerCase\(\) === 'f'/g) || []).length, 0);
});
