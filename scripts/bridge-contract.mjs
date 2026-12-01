// The bridge contract is defined once, in Arete (src/shared/bridgeContract.ts). Praxis keeps a byte-identical copy at
// src/domain/bridgeContract.ts. This checks the copy against Arete's main branch and fails when they differ, so a
// format change on one side can't go unnoticed. `npm run bridge:sync` (this with --write) takes Arete's version.
// BRIDGE_REF picks another Arete branch or commit, for trying a contract change before it's merged there.
import fs from "fs";

const ref = process.env.BRIDGE_REF || "main";
const url = `https://raw.githubusercontent.com/Quasician/arete/${ref}/src/shared/bridgeContract.ts`;
const file = "src/domain/bridgeContract.ts";
const res = await fetch(url);
if (!res.ok) { console.error(`Couldn't fetch Arete's bridge contract (${res.status}) from ${url}`); process.exit(1); }
const canonical = await res.text();
const ours = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
if (ours === canonical) { console.log(`The bridge contract matches Arete's (${ref}).`); process.exit(0); }
if (process.argv.includes("--write")) { fs.writeFileSync(file, canonical); console.log(`Took Arete's bridge contract (${ref}). Run npm test to see what Praxis needs to change.`); process.exit(0); }
console.error(`${file} differs from Arete's ${ref}. Don't edit it here: change it in Arete, then run npm run bridge:sync.`);
process.exit(1);
