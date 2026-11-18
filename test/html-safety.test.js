"use strict";

const test = require("node:test");
const assert = require("node:assert");
const { escapeHtml, safeExternalUrl, safeContactLink } = require("../src/htmlSafety");

test("safeContactLink erlaubt nur schlichte mailto:- und tel:-Links", () => {
  assert.strictEqual(safeContactLink("mailto:max@example.com"), "mailto:max@example.com");
  assert.strictEqual(safeContactLink("tel:+4930123456"), "tel:+4930123456");
  assert.strictEqual(safeContactLink("TEL:030123"), "tel:030123");
  for (const bad of [
    "mailto:max@example.com?subject=x", "mailto:a@b.c&bcc=x@y.z", "tel:+49 30 1", "tel:12",
    "tel:javascript:alert(1)", "sms:+491", "https://example.com", "", null, 42,
  ]) {
    assert.strictEqual(safeContactLink(bad), null, String(bad));
  }
});

test("escapeHtml maskiert alle HTML-Sonderzeichen", () => {
  assert.strictEqual(escapeHtml(`<a href="x" title='y'>&\`</a>`), "&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;&#96;&lt;/a&gt;");
  assert.strictEqual(escapeHtml(null), "");
  assert.strictEqual(escapeHtml(undefined), "");
  assert.strictEqual(escapeHtml(0), "0");
});

test("safeExternalUrl erlaubt nur http(s)", () => {
  assert.strictEqual(safeExternalUrl("https://example.com/job"), "https://example.com/job");
  assert.strictEqual(safeExternalUrl("  http://example.com  "), "http://example.com/");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", "data:text/html,x", "file:///C:/Windows", "vbscript:x", "example.com", "", null, 42]) {
    assert.strictEqual(safeExternalUrl(bad), null, String(bad));
  }
});
