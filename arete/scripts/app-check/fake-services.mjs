// Stand-ins for Hevy and Garmin for the release checks: the same paths and shapes Arete reads (src/main/sync/,
// src/main/importers/garminApi.ts), answered from made-up data. Nothing here is anyone's real data.
//
// Hevy: four weeks of upper-body sessions, the last one two days ago with every set at the top of its range, and one
// routine with the two exercises in it. Garmin: four weeks of 7 h 30 nights, then a short one last night with HRV low,
// so recovery holds the step up the bench press has earned.
import http from 'node:http'

const DAY = 864e5
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
/** Local midnight of the day `n` days before `now`, plus `hours`. */
const daysAgo = (now, n, hours = 0) => {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() - n)
  return new Date(+d + hours * 3600e3)
}

export const BENCH = { title: 'Bench Press (Dumbbell)', id: 'check-bench' }
export const RAISE = { title: 'Lateral Raise (Dumbbell)', id: 'check-raise' }

function workouts(now) {
  // Newest first, as Hevy sends them. The bench press climbs to 22.5 kg for 3 x 10; the raise sits at 6 kg for 3 x 10.
  const days = [2, 5, 9, 12, 16, 19, 23, 26]
  return days.map((n, i) => {
    const start = daysAgo(now, n, 18)
    const benchKg = Math.max(15, 22.5 - Math.floor(i / 2) * 2.5)
    const reps = i === 0 ? 10 : 8 + (i % 2)
    const sets = (kg, r) => [{ type: 'warmup', weight_kg: kg / 2, reps: 10 }, ...[0, 1, 2].map(() => ({ type: 'normal', weight_kg: kg, reps: r }))]
    return {
      id: `check-workout-${n}`,
      title: 'Upper A',
      start_time: start.toISOString(),
      end_time: new Date(+start + 52 * 60e3).toISOString(),
      exercises: [
        { title: BENCH.title, exercise_template_id: BENCH.id, sets: sets(benchKg, reps) },
        { title: RAISE.title, exercise_template_id: RAISE.id, sets: sets(6, 10) }
      ]
    }
  })
}

function routine() {
  const sets = (kg, reps) => [0, 1, 2].map((index) => ({ index, type: 'normal', weight_kg: kg, reps }))
  return {
    id: 'check-routine-upper',
    title: 'Upper A',
    notes: null,
    exercises: [
      { index: 0, title: BENCH.title, exercise_template_id: BENCH.id, rest_seconds: 120, notes: null, sets: sets(22.5, 10) },
      { index: 1, title: RAISE.title, exercise_template_id: RAISE.id, rest_seconds: 60, notes: null, sets: sets(6, 10) }
    ]
  }
}

function nights(now, start, end) {
  const out = { sleep: [], hrv: [] }
  for (let n = 27; n >= 0; n--) {
    const date = ymd(daysAgo(now, n))
    if (date < start || date > end) continue
    const minutes = n === 0 ? 290 : 450
    // Garmin's local timestamps: wall-clock time written as UTC milliseconds.
    const wake = Date.parse(`${date}T07:00:00Z`)
    out.sleep.push({ calendarDate: date, sleepTimeSeconds: minutes * 60, sleepStartTimestampLocal: wake - minutes * 60e3, sleepEndTimestampLocal: wake, sleepScores: { overall: { value: n === 0 ? 41 : 80 } } })
    out.hrv.push({ calendarDate: date, lastNightAvg: n === 0 ? 31 : 48, weeklyAvg: 47, status: n === 0 ? 'LOW' : 'BALANCED' })
  }
  return out
}

/** Starts the stand-ins on `port`. `sent` keeps every request that changes something (Hevy routine updates). */
export function startFakeServices(port, now = new Date()) {
  const sent = []
  const seen = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://x')
    let body = ''
    req.on('data', (c) => (body += c))
    req.on('end', () => {
      seen.push(`${req.method} ${url.pathname}`)
      const json = (status, value) => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(value === undefined ? '' : JSON.stringify(value))
      }
      // ---------- Hevy ----------
      if (url.pathname.startsWith('/v1/')) {
        if (req.headers['api-key'] !== 'check-hevy') return json(401, { error: 'Unauthorized' })
        if (req.method === 'GET' && url.pathname === '/v1/workouts') {
          const all = workouts(now)
          const size = Number(url.searchParams.get('pageSize')) || 10
          const page = Number(url.searchParams.get('page')) || 1
          return json(200, { page, page_count: Math.ceil(all.length / size), workouts: all.slice((page - 1) * size, page * size) })
        }
        if (req.method === 'GET' && url.pathname === '/v1/routines') return json(200, { page: 1, page_count: 1, routines: [routine()] })
        if (req.method === 'PUT' && url.pathname.startsWith('/v1/routines/')) {
          sent.push({ type: 'routine', id: decodeURIComponent(url.pathname.split('/').pop()), body: JSON.parse(body || '{}') })
          return json(200, { routine: [routine()] })
        }
        return json(404, { error: 'not found' })
      }
      // ---------- Garmin ----------
      if (url.pathname === '/personalapitoken-service/personal-api/personal-api-key/token') {
        if (req.headers.authorization !== 'ApiKey check-garmin') return json(401, {})
        res.writeHead(200, { 'Content-Type': 'text/plain' })
        return res.end('check.garmin.token')
      }
      if (req.headers.authorization !== 'Bearer check.garmin.token') return json(401, {})
      if (url.pathname === '/sleep-service/sleep/dailySleepSummariesByDate')
        return json(200, nights(now, url.searchParams.get('startDate'), url.searchParams.get('endDate')).sleep)
      if (url.pathname.startsWith('/hrv-service/hrv/daily/')) {
        const [start, end] = url.pathname.split('/').slice(-2)
        return json(200, { hrvSummaries: nights(now, start, end).hrv })
      }
      if (url.pathname === '/activitylist-service/activities/search/activities') return json(200, [])
      return json(404, {})
    })
  })
  server.listen(port, '127.0.0.1')
  return { server, sent, seen }
}
