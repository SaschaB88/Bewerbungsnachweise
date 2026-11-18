// Suche, Filter und Sortierung der Bewerbungsliste (Review Punkt 11).
//
// Läuft im Renderer: Bei den zu erwartenden Datenmengen (einige hundert
// Bewerbungen) reicht es, die geladene Liste im Speicher zu filtern.
// Rein (kein React, kein Electron), damit testbar. ES-Modul, weil Vite es
// direkt in den Renderer einbindet.

export const DEFAULT_FILTERS = Object.freeze({
  query: "",
  status: "",
  from: "",
  to: "",
  source: "",
  tag: "",
  hideArchived: true,
});

export const DEFAULT_SORT = Object.freeze({ key: "created_at", dir: "desc" });

export const SORT_KEYS = Object.freeze(["company", "role", "status", "applied_at", "created_at"]);

const collator = new Intl.Collator("de-DE", { sensitivity: "base", numeric: true });

function lower(value) {
  return typeof value === "string" ? value.toLocaleLowerCase("de-DE") : "";
}

// Lokaler Kalendertag "YYYY-MM-DD" eines ISO-Zeitstempels.
function localDay(value) {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.valueOf())) return "";
  const pad = n => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// Datum für Zeitraumfilter und Sortierung: das Bewerbungsdatum, bei
// geplanten Bewerbungen ohne Datum der Tag der Erfassung.
export function applicationDay(app) {
  if (app && typeof app.applied_at === "string" && /^\d{4}-\d{2}-\d{2}$/.test(app.applied_at)) {
    return app.applied_at;
  }
  return localDay(app && app.created_at);
}

function searchText(app) {
  return [
    app.company,
    app.role,
    app.notes,
    app.location,
    app.employer_city,
    app.reference_number,
    app.source,
    ...(Array.isArray(app.tags) ? app.tags : []),
  ].map(lower).join("\n");
}

// Suchbegriff in Wörter zerlegen; jedes Wort muss vorkommen (UND).
function queryTerms(query) {
  return lower(query).split(/\s+/).filter(Boolean);
}

export function matchesFilters(app, filters = {}) {
  const f = { ...DEFAULT_FILTERS, ...filters };
  if (f.hideArchived && app.archived === true) return false;
  if (f.status && app.status !== f.status) return false;
  if (f.source && lower(app.source) !== lower(f.source)) return false;
  if (f.tag) {
    const wanted = lower(f.tag);
    if (!(Array.isArray(app.tags) && app.tags.some(t => lower(t) === wanted))) return false;
  }
  if (f.from || f.to) {
    const day = applicationDay(app);
    if (!day) return false;
    if (f.from && day < f.from) return false;
    if (f.to && day > f.to) return false;
  }
  const terms = queryTerms(f.query);
  if (terms.length) {
    const text = searchText(app);
    if (!terms.every(term => text.includes(term))) return false;
  }
  return true;
}

export function filterApplications(apps, filters = {}) {
  return (Array.isArray(apps) ? apps : []).filter(app => matchesFilters(app, filters));
}

// statusOrder: Liste der Status-Schlüssel in Workflow-Reihenfolge. Nach Status
// wird in dieser Reihenfolge sortiert, nicht alphabetisch.
function sortValue(app, key, statusOrder) {
  switch (key) {
    case "company": return app.company || "";
    case "role": return app.role || "";
    case "status": {
      const idx = statusOrder.indexOf(app.status);
      return idx === -1 ? "" : idx;
    }
    case "applied_at": return applicationDay(app);
    case "created_at": return app.created_at || "";
    default: return "";
  }
}

// Leere Werte stehen in beiden Richtungen am Ende. Bei Gleichstand gilt die
// neueste Bewerbung zuerst (höhere ID).
export function sortApplications(apps, sort = DEFAULT_SORT, statusOrder = []) {
  const key = SORT_KEYS.includes(sort && sort.key) ? sort.key : DEFAULT_SORT.key;
  const factor = sort && sort.dir === "asc" ? 1 : -1;
  return (Array.isArray(apps) ? apps : []).slice().sort((a, b) => {
    const va = sortValue(a, key, statusOrder);
    const vb = sortValue(b, key, statusOrder);
    const emptyA = va === "";
    const emptyB = vb === "";
    if (emptyA !== emptyB) return emptyA ? 1 : -1;
    let cmp = 0;
    if (!emptyA) {
      if (typeof va === "number" && typeof vb === "number") cmp = va - vb;
      else if (key === "created_at") cmp = new Date(va) - new Date(vb);
      else cmp = collator.compare(String(va), String(vb));
    }
    if (cmp !== 0) return cmp * factor;
    return (b.id || 0) - (a.id || 0);
  });
}

// Klick auf eine Spaltenüberschrift: gleiche Spalte dreht die Richtung um,
// neue Spalte startet bei Texten aufsteigend (A–Z), bei Datum absteigend
// (neueste zuerst).
export function nextSort(current, key) {
  if (current && current.key === key) {
    return { key, dir: current.dir === "asc" ? "desc" : "asc" };
  }
  const dateKey = key === "applied_at" || key === "created_at";
  return { key, dir: dateKey ? "desc" : "asc" };
}

export function hasActiveFilters(filters = {}) {
  const f = { ...DEFAULT_FILTERS, ...filters };
  return Boolean(f.query.trim() || f.status || f.from || f.to || f.source || f.tag || !f.hideArchived);
}

// Fundstellen, die in den Bewerbungen vorkommen, für das Filter-Dropdown.
export function distinctSources(apps) {
  const byKey = new Map();
  for (const app of Array.isArray(apps) ? apps : []) {
    const value = typeof app.source === "string" ? app.source.trim() : "";
    if (value && !byKey.has(lower(value))) byKey.set(lower(value), value);
  }
  return [...byKey.values()].sort(collator.compare);
}

// Text-Eingabe "remote, Wunschfirma" -> ["remote", "Wunschfirma"].
// Das Backend prüft und vereinheitlicht noch einmal.
export function parseTagInput(text) {
  if (typeof text !== "string") return [];
  return text.split(/[,;]/).map(part => part.replace(/\s+/g, " ").trim()).filter(Boolean);
}

export function formatTagInput(tags) {
  return Array.isArray(tags) ? tags.join(", ") : "";
}
