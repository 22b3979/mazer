// Live-feed simulator. The server calls tick() every few seconds and broadcasts the
// result over WebSocket; if the socket is unreachable the browser runs the same tick()
// locally, so the "live" behaviour survives static hosting.

import { delayStatus } from './transforms.js'

/** Small seeded PRNG (mulberry32) so tests are deterministic. */
export function seededRandom(seed = 42) {
    let a = seed >>> 0
    return () => {
        a = (a + 0x6d2b79f5) >>> 0
        let t = a
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296
    }
}

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n))
const round1 = (n) => Math.round(n * 10) / 10
const hhmm = (d) => d.toTimeString().slice(0, 5)

const INCIDENT_TEXT = [
    'Bunching reported, headways irregular',
    'Heavy congestion slowing services',
    'Vehicle breakdown, replacement dispatched',
    'Crowd control at interchange causing holds',
]

/**
 * Advance the world by one step. Mutates `state` in place and returns
 * { changed: string[], incident: object|null } so callers know what to refresh.
 * Delays mean-revert towards their seed value, so the numbers wander but stay believable.
 */
export function tick(state, rand = Math.random, now = new Date()) {
    state._base ??= Object.fromEntries(state.routes.map((r) => [r.id, r.avgDelayMin]))
    let incident = null

    for (const r of state.routes) {
        const base = state._base[r.id]
        const before = delayStatus(r.avgDelayMin)
        r.avgDelayMin = round1(clamp(r.avgDelayMin + (base - r.avgDelayMin) * 0.2 + (rand() - 0.5) * 2.4, 0, 25))
        r.loadPct = Math.round(clamp(r.loadPct + (rand() - 0.5) * 8, 20, 140))
        r.onTimePct = Math.round(clamp(100 - r.avgDelayMin * 4 + (rand() - 0.5) * 4, 30, 99))
        r.ridersToday += Math.round((r.loadPct / 100) * r.vehiclesActive * (5 + rand() * 10))

        // Only some threshold crossings become incidents, and never twice in a row for one route,
        // otherwise a route hovering around 8 min floods the log.
        const recentlyReported = state.incidents.slice(0, 4).some((i) => i.routeId === r.id)
        if (!incident && before !== 'severe' && delayStatus(r.avgDelayMin) === 'severe' && !recentlyReported && rand() < 0.35) {
            incident = {
                id: `I-${now.getTime()}`,
                time: hhmm(now),
                routeId: r.id,
                severity: r.avgDelayMin > 12 ? 'high' : 'medium',
                message: `${r.name}: ${INCIDENT_TEXT[Math.floor(rand() * INCIDENT_TEXT.length)]}`,
            }
        }
    }

    for (const h of state.hotspots) {
        h.congestionIndex = Math.round(clamp(h.congestionIndex + (rand() - 0.5) * 6, 20, 99))
        h.avgSpeedKmph = Math.round(clamp(40 - h.congestionIndex * 0.36, 5, 45))
    }

    if (incident) state.incidents = [incident, ...state.incidents].slice(0, 50)
    recordHistory(state, now)
    for (const st of state.stations || []) {
        st.peakCrowdPct = Math.round(clamp(st.peakCrowdPct + (rand() - 0.5) * 6, 40, 160))
    }
    state.updatedAt = now.toISOString()
    return { changed: ['stats', 'routes', 'modes', 'hotspots', 'incidents', 'history', 'route', 'stations'], incident }
}

const HISTORY_LEN = 30
const hhmmss = (d) => d.toTimeString().slice(0, 8)

/** Append the current delay/load of every route to a rolling window (for trend charts). */
export function recordHistory(state, now = new Date()) {
    state.history ??= {}
    for (const r of state.routes) {
        const h = (state.history[r.id] ??= [])
        h.push({ t: hhmmss(now), avgDelayMin: r.avgDelayMin, loadPct: r.loadPct })
        if (h.length > HISTORY_LEN) h.shift()
    }
}

/**
 * Pre-fill the trend window at start-up so charts aren't empty for the first minute.
 * Runs the real tick on a throwaway copy, one step per interval going back in time.
 */
export function backfillHistory(state, steps = 20, intervalMs = 4000, rand = Math.random) {
    const scratch = structuredClone(state)
    const start = Date.now() - steps * intervalMs
    for (let i = 0; i < steps; i++) tick(scratch, rand, new Date(start + i * intervalMs))
    state.history = scratch.history
}
