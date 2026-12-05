// Bundles tests/*.test.ts with esbuild (the same tool the build uses) into one .mjs file each, ready for `node --test`.
// Used by `npm test` (scripts/test.mjs) and by mutation testing (stryker.config.mjs), which bundles the mutated copy.
import { build } from "esbuild";
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

/** Bundles the test files whose names contain any of `only` (all when empty) into `out`; returns the bundled paths. */
export async function bundleTests(out, only = []) {
  fs.rmSync(out, { recursive: true, force: true });
  const entries = fs.readdirSync("tests").filter((f) => f.endsWith(".test.ts") && (!only.length || only.some((w) => f.includes(w)))).map((f) => path.join("tests", f));
  if (!entries.length) return [];
  await build({ entryPoints: entries, outdir: out, bundle: true, platform: "node", format: "esm", target: "node20", outExtension: { ".js": ".mjs" }, logLevel: "warning",
    // The version the app build bakes in (vite.config.ts), so tests can import modules that show it.
    define: { __APP_VERSION__: JSON.stringify(JSON.parse(fs.readFileSync("package.json", "utf8")).version) },
    // Bundled CommonJS packages (sql.js, under Arete's engine) still use require() and __dirname: give them both.
    banner: { js: ['import { createRequire as __praxisRequire } from "module";', 'import { fileURLToPath as __praxisPath } from "url";',
      "const require = __praxisRequire(import.meta.url);", "const __filename = __praxisPath(import.meta.url);",
      'const __dirname = __praxisPath(new URL(".", import.meta.url));'].join(" ") } });
  return fs.readdirSync(out).map((f) => path.join(out, f));
}

// `node scripts/bundle-tests.mjs <out>`: bundle every test file (mutation testing's build step).
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await bundleTests(process.argv[2] ?? "dist-tests");
}
