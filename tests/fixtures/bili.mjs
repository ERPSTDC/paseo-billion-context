#!/usr/bin/env node
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";

const option = (flag) => process.argv[process.argv.indexOf(flag) + 1];
assert.equal(process.argv[2], "start");
assert.equal(option("--host"), "127.0.0.1");
assert.ok(process.argv.includes("--no-auto-update"));
assert.equal(process.env.BILI_STRICT_PORT, "1");
assert.equal(process.env.BILI_PARENT_PID, String(process.ppid));

if (process.env.PBC_TEST_STALLED_CHILD) {
  // Simulate a launch that never binds its port and ignores graceful shutdown.
  process.on("SIGTERM", () => {});
  writeFileSync(process.env.PBC_TEST_STALLED_CHILD, String(process.pid));
  setInterval(() => {}, 60_000);
} else {
  serve();
}

function serve() {
  const instanceId = randomUUID();
  createServer((req, res) => {
    if (req.url === "/__bili/status") return res.end(JSON.stringify({ inFlight: 0 }));
    const env = process.env;
    res.end(JSON.stringify({
      ok: true, version: "test", instanceId, pid: process.pid,
      direct: env.BILI_UPSTREAM_PROXY_MODE === "direct" && !env.BILI_UPSTREAM_PROXY,
      windows: env.BILI_LAUNCHER_MODEL_WINDOWS, outputs: env.BILI_LAUNCHER_MODEL_MAX_OUTPUTS,
    }));
  }).listen(Number(option("--port")), option("--host"));
}
