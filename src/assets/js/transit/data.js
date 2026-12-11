// Browser data layer. Two modes, same interface:
//   "server": REST for reads, WebSocket for change notifications.
//   "local":  API unreachable (e.g. static hosting) -> load data/transit.json and run the
//             same select()/tick()/ask() in the browser. Pages never know the difference.

import { createState, select, parseSource } from './core/transforms.js'
import { tick, backfillHistory } from './core/simulate.js'
import { addIncident } from './core/incidents.js'
import { ask } from './core/copilot.js'

const listeners = new Set()
let mode = null // 'server' | 'local'
let localState = null
let ready = null

async function fetchJSON(url, init) {
    const res = await fetch(url, init)
    if (!res.ok) throw new Error(`${res.status} ${url}`)
    return res.json()
}

function emit(event) {
    for (const fn of listeners) fn(event)
}

function startLocalSimulation() {
    setInterval(() => {
        const { changed, incident } = tick(localState)
        emit({ type: 'tick', changed, incident, updatedAt: localState.updatedAt })
    }, 4000)
}

function connectSocket() {
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`
    const socket = new WebSocket(url)
    socket.addEventListener('open', () => emit({ type: 'status', mode: 'server', connected: true }))
    socket.addEventListener('message', (e) => emit(JSON.parse(e.data)))
    socket.addEventListener('close', () => {
        emit({ type: 'status', mode: 'server', connected: false })
        setTimeout(connectSocket, 3000) // simple reconnect
    })
}

/** Decide the mode once per page. Cheap health check with a short timeout. */
export function init() {
    ready ??= (async () => {
        try {
            const ctrl = new AbortController()
            const timer = setTimeout(() => ctrl.abort(), 1500)
            await fetchJSON('api/health', { signal: ctrl.signal })
            clearTimeout(timer)
            mode = 'server'
            connectSocket()
        } catch {
            mode = 'local'
            localState = createState(await fetchJSON('data/transit.json'))
            backfillHistory(localState)
            startLocalSimulation()
            queueMicrotask(() => emit({ type: 'status', mode: 'local', connected: true }))
        }
        return mode
    })()
    return ready
}

// Widgets that share a source (e.g. four stat cards on "stats") share one in-flight request.
const inflight = new Map()

/** Read a resource: get('routes?sort=avgDelayMin&order=desc&limit=5'). */
export async function get(src) {
    await init()
    if (mode === 'server') {
        if (!inflight.has(src)) {
            inflight.set(src, fetchJSON(`api/${src}`).finally(() => inflight.delete(src)))
        }
        return structuredClone(await inflight.get(src))
    }
    const { source, params } = parseSource(src)
    const data = select(localState, source, params)
    if (data === undefined) throw new Error(`Unknown resource "${source}"`)
    return structuredClone(data)
}

export async function askCopilot(q) {
    await init()
    if (mode === 'server') {
        return fetchJSON('api/copilot', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ q }),
        })
    }
    return ask(localState, q)
}

/**
 * Report an incident. Resolves to { incident } or { errors: { field: message } }.
 * Same validation rules on the server and in local mode (core/incidents.js).
 */
export async function reportIncident(input) {
    await init()
    if (mode === 'server') {
        const res = await fetch('api/incidents', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(input),
        })
        const body = await res.json()
        return res.ok ? { incident: body } : { errors: body.errors || { form: 'Request failed' } }
    }
    const result = addIncident(localState, input)
    if (result.incident) emit({ type: 'tick', changed: ['incidents', 'stats'], incident: result.incident, updatedAt: localState.updatedAt })
    return result
}

/** Subscribe to { type: 'tick' | 'status' | 'hello', ... }. Returns an unsubscribe fn. */
export function subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
}

export const getMode = () => mode
