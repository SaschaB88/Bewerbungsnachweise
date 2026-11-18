"use strict";

// Quelltext der React-Oberfläche für Tests, die den Code durchsuchen.
// Die Oberfläche ist auf renderer/App.jsx, pages/, components/, forms/, hooks/
// und lib/ verteilt; die Tests prüfen sie als Ganzes.

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");

// Pfade relativ zum Projekt (mit "/"), ohne die Komponententests.
function rendererFiles() {
  const out = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) {
        if (entry.name !== "__tests__") walk(rel);
      } else if (/\.(jsx?|mjs)$/.test(entry.name)) {
        out.push(rel);
      }
    }
  };
  walk("renderer");
  return out.sort();
}

// exclude: Pfade, die nicht dazugehören sollen (z. B. Seiten mit eigener
// Meldungszeile).
function rendererSource({ exclude = [] } = {}) {
  return rendererFiles().filter(rel => !exclude.includes(rel)).map(rel => fs.readFileSync(path.join(ROOT, rel), "utf8")).join("\n");
}

module.exports = { rendererFiles, rendererSource };
