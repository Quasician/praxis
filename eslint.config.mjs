// Lint turns rules from CLAUDE.md into errors. It is deliberately short: no style rules, only the ones that catch
// real bugs (unawaited promises, unchecked `any`) and keep src/domain and arete/src/shared pure, which is what keeps
// the property tests and the Lean proofs about them meaningful.
import { builtinModules } from "node:module";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

// Anything that does I/O or belongs to the UI. src/domain may import only src/domain and the plain helpers in src/lib.
const notPure = [
  ...builtinModules.flatMap((m) => [m, `${m}/*`]),
  "node:*",
  "electron", "electron-updater",
  "react", "react-dom", "react/*", "react-dom/*", "@tanstack/*", "zustand", "zustand/*", "@dnd-kit/*",
  "**/server/**", "**/electron/**", "**/components/**", "**/data/**", "**/state/**", "**/livingsky/**", "**/canvas/**",
  "**/lib/api",
];

// Arete's rules (arete/src/shared) may import only arete/src/shared: no engine, database, charts or UI.
const notPureArete = [
  ...builtinModules.flatMap((m) => [m, `${m}/*`]),
  "node:*",
  "electron", "electron/*", "electron-updater",
  "react", "react-dom", "react/*", "react-dom/*", "@tanstack/*", "zustand", "zustand/*", "echarts", "echarts/*",
  "drizzle-orm", "drizzle-orm/*", "sql.js", "fflate",
  "**/main/**", "**/renderer/**",
];

export default tseslint.config(
  { ignores: [".stryker-tmp/**", "reports/**", "dist/**", "release/**", "native-build/**", "lean/**", "node_modules/**", "**/*.js", "**/*.mjs", "**/*.cjs"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    plugins: { "@typescript-eslint": tseslint.plugin },
    rules: {
      "@typescript-eslint/no-floating-promises": ["error", {
        allowForKnownSafeCalls: [{ from: "package", package: "node:test", name: ["test", "it", "describe", "suite"] }],
      }],
      // React event handlers may be async (attributes); a promise passed anywhere else that ignores it is an error.
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: true }],
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // The server and Arete's engine are where untyped JSON (Todoist, Claude, Hevy, Garmin, Withings, files) comes in: an `any` must not spread from there.
    files: ["server/**/*.ts", "arete/src/main/**/*.ts"],
    rules: { "@typescript-eslint/no-unsafe-assignment": "error" },
  },
  {
    files: ["src/**/*.ts", "src/**/*.tsx", "arete/src/renderer/**/*.ts", "arete/src/renderer/**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    // Pure logic, no I/O, no React (CLAUDE.md).
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: notPure, message: "src/domain is pure logic: no I/O, no React, no server. Pass data in instead." }],
      }],
    },
  },
  {
    // Arete's pure rules, the same way.
    files: ["arete/src/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: notPureArete, message: "arete/src/shared is pure logic: no I/O, no engine, no UI. Pass data in instead." }],
      }],
    },
  },
);
