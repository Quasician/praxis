// The bridge contract's canonical copy is src/shared/bridgeContract.ts here; Praxis keeps a byte-identical copy at
// src/domain/bridgeContract.ts in the repo's root, and `npm run bridge:check` there fails when the two differ. This only
// warns: a contract change here needs `npm run bridge:sync` at the root, in the same pull request.
import fs from 'node:fs'

const PRAXIS = '../src/domain/bridgeContract.ts'
const ours = fs.readFileSync('src/shared/bridgeContract.ts', 'utf8')
if (!fs.existsSync(PRAXIS)) console.log("::warning::Praxis's copy of the bridge contract wasn't found beside this folder.")
else if (fs.readFileSync(PRAXIS, 'utf8') !== ours)
  console.log("::warning::The bridge contract differs from Praxis's copy. Run `npm run bridge:sync` at the repo's root.")
else console.log('The bridge contract matches the copy in Praxis.')
