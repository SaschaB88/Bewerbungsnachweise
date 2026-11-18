"use strict";

const test = require("node:test");
const assert = require("node:assert");

const {
  openDatabase,
  createApplication,
  updateApplication,
  deleteApplication,
  listApplications,
  listTags,
  getApplicationFull,
  MAX_TAG_LENGTH,
  MAX_TAGS_PER_APPLICATION,
} = require("../src/db");

function makeDb() {
  return openDatabase({ memory: true });
}

function tagsOf(db, id) {
  return listApplications(db).find(row => row.id === id).tags;
}

test("createApplication stores tags and listApplications returns them sorted", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme", tags: ["Wunschfirma", "remote"] });
  assert.deepStrictEqual(tagsOf(db, id), ["remote", "Wunschfirma"]);
  assert.deepStrictEqual(getApplicationFull(db, id).tags.map(t => t.name), ["remote", "Wunschfirma"]);
});

test("applications without tags get an empty list", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme" });
  assert.deepStrictEqual(tagsOf(db, id), []);
  assert.deepStrictEqual(listTags(db), []);
});

test("tag input accepts comma text, trims, and drops duplicates ignoring case", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme", tags: " remote ,  Teilzeit; REMOTE,,  " });
  assert.deepStrictEqual(tagsOf(db, id), ["remote", "Teilzeit"]);
});

test("existing tags are reused regardless of case", () => {
  const db = makeDb();
  const a = createApplication(db, { company: "Acme", tags: ["Remote"] });
  const b = createApplication(db, { company: "Beta", tags: ["remote"] });
  assert.deepStrictEqual(tagsOf(db, b.id), ["Remote"]);
  assert.deepStrictEqual(listTags(db).map(t => [t.name, t.count]), [["Remote", 2]]);
  assert.strictEqual(db.state.tags.length, 1);
  assert.ok(a.id);
});

test("updateApplication with the same tags (any case/order) reports no change", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme", tags: ["remote", "Teilzeit"] });
  db.state.applications[0].updated_at = "2026-01-01T00:00:00.000Z";
  assert.deepStrictEqual(updateApplication(db, id, { tags: "teilzeit, REMOTE" }), { changes: 0 });
  assert.strictEqual(db.state.applications[0].updated_at, "2026-01-01T00:00:00.000Z");
  assert.deepStrictEqual(tagsOf(db, id), ["remote", "Teilzeit"]);
});

test("updateApplication with a new tag set changes the tags", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme", tags: ["remote"] });
  db.state.applications[0].updated_at = "2026-01-01T00:00:00.000Z";
  assert.deepStrictEqual(updateApplication(db, id, { tags: ["Teilzeit"] }), { changes: 1 });
  assert.deepStrictEqual(tagsOf(db, id), ["Teilzeit"]);
  assert.notStrictEqual(db.state.applications[0].updated_at, "2026-01-01T00:00:00.000Z");
  // "remote" wird nicht mehr verwendet und verschwindet.
  assert.deepStrictEqual(listTags(db).map(t => t.name), ["Teilzeit"]);
});

test("updateApplication without tags leaves them alone; empty list clears them", () => {
  const db = makeDb();
  const { id } = createApplication(db, { company: "Acme", tags: ["remote"] });
  updateApplication(db, id, { role: "Dev" });
  assert.deepStrictEqual(tagsOf(db, id), ["remote"]);
  assert.deepStrictEqual(updateApplication(db, id, { tags: [] }), { changes: 1 });
  assert.deepStrictEqual(tagsOf(db, id), []);
  assert.deepStrictEqual(listTags(db), []);
});

test("deleteApplication removes its tag links and unused tags", () => {
  const db = makeDb();
  const a = createApplication(db, { company: "Acme", tags: ["remote", "Wunschfirma"] });
  createApplication(db, { company: "Beta", tags: ["remote"] });
  deleteApplication(db, a.id);
  assert.deepStrictEqual(listTags(db).map(t => [t.name, t.count]), [["remote", 1]]);
  assert.ok(db.state.applicationTags.every(row => row.application_id !== a.id));
});

test("listTags counts applications and sorts alphabetically (German collation)", () => {
  const db = makeDb();
  createApplication(db, { company: "A", tags: ["Öffentlicher Dienst", "remote"] });
  createApplication(db, { company: "B", tags: ["remote", "Ausbildung"] });
  assert.deepStrictEqual(listTags(db).map(t => [t.name, t.count]), [
    ["Ausbildung", 1],
    ["Öffentlicher Dienst", 1],
    ["remote", 2],
  ]);
});

test("invalid tag input is rejected without creating the application", () => {
  const db = makeDb();
  assert.throws(() => createApplication(db, { company: "Acme", tags: 42 }), /Invalid tags/);
  assert.throws(() => createApplication(db, { company: "Acme", tags: ["x".repeat(MAX_TAG_LENGTH + 1)] }), /höchstens/);
  const many = Array.from({ length: MAX_TAGS_PER_APPLICATION + 1 }, (_, i) => `t${i}`);
  assert.throws(() => createApplication(db, { company: "Acme", tags: many }), /Höchstens/);
  assert.strictEqual(listApplications(db).length, 0);
  assert.strictEqual(db.state.meta.nextApplicationId, 1);
});

test("tags survive a save and reload of the database file", (t) => {
  const fs = require("node:fs");
  const os = require("node:os");
  const path = require("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tags-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "apptracker.json");
  const db = openDatabase({ path: file });
  const { id } = createApplication(db, { company: "Acme", tags: ["remote"] });
  const reopened = openDatabase({ path: file });
  assert.deepStrictEqual(tagsOf(reopened, id), ["remote"]);
  createApplication(reopened, { company: "Beta", tags: ["neu"] });
  assert.ok(reopened.state.tags.every((tag, i, all) => all.findIndex(o => o.id === tag.id) === i), "tag ids stay unique");
});
