"use strict";

/**
 * Runs one Google Drive backup in its own process so the Drive client
 * does not stay in the web server's memory after the upload finishes.
 *
 * argv: dataDir uploadsDir reason resultPath
 */

const fs = require("fs");
const driveBackup = require("./drive-backup");

const [dataDir, uploadsDir, reason, resultPath] = process.argv.slice(2);

function writeResult(payload) {
  if (!resultPath) return;
  fs.writeFileSync(resultPath, JSON.stringify(payload));
}

driveBackup
  .runBackup({ dataDir, uploadsDir, reason: reason || "manual" })
  .then((status) => {
    writeResult(status);
    process.exit(0);
  })
  .catch((err) => {
    writeResult({ ok: false, error: err?.message || String(err) });
    process.stderr.write(`${err?.message || err}\n`);
    process.exit(1);
  });
