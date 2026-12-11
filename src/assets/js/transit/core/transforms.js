// Pure data logic shared by the Express API (Node) and the browser fallback.
// No DOM and no I/O here, so the same functions run on both sides and can be tested with node:test.

export const MODES = ['bus', 'metro', 'rail']

/** Classify a route by its average delay (minutes). */
export function delayStatus(avgDelayMin) {
    if (avgDelayMin < 3) return 'on-time'
    if (avgDelayMin < 8) return 'minor'
    return 'severe'
}

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d

/** Deep-ish clone so the server/browser can mutate state without touching the seed. */
export function createState(seed) {
    return {
        ...structuredClone(seed),
        updatedAt: new Date().toISOString(),
    }
}

/** City-wide KPIs. Delay and on-time are ridership-weighted, not plain averages. */
export function computeStats(state) {
    const routes = state.routes
    const riders = routes.reduce((s, r) => s + r.ridersToday, 0)
    const weighted = (key) => routes.reduce((s, r) => s + r[key] * r.ridersToday, 0) / riders
    const worst = [...state.hotspots].sort((a, b) => b.congestionIndex - a.congestionIndex)[0]
    return {
        ridersToday: riders,
        avgDelayMin: round(weighted('avgDelayMin')),
        onTimePct: round(weighted('onTimePct')),
        activeVehicles: routes.reduce((s, r) => s + r.vehiclesActive, 0),
        delayedRoutes: routes.filter((r) => delayStatus(r.avgDelayMin) === 'severe').length,
        incidentsToday: state.incidents.length,
        revenueLakh: (state.revenue || []).reduce((s, r) => s + r.revenueLakh, 0),
        totalRoutes: routes.length,
        worstHotspot: worst ? worst.name : null,
        updatedAt: state.updatedAt,
    }
}

/** Per-mode rollup used by the donut chart and the Copilot's "compare" answers. */
export function modeSummary(state) {
    return MODES.map((mode) => {
        const rs = state.routes.filter((r) => r.mode === mode)
        const riders = rs.reduce((s, r) => s + r.ridersToday, 0)
        return {
            mode,
            routes: rs.length,
            ridersToday: riders,
            avgDelayMin: round(rs.reduce((s, r) => s + r.avgDelayMin, 0) / (rs.length || 1)),
            onTimePct: round(rs.reduce((s, r) => s + r.onTimePct, 0) / (rs.length || 1)),
        }
    })
}

/**
 * Filter / search / sort / paginate routes, the way a REST list endpoint would.
 * params: { q, mode, status, sort, order, limit, page, pageSize }
 * Returns an array, or { items, total, page, pageSize } when `page` is given.
 */
export function queryRoutes(state, params = {}) {
    const { q, mode, status, sort, order = 'asc' } = params
    let rows = state.routes.map((r) => ({ ...r, status: delayStatus(r.avgDelayMin) }))

    if (q) {
        const needle = String(q).toLowerCase()
        rows = rows.filter((r) =>
            [r.id, r.name, r.from, r.to].some((v) => v.toLowerCase().includes(needle)),
        )
    }
    if (mode && mode !== 'all') rows = rows.filter((r) => r.mode === mode)
    if (status && status !== 'all') rows = rows.filter((r) => r.status === status)

    if (sort && rows.length && sort in rows[0]) {
        const dir = order === 'desc' ? -1 : 1
        rows.sort((a, b) => {
            const x = a[sort]
            const y = b[sort]
            return (typeof x === 'string' ? x.localeCompare(y) : x - y) * dir
        })
    }

    if (params.page !== undefined) {
        const pageSize = Math.max(1, Number(params.pageSize) || 10)
        const total = rows.length
        const pages = Math.max(1, Math.ceil(total / pageSize))
        const page = Math.min(Math.max(1, Number(params.page) || 1), pages)
        return { items: rows.slice((page - 1) * pageSize, page * pageSize), total, page, pageSize, pages }
    }
    if (params.limit) rows = rows.slice(0, Number(params.limit))
    return rows
}

/**
 * The single entry point both the API and the browser fallback call.
 * `source` is the resource name, e.g. "routes", "stats", "hotspots".
 * Returns undefined for unknown sources (the API turns that into a 404).
 */
export function select(state, source, params = {}) {
    const limit = params.limit ? Number(params.limit) : undefined
    switch (source) {
        case 'stats':
            return computeStats(state)
        case 'routes':
            return queryRoutes(state, params)
        case 'modes':
            return modeSummary(state)
        case 'hourlyLoad':
            return state.hourlyLoad
        case 'weeklyOnTime':
            return state.weeklyOnTime
        case 'hotspots':
            return [...state.hotspots].sort((a, b) => b.congestionIndex - a.congestionIndex).slice(0, limit)
        case 'incidents': {
            const rows = state.incidents.filter((i) =>
                (!params.severity || params.severity === 'all' || i.severity === params.severity) &&
                (!params.routeId || i.routeId === params.routeId))
            return rows.slice(0, limit)
        }
        case 'stations':
            return [...(state.stations || [])].sort((a, b) => b.footfall - a.footfall).slice(0, limit)
        case 'dailyRidership':
            return state.dailyRidership || []
        case 'revenue':
            return state.revenue || []
        case 'route': {
            const r = state.routes.find((x) => x.id === params.id)
            return r ? { ...r, status: delayStatus(r.avgDelayMin) } : undefined
        }
        case 'history':
            return state.history?.[params.id] ? [...state.history[params.id]] : undefined
        default:
            return undefined
    }
}

/** Parse "routes?sort=avgDelayMin&limit=5" into { source, params }. */
export function parseSource(src) {
    const [source, qs = ''] = String(src).split('?')
    return { source, params: Object.fromEntries(new URLSearchParams(qs)) }
}
