import assert from "node:assert/strict";
import { createServer, type RequestListener } from "node:http";
import test, { type TestContext } from "node:test";
import { health, probeHealth, readInFlight, readMetrics } from "../server/metrics.ts";

const info = { ok: true, version: "test", pid: process.pid, instanceId: "fixture" };
const privateText = "private fixture detail";

async function serve(t: TestContext, handler: RequestListener) {
  const server = createServer(handler);
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const close = () => new Promise<void>((resolve) => {
    server.close(() => resolve());
    server.closeAllConnections();
  });
  t.after(() => server.listening ? close() : undefined);
  const address = server.address();
  assert.ok(address && typeof address === "object");
  return { url: "http://127.0.0.1:" + address.port, close };
}

test("health keeps only the identity, status distinguishes explicit zero from unknown activity", async (t) => {
  const queries: string[] = [];
  let status: unknown = { inFlight: 7, extra: privateText };
  const { url } = await serve(t, (req, res) => {
    queries.push(req.method + " " + req.url);
    res.end(JSON.stringify(req.url === "/__bili/health" ? { ...info, extra: privateText } : status));
  });
  assert.deepEqual(await probeHealth(url, 1000), info);
  assert.deepEqual(await health(url), info);
  assert.equal(await readInFlight(url, 1000), 7);
  assert.deepEqual(queries, ["GET /__bili/health", "GET /__bili/health", "GET /__bili/status"]);
  status = { inFlight: 0 };
  assert.equal(await readInFlight(url, 1000), 0);
  const invalidCounts = [null, "0", -1, 0.5, false].map(inFlight => ({ inFlight }));
  for (const value of [{}, null, { stats: { inFlight: 0 } }, ...invalidCounts]) {
    status = value;
    assert.equal(await readInFlight(url, 1000), null);
  }
});

test("probe failures are classified without returning URLs, bodies or system errors", async (t) => {
  let code = 200;
  let body = "";
  let hits = 0;
  const { url, close } = await serve(t, (req, res) => {
    hits++;
    if (code === 0) return req.socket.destroy();
    res.writeHead(code, { location: "/redirect" }).end(body);
  });
  for (const value of [privateText, JSON.stringify({ ok: true, detail: privateText }),
    JSON.stringify({ ...info, pid: -1 }), JSON.stringify({ ...info, extra: "a".repeat(65536) })]) {
    body = value;
    assert.deepEqual(await probeHealth(url, 1000), { ok: false, kind: "invalid" });
  }
  body = JSON.stringify({ ok: false, starting: true, detail: privateText });
  assert.deepEqual(await probeHealth(url, 1000), { ok: false, kind: "starting" });
  code = 503;
  assert.deepEqual(await probeHealth(url, 1000), { ok: false, kind: "starting" });
  assert.equal(await health(url), null);
  assert.equal(await readInFlight(url, 1000), null);
  code = 302;
  const before = hits;
  assert.deepEqual(await probeHealth(url, 1000), { ok: false, kind: "invalid" });
  assert.equal(hits, before + 1);
  code = 0;
  assert.deepEqual(await probeHealth(url, 1000), { ok: false, kind: "network" });
  await close();
  assert.deepEqual(await probeHealth(url, 1000), { ok: false, kind: "refused" });
  assert.equal(await readInFlight(url, 1000), null);
});

test("cancellation and timeouts interrupt partial bodies and release sockets", { timeout: 4000 }, async (t) => {
  const received = Promise.withResolvers<void>();
  const closed = Promise.withResolvers<void>();
  let count = 0;
  let released = 0;
  const { url } = await serve(t, (_, res) => {
    res.once("close", () => { if (++released === 4) closed.resolve(); });
    res.write('{"ok":true,');
    if (++count === 2) received.resolve();
  });
  const controller = new AbortController();
  const probe = probeHealth(url, 10_000, controller.signal);
  const activity = readInFlight(url, 10_000, controller.signal);
  await received.promise;
  controller.abort(new Error(privateText));
  assert.deepEqual(await probe, { ok: false, kind: "aborted" });
  assert.equal(await activity, null);
  assert.deepEqual(await probeHealth(url, 1000, controller.signal), { ok: false, kind: "aborted" });
  assert.equal(await readInFlight(url, 1000, controller.signal), null);
  assert.deepEqual(await probeHealth(url, 100), { ok: false, kind: "timeout" });
  assert.equal(await readInFlight(url, 100), null);
  await closed.promise;
  assert.equal(count, 4);
});

test("the metrics RPC and default health read have bounded deadlines even after headers", { timeout: 4000 }, async (t) => {
  const { url } = await serve(t, (_, res) => { res.write("{"); });
  const [metrics, result] = await Promise.all([readMetrics(url), health(url)]);
  assert.equal(result, null);
  assert.equal(metrics.error, "bili health check failed");
});

test("real 1/3/5/10 second delays respect caller deadlines and allow subsequent probes", { timeout: 16_000 }, async (t) => {
  await Promise.all([1000, 3000, 5000, 10_000].map(async (ms) => {
    let delayed = true;
    const { url } = await serve(t, (_, res) => {
      const send = () => res.end(JSON.stringify(info));
      if (!delayed) return send();
      const timer = setTimeout(send, ms);
      res.once("close", () => clearTimeout(timer));
    });
    const start = performance.now();
    const [short, legacy, probe] = await Promise.all([
      probeHealth(url, 150),
      health(url, ms === 1000 ? undefined : AbortSignal.timeout(ms + 3000)),
      probeHealth(url, ms + 3000),
    ]);
    assert.deepEqual(short, { ok: false, kind: "timeout" });
    assert.deepEqual(legacy, info);
    assert.deepEqual(probe, info);
    assert.ok(performance.now() - start >= ms - 10);
    delayed = false;
    assert.deepEqual(await probeHealth(url, 1000), info);
  }));
});
