"use strict";

// Erinnerungen abhaken und verschieben (Review 2, F1).
//
// Aktionen im Block "Als Nächstes" für Nachfass-Erinnerungen und
// Nachfass-Hinweise:
// - done:    Nachgefasst. Legt die Aktivität "Nachfassen" (jetzt) an und leert
//            follow_up_at. Die Aktivität setzt auch den Hinweis "Nachfassen?"
//            zurück, weil er auf der letzten Aktivität beruht.
// - snooze3 / snooze7: Nachfass-Datum auf heute + 3 bzw. 7 Tage setzen. Ab
//            heute gerechnet, damit ein lange überfälliger Eintrag nicht
//            sofort wieder überfällig ist. Ein Hinweis wird dadurch zur
//            Erinnerung zum gewählten Tag.
//
// Beides läuft als eine Transaktion (alles oder nichts).

const { runInTransaction, getApplicationFull, createActivity, updateApplication } = require("./db");
const { localDayString } = require("./applicationFields");

const SNOOZE_DAYS = Object.freeze({ snooze3: 3, snooze7: 7 });
const REMINDER_ACTIONS = Object.freeze(["done", ...Object.keys(SNOOZE_DAYS)]);

function addDays(now, days) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return localDayString(d);
}

function applyReminderAction(db, applicationId, action, now = new Date()) {
  if (!REMINDER_ACTIONS.includes(action)) throw new Error("Unbekannte Aktion");
  const id = Number(applicationId);
  const full = Number.isFinite(id) ? getApplicationFull(db, id) : null;
  if (!full) throw new Error("Bewerbung nicht gefunden");
  return runInTransaction(db, d => {
    if (action === "done") {
      createActivity(d, { applicationId: id, type: "follow_up", date: now.toISOString() });
      updateApplication(d, id, { follow_up_at: null });
      return { action, follow_up_at: null };
    }
    const day = addDays(now, SNOOZE_DAYS[action]);
    updateApplication(d, id, { follow_up_at: day });
    return { action, follow_up_at: day };
  });
}

module.exports = { REMINDER_ACTIONS, SNOOZE_DAYS, applyReminderAction };
