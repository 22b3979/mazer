// Route detail. Instead of hand-building this page, it generates a layout spec for the
// chosen route at runtime and hands it to the same renderer: specs can be data *or* code.
import { get, subscribe } from '../data.js'
import { h } from '../dom.js'
import { renderLayout } from '../renderer.js'
import { mountLiveStatus } from '../live.js'

const STATUS = { 'on-time': ['success', 'On time'], minor: ['warning', 'Minor delays'], severe: ['danger', 'Severe delays'] }

export function routeSpec(id) {
    const q = encodeURIComponent(id)
    return {
        rows: [
            {
                widgets: [
                    { type: 'stat', col: 3, label: 'Average delay', source: `route?id=${q}`, field: 'avgDelayMin', format: 'minutes', icon: 'hourglass-split', tone: 'red' },
                    { type: 'stat', col: 3, label: 'On-time', source: `route?id=${q}`, field: 'onTimePct', format: 'percent', icon: 'clock-history', tone: 'green' },
                    { type: 'stat', col: 3, label: 'Load', source: `route?id=${q}`, field: 'loadPct', format: 'percent', icon: 'people-fill', tone: 'purple' },
                    { type: 'stat', col: 3, label: 'Riders today', source: `route?id=${q}`, field: 'ridersToday', format: 'compact', icon: 'ticket-perforated-fill', tone: 'blue' },
                ],
            },
            {
                widgets: [
                    { type: 'chart', col: 8, title: 'Live trend: delay (min) and load (%)', source: `history?id=${q}`, chart: 'line', x: 't', series: ['avgDelayMin', 'loadPct'], height: 300, dualAxis: true },
                    { type: 'feed', col: 4, title: 'Incidents on this route', source: `incidents?routeId=${q}&limit=6` },
                ],
            },
        ],
    }
}

async function main() {
    mountLiveStatus()
    const id = new URLSearchParams(location.search).get('id')
    const view = document.getElementById('route-view')
    let route
    try { route = id && await get(`route?id=${encodeURIComponent(id)}`) } catch { route = null }
    if (!route) {
        document.getElementById('route-title').textContent = 'Route not found'
        view.replaceChildren(h('div', { class: 'alert alert-light-warning' }, 'Pick a route from the ', h('a', { href: 'routes.html' }, 'Routes'), ' page.'))
        return
    }

    const setHeader = (r) => {
        const [tone, label] = STATUS[r.status]
        document.getElementById('crumb').textContent = r.id
        document.title = `${r.id} ${r.name} - TransitPulse`
        document.getElementById('route-title').replaceChildren(`${r.id} · ${r.name} `, h('span', { class: `badge bg-${tone} align-middle fs-6` }, label))
        document.getElementById('route-sub').textContent = `${r.from} → ${r.to} · ${r.mode} · ${r.stops} stops · every ${r.headwayMin} min · ${r.vehiclesActive} vehicles in service`
    }
    setHeader(route)
    document.getElementById('report-link').href = `incidents.html?route=${encodeURIComponent(route.id)}`

    const live = renderLayout(routeSpec(route.id), view, { get })
    subscribe(async (e) => {
        if (e.type !== 'tick') return
        live.refresh(e.changed)
        if (e.changed.includes('route')) setHeader(await get(`route?id=${encodeURIComponent(route.id)}`))
    })
}

main()
