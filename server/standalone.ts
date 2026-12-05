// Run Praxis's server on its own (development and tests): `npm run serve`.
// The desktop app doesn't use this file; it starts the same server internally.
import path from "path";
import { createPraxisServer } from "./app";

const port = Number(process.env.PORT) || 4321;
const dataDir = process.env.PRAXIS_DATA_DIR || process.cwd();
const staticDir = path.join(__dirname, "..", "renderer");

// 5.16: errors nobody caught go to errors.log in the data folder, as in the desktop app.
// The combined app's engine runs here too when PRAXIS_COMBINED is set; with no key vault, it refuses keys.
const server = createPraxisServer({ dataDir, staticDir, arete: { wasmFile: path.join(__dirname, "sql-wasm.wasm") } });
process.on("uncaughtException", (e) => { console.error(e); server.errors.recordError("server", e); process.exit(1); });
process.on("unhandledRejection", (e) => { console.error(e); server.errors.recordError("rejection", e); });

server
  .listen(port, process.env.PORT ? 0 : 10)
  .then((p) => console.log(`\n  Praxis is running at http://localhost:${p}\n  Data folder: ${dataDir}\n`))
  .catch((e) => { console.error(e); process.exit(1); });
