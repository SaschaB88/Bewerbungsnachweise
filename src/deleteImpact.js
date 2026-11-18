"use strict";

// Builds the warning shown in the "delete application" confirmation dialog.
// Contacts and activities belong to exactly one application and are removed
// together with it, so the dialog has to say how many records go with it.

function countLabel(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

function describeApplicationDeleteImpact(impact) {
  const contacts = Math.max(0, Number(impact?.contacts) || 0);
  const activities = Math.max(0, Number(impact?.activities) || 0);
  if (contacts === 0 && activities === 0) return null;
  const parts = [];
  if (contacts > 0) parts.push(countLabel(contacts, "Kontakt", "Kontakte"));
  if (activities > 0) parts.push(countLabel(activities, "Aktivität", "Aktivitäten"));
  return `Dabei werden auch ${parts.join(" und ")} dieser Bewerbung endgültig gelöscht.`;
}

module.exports = { describeApplicationDeleteImpact };
