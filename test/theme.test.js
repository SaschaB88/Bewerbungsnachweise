"use strict";

// Review P4 (optional): helles Theme, Wahl pro Gerät im localStorage.

const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

const load = () => import("../src/theme.mjs");

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    data,
    getItem: (k) => (Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null),
    setItem: (k, v) => { data[k] = String(v); },
  };
}

test("resolveTheme: System folgt dem Betriebssystem", async () => {
  const { resolveTheme } = await load();
  assert.strictEqual(resolveTheme("system", true), "dark");
  assert.strictEqual(resolveTheme("system", false), "light");
  assert.strictEqual(resolveTheme("light", true), "light");
  assert.strictEqual(resolveTheme("dark", false), "dark");
  assert.strictEqual(resolveTheme("pink", false), "light", "Unbekanntes gilt als System");
});

test("Wahl wird gespeichert und wieder gelesen", async () => {
  const { loadThemePreference, saveThemePreference, THEME_STORAGE_KEY } = await load();
  const storage = memoryStorage();
  assert.strictEqual(loadThemePreference(storage), "system");
  assert.strictEqual(saveThemePreference(storage, "light"), "light");
  assert.strictEqual(storage.data[THEME_STORAGE_KEY], "light");
  assert.strictEqual(loadThemePreference(storage), "light");
  assert.strictEqual(saveThemePreference(storage, "<script>"), "system");
});

test("gesperrter Speicher führt nicht zum Absturz", async () => {
  const { loadThemePreference, saveThemePreference } = await load();
  const broken = { getItem() { throw new Error("gesperrt"); }, setItem() { throw new Error("gesperrt"); } };
  assert.strictEqual(loadThemePreference(broken), "system");
  assert.strictEqual(saveThemePreference(broken, "dark"), "dark");
  assert.strictEqual(loadThemePreference(null), "system");
});

test("CSS: helles Theme überschreibt die Farbvariablen", () => {
  const css = fs.readFileSync(path.join(__dirname, "..", "renderer", "style.css"), "utf8");
  const block = /:root\[data-theme="light"\] \{([^}]*)\}/.exec(css);
  assert.ok(block, "Block für das helle Theme fehlt");
  for (const v of ["--bg", "--text", "--muted", "--border", "--surface", "--accent", "--danger"]) {
    assert.ok(new RegExp(`${v}:`).test(block[1]), `${v} fehlt im hellen Theme`);
  }
  assert.match(block[1], /color-scheme: light/);
});

test("Renderer setzt das Theme vor dem ersten Rendern und bietet den Umschalter an", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "renderer", "main.jsx"), "utf8");
  assert.ok(main.indexOf("dataset.theme") < main.indexOf("root.render"));
  const app = fs.readFileSync(path.join(__dirname, "..", "renderer", "App.jsx"), "utf8");
  assert.match(app, /<ThemeSwitcher \/>/);
});
