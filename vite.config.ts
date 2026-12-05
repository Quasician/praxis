import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import pkg from "./package.json" with { type: "json" };
import { scopeAreteCss } from "./src/lib/scopeCss";

// Arete's stylesheet, scoped to its screens inside Progress (src/lib/scopeCss.ts).
const ARETE_CSS = path.resolve("arete/src/renderer/src/styles.css");

function areteCss(): Plugin {
  return {
    name: "praxis-arete-css",
    enforce: "pre",
    transform(code, id) {
      return path.resolve(id.split("?")[0] ?? "") === ARETE_CSS ? { code: scopeAreteCss(code), map: null } : null;
    },
  };
}

// The renderer (React UI). In development, API calls go to the local Praxis server.
export default defineConfig({
  plugins: [areteCss(), react()],
  // Arete's screens (Progress in the combined app) import its pure rules as @shared/…, as they do in Arete.
  // Their packages come from the root (one React, one query library), whether or not arete/node_modules is there.
  resolve: { alias: { "@shared": path.resolve("arete/src/shared") }, dedupe: ["react", "react-dom", "@tanstack/react-query", "zustand", "echarts", "zrender"] },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  base: "./",
  publicDir: "public_static",
  build: { outDir: "dist/renderer", emptyOutDir: true, sourcemap: true },
  server: { port: 5173, proxy: { "/api": { target: "http://127.0.0.1:4321", headers: { host: "localhost:4321" } } } },
});
