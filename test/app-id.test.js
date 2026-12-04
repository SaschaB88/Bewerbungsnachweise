"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { APP_ID } = require("../src/appId");

test("APP_ID stammt aus package.json und ist kein Platzhalter", () => {
  const pkg = require("../package.json");
  assert.equal(APP_ID, pkg.build.appId);
  assert.match(APP_ID, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i);
  assert.ok(!APP_ID.startsWith("com.example"));
});

test("main.js kodiert die AppUserModelId nicht mehr fest", () => {
  const main = fs.readFileSync(path.join(__dirname, "..", "electron", "main.js"), "utf8");
  assert.ok(!main.includes("com.example"));
  assert.match(main, /setAppUserModelId\([^)]*APP_ID/);
});

test("appId.js liest zur Laufzeit nicht aus package.json (build-Block fehlt im gepackten asar)", () => {
  const src = fs.readFileSync(path.join(__dirname, "..", "src", "appId.js"), "utf8");
  assert.ok(!/require\([^)]*package\.json/.test(src));
  assert.ok(!/\.build\b/.test(src));
});

test("APP_ID lädt auch ohne build-Block in package.json", () => {
  const Module = require("node:module");
  const pkgPath = require.resolve("../package.json");
  const modPath = require.resolve("../src/appId");
  const original = require.cache[pkgPath];
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  delete pkg.build;
  const stripped = new Module(pkgPath);
  stripped.filename = pkgPath;
  stripped.loaded = true;
  stripped.exports = pkg;
  require.cache[pkgPath] = stripped;
  delete require.cache[modPath];
  try {
    assert.equal(require("../src/appId").APP_ID, "de.saschab88.bewerbungs-cockpit");
  } finally {
    delete require.cache[modPath];
    if (original) require.cache[pkgPath] = original; else delete require.cache[pkgPath];
  }
});
