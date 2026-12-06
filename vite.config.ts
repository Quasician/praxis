import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import pkg from "./package.json" with { type: "json" };

// The renderer (React UI). In development, API calls go to the local Praxis server.
export default defineConfig({
  plugins: [react()],
  // Arete's screens (Progress in the combined app) import its pure rules as @shared/…, as they do in Arete.
  resolve: { alias: { "@shared": path.resolve("arete/src/shared") }, dedupe: ["react", "react-dom", "@tanstack/react-query", "zustand", "echarts", "zrender"] },
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  base: "./",
  publicDir: "public_static",
  build: { outDir: "dist/renderer", emptyOutDir: true, sourcemap: true },
  server: { port: 5173, proxy: { "/api": { target: "http://127.0.0.1:4321", headers: { host: "localhost:4321" } } } },
});
