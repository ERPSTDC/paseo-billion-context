import { build } from "esbuild";
import { readFile } from "node:fs/promises";

const manifest = JSON.parse(await readFile("paseo-plugin.json", "utf8"));
const pkg = JSON.parse(await readFile("package.json", "utf8"));
if (!manifest.name || !manifest.translations?.["zh-CN"]?.description || manifest.id !== pkg.name) {
  throw new Error("Invalid Paseo manifest");
}
// Paseo installs and bundles the TypeScript sources. Compile both entry points
// independently here so server-only imports cannot slip into the client.
for (const client of [false, true]) {
  await build({
    entryPoints: [client ? "index.client.tsx" : "index.server.ts"],
    outdir: "dist",
    bundle: true,
    platform: client ? "browser" : "node",
    format: "esm",
    external: ["@getpaseo/plugin", "react", "react-native", "zod"],
    target: client ? "es2022" : "node22",
    jsx: "automatic",
    logLevel: "info",
  });
}
