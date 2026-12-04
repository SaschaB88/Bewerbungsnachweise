"use strict";

// App-ID für electron-builder (package.json → build.appId) und die Windows-AppUserModelId
// (Benachrichtigungen in main.js). Bewusst eine Konstante: electron-builder entfernt den
// `build`-Block aus der package.json im gepackten app.asar, ein Lesezugriff zur Laufzeit
// würde dort abstürzen. test/app-id.test.js stellt sicher, dass beide Werte übereinstimmen.
const APP_ID = "de.saschab88.bewerbungs-cockpit";

module.exports = { APP_ID };
