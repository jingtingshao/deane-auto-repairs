const fs = require("fs");
const path = require("path");

const BAK_EVERY_MS = 10 * 60 * 1000;
const cache = new Map();
const dirty = new Map();
const lastBakAt = new Map();
let httpBatch = 0;
let flushing = false;

function dataError(message, cause) {
  const error = new Error(message);
  error.status = 500;
  if (cause) error.cause = cause;
  return error;
}

function persistError(cause) {
  console.error("Could not write data file:", cause);
  return dataError(
    "Could not save. On Render attach a disk at /data, then set DATA_DIR=/data.",
    cause
  );
}

function replaceFile(tmpPath, destPath) {
  try {
    fs.renameSync(tmpPath, destPath);
    return;
  } catch (err) {
    if (err.code !== "EEXIST" && err.code !== "EPERM" && err.code !== "EACCES") {
      throw err;
    }
  }
  fs.copyFileSync(tmpPath, destPath);
  try {
    fs.unlinkSync(tmpPath);
  } catch {
    /* leftover tmp is harmless */
  }
}

function writeTempFile(tmpPath, contents) {
  const fd = fs.openSync(tmpPath, "w");
  try {
    fs.writeFileSync(fd, contents, "utf8");
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
}

function persistFile(filePath, json) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.tmp`;
  const bakPath = `${filePath}.bak`;
  writeTempFile(tmpPath, json);
  const now = Date.now();
  const lastBak = lastBakAt.get(filePath) || 0;
  if (fs.existsSync(filePath) && now - lastBak >= BAK_EVERY_MS) {
    try {
      fs.copyFileSync(filePath, bakPath);
      lastBakAt.set(filePath, now);
    } catch (err) {
      console.error("Could not update backup file:", bakPath, err);
    }
  }
  replaceFile(tmpPath, filePath);
}

function parseArray(raw, filePath, label) {
  if (!String(raw).trim()) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error("not an array");
  return parsed;
}

function readBackupArray(filePath, label) {
  const bakPath = `${filePath}.bak`;
  if (!fs.existsSync(bakPath)) return null;
  try {
    const parsed = parseArray(fs.readFileSync(bakPath, "utf8"), bakPath, label);
    console.error(`Loaded ${label} from backup:`, bakPath);
    try {
      fs.copyFileSync(bakPath, filePath);
    } catch (err) {
      console.error("Could not restore main file from backup:", err);
    }
    return parsed;
  } catch (err) {
    console.error(`Backup for ${label} is also unreadable:`, bakPath, err);
    return null;
  }
}

function loadJsonText(filePath, label) {
  if (!fs.existsSync(filePath)) return "[]\n";
  let raw;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    throw dataError(`Could not read ${label}.`, err);
  }
  try {
    parseArray(raw, filePath, label);
    return raw;
  } catch (err) {
    console.error(`Corrupt ${label} file:`, filePath, err.message);
    const recovered = readBackupArray(filePath, label);
    if (recovered) return `${JSON.stringify(recovered)}\n`;
    throw dataError(
      `Could not load ${label} (data file is damaged). Restore a backup and try again.`,
      err
    );
  }
}

function flushJsonStoresSync() {
  if (flushing || !dirty.size) return;
  flushing = true;
  try {
    while (dirty.size) {
      const [filePath, json] = dirty.entries().next().value;
      dirty.delete(filePath);
      try {
        persistFile(filePath, json);
      } catch (err) {
        dirty.set(filePath, json);
        if (err.status) throw err;
        throw persistError(err);
      }
    }
  } finally {
    flushing = false;
  }
}

function beginJsonWriteBatch() {
  httpBatch += 1;
}

function endJsonWriteBatch() {
  flushJsonStoresSync();
  httpBatch = Math.max(0, httpBatch - 1);
}

function readJsonArray(filePath, label) {
  let json = cache.get(filePath);
  if (json == null) {
    json = loadJsonText(filePath, label);
    cache.set(filePath, json);
  }
  if (!String(json).trim()) return [];
  return JSON.parse(json);
}

function writeJsonArray(filePath, value) {
  if (!Array.isArray(value)) {
    throw dataError("Internal error: refusing to save non-array data.");
  }
  const json = `${JSON.stringify(value)}\n`;
  cache.set(filePath, json);
  dirty.set(filePath, json);
  if (httpBatch === 0) flushJsonStoresSync();
}

const flushTimer = setInterval(() => {
  try {
    flushJsonStoresSync();
  } catch (err) {
    console.error("Could not flush workshop data:", err);
  }
}, 2000);
if (typeof flushTimer.unref === "function") flushTimer.unref();

function flushOnExit() {
  try {
    flushJsonStoresSync();
  } catch (err) {
    console.error("Could not flush workshop data on exit:", err);
  }
}

process.on("exit", flushOnExit);
process.on("SIGINT", () => {
  flushOnExit();
  process.exit(0);
});
process.on("SIGTERM", () => {
  flushOnExit();
  process.exit(0);
});

module.exports = {
  dataError,
  readJsonArray,
  writeJsonArray,
  flushJsonStoresSync,
  beginJsonWriteBatch,
  endJsonWriteBatch,
};
