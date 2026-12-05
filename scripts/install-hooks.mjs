// Runs on `npm ci` / `npm install` (the "prepare" script): points git at .githooks/, whose pre-push hook refuses
// a push carrying a key or token (scripts/secret-scan.mjs). Does nothing outside a git checkout.
import { spawnSync } from "child_process";

const inRepo = spawnSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" });
if (inRepo.status === 0) spawnSync("git", ["config", "core.hooksPath", ".githooks"], { stdio: "ignore" });
