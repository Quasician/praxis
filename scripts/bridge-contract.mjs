// The bridge contract is defined once, in Arete's code (arete/src/shared/bridgeContract.ts, in this repo since the two
// apps share it). Praxis keeps a byte-identical copy at src/domain/bridgeContract.ts. This fails when they differ, so a
// format change on one side can't go unnoticed. `npm run bridge:sync` (this with --write) takes Arete's version.
import fs from "fs";

const canonicalFile = "arete/src/shared/bridgeContract.ts";
const file = "src/domain/bridgeContract.ts";
if (!fs.existsSync(canonicalFile)) { console.error(`Couldn't find Arete's bridge contract at ${canonicalFile}. Run this from the repo's root.`); process.exit(1); }
const canonical = fs.readFileSync(canonicalFile, "utf8");
const ours = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
if (ours === canonical) { console.log("The bridge contract matches Arete's."); process.exit(0); }
if (process.argv.includes("--write")) { fs.writeFileSync(file, canonical); console.log("Took Arete's bridge contract. Run npm test to see what Praxis needs to change."); process.exit(0); }
console.error(`${file} differs from ${canonicalFile}. Don't edit it here: change Arete's, then run npm run bridge:sync.`);
process.exit(1);
