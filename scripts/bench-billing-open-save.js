/**
 * Rough timing for tax invoice open/save hot paths with a medium-sized data set.
 * Usage: node scripts/bench-billing-open-save.js
 */
"use strict";

const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { randomUUID } = require("node:crypto");

const ROOT = path.join(__dirname, "..");
const ADMIN_PIN = "bench-pin-invoice-speed";
const PORT = 5201;
const BASE = `http://127.0.0.1:${PORT}`;

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function api(cookie, method, urlPath, body) {
  const res = await fetch(`${BASE}${urlPath}`, {
    method,
    headers: {
      ...(cookie ? { Cookie: cookie } : {}),
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(`${method} ${urlPath} → ${res.status}: ${data?.error || text}`);
  }
  return data;
}

function timed(label, fn) {
  return async () => {
    const start = Date.now();
    const value = await fn();
    const ms = Date.now() - start;
    console.log(`  ${label}: ${ms}ms`);
    return { ms, value };
  };
}

async function main() {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "deane-billing-bench-"));
  const customers = [];
  for (let i = 0; i < 250; i += 1) {
    const id = randomUUID();
    customers.push({
      id,
      firstName: `Cust${i}`,
      lastName: "Bench",
      customerName: `Cust${i} Bench`,
      customerEmail: `cust${i}@example.com`,
      customerPhone: "0210000000",
      customerSeq: i + 1,
      dailySeq: i + 1,
      vehicles: [
        {
          id: randomUUID(),
          registration: `ABC${String(i).padStart(3, "0")}`,
          vehicle: "Toyota Corolla",
          wofExpiry: "",
        },
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });
  }
  fs.writeFileSync(path.join(dataDir, "customers.json"), `${JSON.stringify(customers, null, 2)}\n`);
  fs.writeFileSync(path.join(dataDir, "billing.json"), "[]\n");
  fs.writeFileSync(path.join(dataDir, "jobs.json"), "[]\n");
  fs.writeFileSync(path.join(dataDir, "reports.json"), "[]\n");
  fs.writeFileSync(path.join(dataDir, "inventory.json"), "[]\n");
  fs.writeFileSync(path.join(dataDir, "inventory-movements.json"), "[]\n");

  const child = spawn(process.execPath, ["server.js"], {
    cwd: ROOT,
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR: dataDir,
      ADMIN_PIN,
      NODE_ENV: "test",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let ready = false;
  for (let i = 0; i < 40; i += 1) {
    if (child.exitCode != null) throw new Error("server exited early");
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) {
        ready = true;
        break;
      }
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  if (!ready) {
    child.kill("SIGTERM");
    throw new Error("server did not become ready");
  }

  try {
    const loginRes = await fetch(`${BASE}/api/admin/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: ADMIN_PIN }),
    });
    const cookie = String(loginRes.headers.getSetCookie?.()?.[0] || loginRes.headers.get("set-cookie") || "")
      .split(";")[0];
    if (!cookie) throw new Error("login failed");

    console.log("Warm-up / cold paths with 250 customers:");
    await timed("GET /api/customers (cold)", () => api(cookie, "GET", "/api/customers"))();
    await timed("GET /api/customers (cached)", () => api(cookie, "GET", "/api/customers"))();

    const cust = customers[0];
    const vehicle = cust.vehicles[0];
    const created = await timed("POST /api/billing create invoice", () =>
      api(cookie, "POST", "/api/billing", {
        preset: "custom_invoice",
        customerId: cust.id,
        vehicleId: vehicle.id,
        customerName: cust.customerName,
        customerEmail: cust.customerEmail,
        customerPhone: cust.customerPhone,
        registration: vehicle.registration,
        vehicle: vehicle.vehicle,
        lines: [{ description: "Labour", qty: 1, unitPriceIncl: 100, gstInclUnit: 0 }],
      })
    )();

    const id = created.value.id;
    await timed("GET /api/billing/:id open", () => api(cookie, "GET", `/api/billing/${id}`))();
    await timed("PUT payment-only save", () =>
      api(cookie, "PUT", `/api/billing/${id}`, {
        customerId: cust.id,
        vehicleId: vehicle.id,
        customerName: cust.customerName,
        customerEmail: cust.customerEmail,
        customerPhone: cust.customerPhone,
        registration: vehicle.registration,
        vehicle: vehicle.vehicle,
        lines: created.value.lines,
        payments: [{ id: randomUUID(), amount: 20, paidAt: "2026-12-18", note: "Cash" }],
        notes: created.value.notes || "",
      })
    )();
    await timed("PUT payment-only save (2nd)", () =>
      api(cookie, "PUT", `/api/billing/${id}`, {
        customerId: cust.id,
        vehicleId: vehicle.id,
        customerName: cust.customerName,
        customerEmail: cust.customerEmail,
        customerPhone: cust.customerPhone,
        registration: vehicle.registration,
        vehicle: vehicle.vehicle,
        lines: created.value.lines,
        payments: [
          { id: randomUUID(), amount: 20, paidAt: "2026-12-18", note: "Cash" },
          { id: randomUUID(), amount: 10, paidAt: "2026-12-18", note: "Cash" },
        ],
        notes: created.value.notes || "",
      })
    )();
  } finally {
    child.kill("SIGTERM");
    await sleep(300);
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
