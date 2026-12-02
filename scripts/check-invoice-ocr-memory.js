#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const sharp = require("sharp");
const invoiceOcr = require("../data/invoice-ocr");

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function testShrink() {
  const large = await sharp({
    create: { width: 1800, height: 900, channels: 3, background: "#ccc" },
  })
    .jpeg()
    .toBuffer();
  const shrunk = await invoiceOcr.prepareInvoiceImage(sharp, large);
  const shrunkMeta = await sharp(shrunk).metadata();
  const shrunkLong = Math.max(shrunkMeta.width, shrunkMeta.height);
  assert.ok(shrunkLong <= invoiceOcr.OCR_MAX_EDGE, `large photo long side ${shrunkLong}`);
  assert.strictEqual(shrunkMeta.format, "jpeg");

  const small = await sharp({
    create: { width: 320, height: 200, channels: 3, background: "#fff" },
  })
    .jpeg()
    .toBuffer();
  const same = await invoiceOcr.prepareInvoiceImage(sharp, small);
  const sameMeta = await sharp(same).metadata();
  assert.ok(sameMeta.width <= 320, `small photo was enlarged to ${sameMeta.width}`);
  assert.ok(sameMeta.height <= 200, `small photo was enlarged to ${sameMeta.height}`);
}

async function testOneWorkerAtATime() {
  let active = 0;
  let maxActive = 0;
  let terminated = 0;
  const reader = invoiceOcr.createInvoiceOcr({
    loadTesseract() {
      return {
        PSM: { SINGLE_BLOCK: "6" },
        async createWorker() {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await delay(40);
          return {
            async setParameters() {},
            async recognize() {
              await delay(30);
              return { data: { text: "INV-100" } };
            },
            worker: {
              async terminate() {
                terminated += 1;
                active -= 1;
              },
            },
            async terminate() {},
          };
        },
      };
    },
    prepare: async (buf) => buf,
    log() {},
  });

  const [a, b] = await Promise.all([reader.recognize(Buffer.from("a")), reader.recognize(Buffer.from("b"))]);
  assert.strictEqual(a, "INV-100");
  assert.strictEqual(b, "INV-100");
  assert.strictEqual(maxActive, 1, "two invoice photos started two Tesseract workers");
  assert.strictEqual(terminated, 2, "a worker was left running after OCR");

  let failed = false;
  const failing = invoiceOcr.createInvoiceOcr({
    loadTesseract() {
      return {
        PSM: { SINGLE_BLOCK: "6" },
        async createWorker() {
          return {
            async setParameters() {},
            async recognize() {
              throw new Error("boom");
            },
            async terminate() {
              failed = true;
            },
          };
        },
      };
    },
    prepare: async (buf) => buf,
    log() {},
  });
  await assert.rejects(() => failing.recognize(Buffer.from("x")), (err) => err.code === "OCR_UNREADABLE");
  assert.strictEqual(failed, true, "worker was not terminated after a failed read");
}

function testWorkerCap() {
  function Recording(file, options) {
    this.file = file;
    this.options = options;
  }
  const mod = { Worker: Recording };
  const capped = invoiceOcr.installWorkerMemoryCap(mod);
  assert.strictEqual(mod.Worker.__deaneMemoryCap, true);
  assert.strictEqual(invoiceOcr.installWorkerMemoryCap(mod), capped);
  const worker = new mod.Worker("tesseract-worker.js", { workerData: { ok: true } });
  assert.strictEqual(worker.file, "tesseract-worker.js");
  assert.strictEqual(worker.options.workerData.ok, true);
  assert.strictEqual(worker.options.resourceLimits.maxOldGenerationSizeMb, invoiceOcr.WORKER_OLD_SPACE_MB);
  assert.ok(worker.options.resourceLimits.maxYoungGenerationSizeMb > 0);
}

function testDriveClientStaysOutOfWebProcess() {
  require("../data/drive-backup");
  const loaded = Object.keys(require.cache).some((key) => key.replace(/\\/g, "/").includes("/node_modules/googleapis/"));
  assert.strictEqual(loaded, false, "requiring the backup module loaded googleapis into this process");
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.strictEqual(server.includes('const Tesseract = require("tesseract.js")'), false);
  assert.ok(server.includes('return require("tesseract.js")'));
  assert.ok(!/^const pdfParseModule = require\("pdf-parse"\)/m.test(server));
  assert.ok(server.includes("runBackupIsolated"));
}

async function main() {
  await testShrink();
  await testOneWorkerAtATime();
  testWorkerCap();
  testDriveClientStaysOutOfWebProcess();
  console.log("invoice OCR memory checks passed");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
