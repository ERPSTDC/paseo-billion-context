import assert from "node:assert/strict";
import test from "node:test";
import { macProxy, resolveUpstream } from "../server/upstream.ts";

const auto = { upstreamMode: "auto" as const, target: "https://api.example.org", upstreamProxy: "" };
const env = { HTTPS_PROXY: "http://https.example.com:3128", http_proxy: "http://http.example.com" };

test("automatic proxy precedence and plain HTTP fallback", async () => {
  const system = async () => "http://system.example.com/";
  assert.deepEqual(await resolveUpstream(auto, env, system), {
    source: "environment", url: "http://https.example.com:3128/",
  });
  assert.deepEqual(await resolveUpstream(auto, { ...env, HTTPS_PROXY: "socks5://unsupported" }, system), {
    source: "environment", url: "http://http.example.com/",
  });
  assert.deepEqual(await resolveUpstream(auto, { ...env, BILI_UPSTREAM_PROXY: "example.net:3128" }, system), {
    source: "environment", url: "http://example.net:3128/",
  });
  assert.deepEqual(await resolveUpstream(auto, {}, system), { source: "system", url: "http://system.example.com/" });
  assert.deepEqual(await resolveUpstream(auto, {}, async () => undefined), { source: "direct" });
});

test("automatic mode respects host, port and suffix exclusions in either case", async () => {
  for (const no_proxy of ["*", "service,.example.org", "api.example.org:443", "*.example.org"]) {
    assert.deepEqual(await resolveUpstream(auto, { ...env, NO_PROXY: "localhost", no_proxy }), { source: "direct" });
  }
  for (const NO_PROXY of ["api.example.org:8080", ".ample.org", "other.example.org"]) {
    assert.equal((await resolveUpstream(auto, { ...env, NO_PROXY })).source, "environment");
  }
});

test("direct and manual bypass discovery, invalid proxy values never appear in errors", async () => {
  const inherited = { ...env, BILI_UPSTREAM_PROXY: "http://legacy.example.com" };
  assert.deepEqual(await resolveUpstream({ ...auto, upstreamMode: "direct" }, inherited), { source: "direct" });
  const manual = { ...auto, upstreamMode: "manual" as const, upstreamProxy: "https://manual.example.com" };
  assert.deepEqual(await resolveUpstream(manual, inherited), { source: "manual", url: "https://manual.example.com/" });
  await assert.rejects(resolveUpstream({ ...manual, upstreamProxy: "socks://secret.example.com" }),
    { message: "Invalid upstream proxy" });
});

test("macOS prefers the HTTPS CONNECT service, skips disabled and malformed entries", () => {
  const http = "  HTTPProxy : office.example.com\n  HTTPPort : 3128\n  HTTPEnable : 1";
  const https = "\n  HTTPSProxy : localhost\n  HTTPSPort : 8080\n  HTTPSEnable : ";
  assert.equal(macProxy(http + https + "1"), "http://localhost:8080/");
  assert.equal(macProxy(http + https + "0"), "http://office.example.com:3128/");
  assert.equal(macProxy((https + "1").replace("localhost", "::1")), "http://[::1]:8080/");
  assert.equal(macProxy((https + "1").replace("8080", "65536")), undefined);
  assert.equal(macProxy("  ProxyAutoConfigEnable : 1"), undefined);
});
