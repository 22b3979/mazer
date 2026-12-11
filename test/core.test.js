import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createState, select, queryRoutes, computeStats, delayStatus, parseSource } from '../src/assets/js/transit/core/transforms.js'
import { tick, seededRandom } from '../src/assets/js/transit/core/simulate.js'
import { ask } from '../src/assets/js/transit/core/copilot.js'
import { validateSpec, colClasses } from '../src/assets/js/transit/core/spec.js'

const seed = JSON.parse(readFileSync(new URL('../src/static/data/transit.json', import.meta.url), 'utf8'))
const layout = JSON.parse(readFileSync(new URL('../src/static/data/dashboard.layout.json', import.meta.url), 'utf8'))
const fresh = () => createState(seed)

test('delayStatus thresholds', () => {
    assert.equal(delayStatus(2.9), 'on-time')
    assert.equal(delayStatus(3), 'minor')
    assert.equal(delayStatus(8), 'severe')
})

test('createState does not mutate the seed', () => {
    const s = fresh()
    s.routes[0].avgDelayMin = 99
    assert.notEqual(seed.routes[0].avgDelayMin, 99)
})

test('queryRoutes filters, searches and sorts', () => {
    const s = fresh()
    const metro = queryRoutes(s, { mode: 'metro', sort: 'loadPct', order: 'desc' })
    assert.ok(metro.every((r) => r.mode === 'metro'))
    assert.equal(metro[0].id, 'M1')
    assert.deepEqual(queryRoutes(s, { q: 'powai' }).map((r) => r.id), ['B-340'])
    const worst = queryRoutes(s, { sort: 'avgDelayMin', order: 'desc', limit: 1 })
    assert.equal(worst[0].id, 'B-202')
})

test('queryRoutes paginates and clamps the page number', () => {
    const res = queryRoutes(fresh(), { page: 99, pageSize: 5 })
    assert.equal(res.total, seed.routes.length)
    assert.equal(res.page, res.pages)
    assert.ok(res.items.length <= 5)
})

test('stats are ridership-weighted', () => {
    const st = computeStats(fresh())
    assert.equal(st.totalRoutes, seed.routes.length)
    assert.ok(st.avgDelayMin > 0 && st.avgDelayMin < 25)
    assert.equal(st.worstHotspot, 'Andheri Subway')
})

test('select returns undefined for unknown sources and parses query strings', () => {
    assert.equal(select(fresh(), 'nope'), undefined)
    assert.deepEqual(parseSource('routes?sort=loadPct&limit=3'), { source: 'routes', params: { sort: 'loadPct', limit: '3' } })
    assert.equal(select(fresh(), 'hotspots', { limit: '2' }).length, 2)
})

test('tick is deterministic with a seeded RNG and keeps values in range', () => {
    const a = fresh()
    const b = fresh()
    const ra = seededRandom(7)
    const rb = seededRandom(7)
    const now = new Date('2026-12-11T09:00:00Z')
    for (let i = 0; i < 50; i++) { tick(a, ra, now); tick(b, rb, now) }
    assert.deepEqual(a.routes, b.routes)
    for (const r of a.routes) {
        assert.ok(r.avgDelayMin >= 0 && r.avgDelayMin <= 25)
        assert.ok(r.loadPct >= 20 && r.loadPct <= 140)
    }
})

test('copilot answers the headline question from live data', () => {
    const s = fresh()
    const a = ask(s, 'Which route is most delayed right now?')
    assert.equal(a.intent, 'most_delayed')
    assert.equal(a.rows[0].id, 'B-202')
    assert.match(a.text, /Route 202/)
})

test('copilot handles modes, routes, hotspots and unknowns', () => {
    const s = fresh()
    assert.equal(ask(s, 'most crowded metro line?').rows[0].id, 'M1')
    assert.equal(ask(s, 'how is route 340 doing').intent, 'route_status')
    assert.equal(ask(s, 'is the aqua line ok?').rows[0].id, 'M3')
    assert.equal(ask(s, 'where is traffic worst').rows[0].name, 'Andheri Subway')
    assert.equal(ask(s, 'most punctual metro').intent, 'least_delayed')
    assert.equal(ask(s, 'tell me a joke').intent, 'unknown')
})

test('shipped layout spec is valid; bad specs give precise errors', () => {
    assert.deepEqual(validateSpec(layout), [])
    const errs = validateSpec({ rows: [{ widgets: [{ type: 'stat', col: 20 }, { type: 'pie' }] }] })
    assert.ok(errs.some((e) => e.includes('rows[0].widgets[0]: "stat" needs "label"')))
    assert.ok(errs.some((e) => e.includes('"col" must be an integer 1-12')))
    assert.ok(errs.some((e) => e.includes('unknown type "pie"')))
    assert.deepEqual(validateSpec([]), ['Spec must be a JSON object'])
})

test('colClasses collapses to full width on phones for wide widgets', () => {
    assert.equal(colClasses(3), 'col-6 col-md-6 col-lg-3')
    assert.equal(colClasses(4), 'col-12 col-md-12 col-lg-4')
})

// ---- added with Analytics / Map / Incidents / Route detail ----
import { addIncident } from '../src/assets/js/transit/core/incidents.js'
import { backfillHistory, recordHistory } from '../src/assets/js/transit/core/simulate.js'

test('addIncident validates every field and returns field-level errors', () => {
    const s = fresh()
    const { errors } = addIncident(s, { routeId: 'NOPE', severity: 'extreme', message: 'hi' })
    assert.deepEqual(Object.keys(errors).sort(), ['message', 'routeId', 'severity'])
    assert.equal(s.incidents.length, seed.incidents.length)
})

test('addIncident stores a valid report at the top, trimmed', () => {
    const s = fresh()
    const { incident } = addIncident(s, { routeId: 'B-340', severity: 'high', message: '  Bus stuck near Powai lake  ' }, new Date('2026-12-11T10:05:00'))
    assert.equal(incident.message, 'Bus stuck near Powai lake')
    assert.equal(incident.source, 'reported')
    assert.equal(s.incidents[0].id, incident.id)
    assert.equal(select(s, 'incidents', { routeId: 'B-340' })[0].id, incident.id)
    assert.ok(select(s, 'incidents', { severity: 'low' }).every((i) => i.severity === 'low'))
})

test('history is a rolling window and backfill pre-populates it', () => {
    const s = fresh()
    backfillHistory(s, 20, 4000, seededRandom(1))
    assert.equal(select(s, 'history', { id: 'M1' }).length, 20)
    for (let i = 0; i < 40; i++) recordHistory(s)
    assert.equal(s.history.M1.length, 30)
    assert.equal(select(s, 'history', { id: 'ZZZ' }), undefined)
})

test('route, stations and revenue resources', () => {
    const s = fresh()
    assert.equal(select(s, 'route', { id: 'M3' }).status, 'minor')
    assert.equal(select(s, 'route', { id: 'nope' }), undefined)
    assert.equal(select(s, 'stations', { limit: '1' })[0].name, 'Andheri')
    assert.ok(computeStats(s).revenueLakh > 0)
})

test('copilot knows stations and revenue', () => {
    const s = fresh()
    assert.equal(ask(s, 'which is the busiest station?').rows[0].name, 'Andheri')
    assert.equal(ask(s, 'how much fare revenue today').intent, 'revenue')
})

test('analytics layout is valid too', () => {
    const analytics = JSON.parse(readFileSync(new URL('../src/static/data/analytics.layout.json', import.meta.url), 'utf8'))
    assert.deepEqual(validateSpec(analytics), [])
})
