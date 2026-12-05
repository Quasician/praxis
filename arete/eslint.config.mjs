// Lint turns rules from CLAUDE.md into errors. It is deliberately short: no style rules, only the ones that catch
// real bugs (unawaited promises, unchecked `any`) and keep src/shared pure, which is what keeps the property tests
// and the Lean proofs about it meaningful.
import { builtinModules } from "node:module";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";

// Anything that does I/O or belongs to the main process or the UI. src/shared may import only src/shared.
const notPure = [
  ...builtinModules.flatMap((m) => [m, `${m}/*`]),
  "node:*",
  "electron", "electron/*", "electron-updater",
  "react", "react-dom", "react/*", "react-dom/*", "@tanstack/*", "zustand", "zustand/*", "echarts", "echarts/*",
  "drizzle-orm", "drizzle-orm/*", "sql.js", "fflate",
  "**/main/**", "**/preload/**", "**/renderer/**", "@renderer/*",
];

export default tseslint.config(
  { ignores: [".stryker-tmp/**", "reports/**", "out/**", "dist/**", "release/**", "lean/**", "node_modules/**", "**/*.js", "**/*.mjs", "**/*.cjs"] },
  {
    files: ["**/*.ts", "**/*.tsx"],
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: { project: ["./tsconfig.node.json", "./tsconfig.web.json"], tsconfigRootDir: import.meta.dirname },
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
    // The main process is where untyped JSON (Hevy, Garmin, Withings, Todoist, files, IPC) comes in:
    // an `any` must not spread from there.
    files: ["src/main/**/*.ts"],
    rules: { "@typescript-eslint/no-unsafe-assignment": "error" },
  },
  {
    files: ["src/renderer/**/*.ts", "src/renderer/**/*.tsx"],
    plugins: { "react-hooks": reactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    // Pure logic, no Electron, no I/O (CLAUDE.md).
    files: ["src/shared/**/*.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{ group: notPure, message: "src/shared is pure logic: no Electron, no I/O, no UI. Pass data in instead." }],
      }],
    },
  },
);
