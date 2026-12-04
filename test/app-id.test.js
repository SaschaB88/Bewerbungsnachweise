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
