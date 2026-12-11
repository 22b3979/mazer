// Transit Copilot: turns a plain-English question into an intent, runs it against the
// live state and answers with numbers plus the rows behind them.
// It is deliberately deterministic (keyword/regex intent matching, no LLM), so every answer
// can be traced back to the data. ask() is the seam where an LLM could be plugged in later.

import { computeStats, modeSummary, queryRoutes, delayStatus } from './transforms.js'

const MODE_WORDS = { bus: 'bus', buses: 'bus', metro: 'metro', rail: 'rail', train: 'rail', trains: 'rail', local: 'rail', locals: 'rail' }

export const SUGGESTIONS = [
    'Which route is most delayed right now?',
    'Most crowded metro line?',
    'Where is traffic worst?',
    'How is route 340 doing?',
    'Compare bus vs metro vs rail',
    'What is the peak hour?',
    'Any incidents?',
    'Busiest station?',
    'How much fare revenue today?',
]

const has = (q, ...words) => words.some((w) => q.includes(w))
const fmt = (n) => n.toLocaleString('en-IN')

function detectMode(q) {
    for (const [word, mode] of Object.entries(MODE_WORDS)) {
        if (new RegExp(`\\b${word}\\b`).test(q)) return mode
    }
    return undefined
}

/** Match a route by id ("B-340", "340", "m3") or by distinctive name ("aqua", "harbour"). */
function detectRoute(state, q) {
    return state.routes.find((r) => {
        const id = r.id.toLowerCase()
        const short = id.replace(/^b-/, '')
        const nameKey = r.name.toLowerCase().replace(/^(route|metro line)\s*/, '').split(' ')[0]
        return (
            new RegExp(`\\b${id}\\b`).test(q) ||
            (short.length > 1 && new RegExp(`\\b${short}\\b`).test(q)) ||
            (nameKey.length > 3 && q.includes(nameKey))
        )
    })
}

const routeLine = (r) => `${r.id} ${r.name} (${r.from} → ${r.to})`

/**
 * Answer a question. Returns { intent, text, rows, suggestions }.
 * `rows` are plain objects the UI can show as a mini table.
 */
export function ask(state, question) {
    const q = String(question || '').toLowerCase().trim()
    const at = new Date(state.updatedAt).toTimeString().slice(0, 5)
    const mode = detectMode(q)
    const modeLabel = mode ? `${mode} ` : ''

    if (!q || has(q, 'help', 'what can you')) {
        return {
            intent: 'help',
            text: 'I read the live network data. Ask me about delays, crowding, congestion hotspots, a specific route, peak hours or incidents.',
            rows: [],
            suggestions: SUGGESTIONS,
        }
    }

    const route = detectRoute(state, q)
    if (route && !has(q, 'most', 'least', 'worst', 'best')) {
        const status = delayStatus(route.avgDelayMin)
        const verdict = { 'on-time': 'running close to schedule', minor: 'running with minor delays', severe: 'badly delayed' }[status]
        return {
            intent: 'route_status',
            text: `${routeLine(route)} is ${verdict}: average delay ${route.avgDelayMin} min, ${route.onTimePct}% on time, vehicles at ${route.loadPct}% of capacity (as of ${at}).`,
            rows: [route],
        }
    }

    if (has(q, 'compare', ' vs ', 'versus', 'which mode')) {
        const rows = modeSummary(state)
        const best = [...rows].sort((a, b) => b.onTimePct - a.onTimePct)[0]
        return {
            intent: 'compare_modes',
            text: `${best.mode[0].toUpperCase() + best.mode.slice(1)} is the most reliable mode right now at ${best.onTimePct}% on time. ` +
                rows.map((m) => `${m.mode}: ${m.avgDelayMin} min avg delay`).join(', ') + '.',
            rows,
        }
    }

    if (has(q, 'traffic', 'congest', 'jam', 'hotspot', 'road')) {
        const rows = [...state.hotspots].sort((a, b) => b.congestionIndex - a.congestionIndex).slice(0, 3)
        return {
            intent: 'worst_hotspots',
            text: `Worst congestion is at ${rows[0].name} (index ${rows[0].congestionIndex}/100, ~${rows[0].avgSpeedKmph} km/h). Cause: ${rows[0].cause}. Next: ${rows[1].name} and ${rows[2].name}.`,
            rows,
        }
    }

    if (has(q, 'peak', 'busiest hour', 'rush')) {
        const totals = state.hourlyLoad.map((h) => ({ ...h, total: h.bus + h.metro + h.rail }))
        const top = [...totals].sort((a, b) => b.total - a.total).slice(0, 3)
        return {
            intent: 'peak_hour',
            text: `The busiest hour is ${top[0].hour}:00 with ~${fmt(top[0].total)}k riders across all modes. Evening peak is slightly heavier than the morning one.`,
            rows: top,
        }
    }

    if (has(q, 'incident', 'alert', 'disruption', 'what happened', 'accident')) {
        const rows = state.incidents.slice(0, 3)
        return {
            intent: 'incidents',
            text: rows.length
                ? `${state.incidents.length} incidents logged today. Latest at ${rows[0].time}: ${rows[0].message}.`
                : 'No incidents reported so far.',
            rows,
        }
    }

    if (has(q, 'station', 'interchange', 'footfall')) {
        const rows = [...(state.stations || [])].sort((a, b) => b.footfall - a.footfall).slice(0, 3)
        return {
            intent: 'busiest_stations',
            text: `Busiest station is ${rows[0].name} with ~${fmt(rows[0].footfall)} daily passengers; at peak it runs at ${rows[0].peakCrowdPct}% of design capacity. Then ${rows[1].name} and ${rows[2].name}.`,
            rows,
        }
    }

    if (has(q, 'revenue', 'fare', 'earning', 'money')) {
        const rows = [...(state.revenue || [])].sort((a, b) => b.revenueLakh - a.revenueLakh)
        const total = rows.reduce((s, r) => s + r.revenueLakh, 0)
        return {
            intent: 'revenue',
            text: `Fare revenue today is about ₹${fmt(total)} lakh. ${rows[0].mode} brings the most (₹${rows[0].revenueLakh} lakh); metro has the highest average fare at ₹${rows.find((r) => r.mode === 'metro')?.avgFare}.`,
            rows,
        }
    }

    const crowd = has(q, 'crowd', 'packed', 'full', 'busy', 'load', 'empty', 'seat')
    const least = has(q, 'least', 'emptiest', 'empty', 'seat', 'best', 'most punctual', 'reliable')
    if (crowd) {
        const rows = queryRoutes(state, { mode, sort: 'loadPct', order: least ? 'asc' : 'desc', limit: 3 })
        return {
            intent: least ? 'least_crowded' : 'most_crowded',
            text: `${least ? 'Least' : 'Most'} crowded ${modeLabel}route: ${routeLine(rows[0])} at ${rows[0].loadPct}% capacity.`,
            rows,
        }
    }

    if (has(q, 'delay', 'late', 'worst', 'slow', 'punctual', 'on time', 'reliable', 'best')) {
        const rows = queryRoutes(state, { mode, sort: 'avgDelayMin', order: least ? 'asc' : 'desc', limit: 3 })
        const r = rows[0]
        return {
            intent: least ? 'least_delayed' : 'most_delayed',
            text: least
                ? `Most punctual ${modeLabel}route: ${routeLine(r)}, only ${r.avgDelayMin} min average delay (${r.onTimePct}% on time).`
                : `Most delayed ${modeLabel}route right now: ${routeLine(r)}, ${r.avgDelayMin} min behind on average, ${r.onTimePct}% on time (as of ${at}).`,
            rows,
        }
    }

    if (has(q, 'how many', 'summary', 'overall', 'status', 'how is', 'city')) {
        const s = computeStats(state)
        return {
            intent: 'summary',
            text: `${fmt(s.ridersToday)} riders so far today. Network is ${s.onTimePct}% on time with ${s.avgDelayMin} min weighted average delay; ${s.delayedRoutes} of ${s.totalRoutes} routes are severely delayed.`,
            rows: [],
        }
    }

    return {
        intent: 'unknown',
        text: "I couldn't map that to the transit data yet. Try one of these:",
        rows: [],
        suggestions: SUGGESTIONS.slice(0, 4),
    }
}
