"use strict";

/**
 * Supplier-invoice OCR for a 512MB Render instance.
 * Phone photos are shrunk (never enlarged) and only one Tesseract
 * worker is allowed at a time. The worker is always terminated.
 */

const fs = require("fs");
const os = require("os");
const path = require("path");

const OCR_MAX_EDGE = 1600;
const OCR_TIMEOUT_MS = 90 * 1000;
const OCR_INPUT_PIXELS = 48_000_000;
const WORKER_OLD_SPACE_MB = 160;
const WORKER_YOUNG_SPACE_MB = 48;

function ocrTempDir() {
  const dir = path.join(os.tmpdir(), "deane-invoice-ocr");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function sweepOcrTemp(maxAgeMs = 15 * 60 * 1000) {
  const dir = ocrTempDir();
  const cutoff = Date.now() - maxAgeMs;
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return;
  }
  for (const name of names) {
    const full = path.join(dir, name);
    try {
      const st = fs.statSync(full);
      if (st.isFile() && st.mtimeMs < cutoff) fs.unlinkSync(full);
    } catch {
      /* already gone */
    }
  }
}

/** Wrap worker_threads.Worker so a Tesseract thread cannot grow until Render kills the process. */
function capWorkerConstructor(Original) {
  function CappedWorker(filename, options = {}) {
    const resourceLimits = {
      maxOldGenerationSizeMb: WORKER_OLD_SPACE_MB,
      maxYoungGenerationSizeMb: WORKER_YOUNG_SPACE_MB,
      stackSizeMb: 4,
      ...(options.resourceLimits || {}),
    };
    return new Original(filename, { ...options, resourceLimits });
  }
  Object.setPrototypeOf(CappedWorker, Original);
  CappedWorker.prototype = Original.prototype;
  CappedWorker.__deaneMemoryCap = true;
  return CappedWorker;
}

function installWorkerMemoryCap(workerThreads = require("worker_threads")) {
  if (workerThreads.Worker && workerThreads.Worker.__deaneMemoryCap) return workerThreads.Worker;
  const Capped = capWorkerConstructor(workerThreads.Worker);
  workerThreads.Worker = Capped;
  return Capped;
}

/**
 * Shrink a phone photo before Tesseract. A 3600px image plus the worker
 * is enough to cross the starter memory limit.
 */
async function prepareInvoiceImage(sharp, buffer) {
  if (!buffer?.length) return Buffer.alloc(0);
  if (!sharp) {
    if (buffer.length > 1_500_000) {
      const error = new Error("Invoice photo is too large to read. Take a closer photo or upload a PDF.");
      error.code = "OCR_UNREADABLE";
      throw error;
    }
    return buffer;
  }
  try {
    const options = { failOn: "none", limitInputPixels: OCR_INPUT_PIXELS };
    const meta = await sharp(buffer, options).rotate().metadata();
    const longSide = Math.max(Number(meta.width) || 0, Number(meta.height) || 0);
    let pipeline = sharp(buffer, options).rotate().grayscale().normalize();
    if (longSide > OCR_MAX_EDGE) {
      pipeline = pipeline.resize({
        width: OCR_MAX_EDGE,
        height: OCR_MAX_EDGE,
        fit: "inside",
        withoutEnlargement: true,
      });
    }
    return await pipeline.jpeg({ quality: 72 }).toBuffer();
  } catch (err) {
    const error = new Error(
      buffer.length > 1_500_000
        ? "Invoice photo is too large to read. Take a closer photo or upload a PDF."
        : `Invoice photo could not be read: ${err.message}`
    );
    error.code = "OCR_UNREADABLE";
    throw error;
  }
}

async function destroyWorker(workerApi, createPromise) {
  let api = workerApi;
  if (!api && createPromise) {
    try {
      api = await createPromise;
    } catch {
      return;
    }
  }
  if (!api) return;
  const thread = api.worker;
  // tesseract.js terminate() does not wait for the thread to exit.
  if (thread && thread !== api && typeof thread.terminate === "function") {
    try {
      await thread.terminate();
    } catch {
      /* thread already gone */
    }
    return;
  }
  try {
    if (typeof api.terminate === "function") await api.terminate();
  } catch {
    /* already stopped */
  }
}

function createInvoiceOcr({
  loadTesseract,
  prepare,
  timeoutMs = OCR_TIMEOUT_MS,
  rss = () => process.memoryUsage().rss,
  log = () => {},
} = {}) {
  if (typeof loadTesseract !== "function") {
    throw new Error("createInvoiceOcr requires loadTesseract");
  }
  const prepareImage = prepare || ((buf) => Promise.resolve(buf));
  let chain = Promise.resolve();

  function run(task) {
    const job = chain.then(task, task);
    chain = job.then(
      () => {},
      () => {}
    );
    return job;
  }

  function recognize(buffer) {
    return run(async () => {
      const before = rss();
      let workerApi = null;
      let createPromise = null;
      let timer = null;
      try {
        const prepared = await prepareImage(buffer);
        const Tesseract = loadTesseract();
        const cachePath = path.join(os.tmpdir(), "deane-tesseract");
        fs.mkdirSync(cachePath, { recursive: true });
        const deadline = Date.now() + timeoutMs;
        const raceTimeout = (promise) => {
          const left = Math.max(1, deadline - Date.now());
          const timeout = new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error(`no text after ${Math.round(timeoutMs / 1000)}s`)),
              left
            );
          });
          return Promise.race([promise, timeout]).finally(() => {
            clearTimeout(timer);
            timer = null;
          });
        };
        createPromise = Tesseract.createWorker("eng", 1, {
          logger: () => {},
          errorHandler: (err) => log(`Invoice OCR worker: ${err?.message || err}`),
          cachePath,
        });
        createPromise.catch(() => {});
        workerApi = await raceTimeout(createPromise);
        await workerApi.setParameters({
          tessedit_pageseg_mode: Tesseract.PSM.SINGLE_BLOCK,
          preserve_interword_spaces: "1",
        });
        const recognition = workerApi.recognize(prepared);
        recognition.catch(() => {});
        const result = await raceTimeout(recognition);
        return String(result?.data?.text || "").trim();
      } catch (err) {
        if (err && err.code === "OCR_UNREADABLE") throw err;
        const unreadable = new Error(`Invoice photo could not be read: ${err?.message || err}`);
        unreadable.code = "OCR_UNREADABLE";
        throw unreadable;
      } finally {
        if (timer) clearTimeout(timer);
        await destroyWorker(workerApi, workerApi ? null : createPromise);
        log(`Invoice OCR rss ${Math.round(before / 1048576)}MB -> ${Math.round(rss() / 1048576)}MB`);
      }
    });
  }

  return { recognize, run };
}

module.exports = {
  OCR_MAX_EDGE,
  OCR_TIMEOUT_MS,
  WORKER_OLD_SPACE_MB,
  ocrTempDir,
  sweepOcrTemp,
  capWorkerConstructor,
  installWorkerMemoryCap,
  prepareInvoiceImage,
  createInvoiceOcr,
};
