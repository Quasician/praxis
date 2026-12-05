// The bridge contract's canonical copy is src/shared/bridgeContract.ts here; Praxis keeps a byte-identical copy at
// src/domain/bridgeContract.ts and its CI fails when the two differ. This only warns (it never fails Arete's CI): a
// contract change here needs `npm run bridge:sync` in Praxis afterwards, and this is the reminder.
import fs from 'node:fs'

const PRAXIS = 'https://raw.githubusercontent.com/Quasician/praxis/main/src/domain/bridgeContract.ts'
const ours = fs.readFileSync('src/shared/bridgeContract.ts', 'utf8')
try {
  const res = await fetch(PRAXIS)
  if (res.status === 404) console.log("::warning::Praxis has no copy of the bridge contract on main yet.")
  else if (!res.ok) console.log(`::warning::Couldn't fetch Praxis's bridge contract (${res.status}).`)
  else if ((await res.text()) !== ours)
    console.log("::warning::The bridge contract differs from Praxis's copy on main. Once this is merged, run `npm run bridge:sync` in Praxis and open a PR there.")
  else console.log('The bridge contract matches the copy in Praxis.')
} catch (err) {
  console.log(`::warning::Couldn't fetch Praxis's bridge contract: ${err.message}`)
}
