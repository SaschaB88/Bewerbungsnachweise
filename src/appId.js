"use strict";

// Einzige Quelle für die App-ID: package.json → build.appId.
// electron-builder nutzt denselben Wert für das Installationspaket, main.js
// für die Windows-AppUserModelId (Benachrichtigungen). So laufen beide nie auseinander.
const pkg = require("../package.json");

const APP_ID = pkg.build.appId;

module.exports = { APP_ID };
