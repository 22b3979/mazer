import { get, subscribe } from '../data.js'
import { h } from '../dom.js'
import { mountLiveStatus } from '../live.js'

const toneOf = (ci) => (ci >= 75 ? '#dc2626' : ci >= 55 ? '#f59e0b' : '#16a34a')
const listTone = (ci) => (ci >= 75 ? 'danger' : ci >= 55 ? 'warning' : 'success')

const circles = new Map() // hotspot id -> Leaflet circle, so live ticks restyle instead of redrawing
let map

function popupFor(hs) {
    // Built as DOM (not an HTML string) so data can never inject markup into the popup.
    return h('div', {},
        h('strong', {}, hs.name), h('br'),
        `Congestion ${hs.congestionIndex}/100 · ~${hs.avgSpeedKmph} km/h`, h('br'),
        h('small', {}, hs.cause))
}

function drawHotspots(hotspots) {
    for (const hs of hotspots) {
        const style = { color: toneOf(hs.congestionIndex), fillColor: toneOf(hs.congestionIndex), fillOpacity: 0.35, weight: 2 }
        const radius = 250 + hs.congestionIndex * 12 // metres
        let c = circles.get(hs.id)
        if (!c) {
            c = window.L.circle([hs.lat, hs.lng], { ...style, radius }).addTo(map)
            c.on('click', () => c.bindPopup(popupFor(hs)).openPopup())
            circles.set(hs.id, c)
        } else {
            c.setStyle(style)
            c.setRadius(radius)
            c.off('click').on('click', () => c.bindPopup(popupFor(hs)).openPopup())
        }
    }
    document.getElementById('hotspot-list').replaceChildren(...hotspots.map((hs) =>
        h('button', {
            type: 'button',
            class: 'list-group-item list-group-item-action d-flex justify-content-between align-items-center px-0',
            onclick: () => { map.flyTo([hs.lat, hs.lng], 14); circles.get(hs.id)?.fire('click') },
        },
        h('span', {}, h('span', { class: 'fw-semibold' }, hs.name), h('br'), h('small', { class: 'text-muted' }, hs.area)),
        h('span', { class: `badge bg-${listTone(hs.congestionIndex)}` }, hs.congestionIndex))))
}

function drawStations(stations) {
    const icon = window.L.divIcon({ className: 'tp-station-icon', html: '<i class="bi bi-train-front-fill"></i>', iconSize: [26, 26] })
    for (const st of stations) {
        window.L.marker([st.lat, st.lng], { icon, title: st.name }).addTo(map)
            .bindPopup(h('div', {}, h('strong', {}, st.name), h('br'),
                `${st.footfall.toLocaleString('en-IN')} passengers/day`, h('br'),
                `Modes: ${st.modes.join(', ')}`))
    }
}

async function main() {
    mountLiveStatus()
    const el = document.getElementById('map')
    if (!window.L) {
        el.replaceChildren(h('div', { class: 'alert alert-light-warning m-3' }, 'Map library could not load (offline?). The hotspot list on the right still updates live.'))
    } else {
        map = window.L.map(el, { scrollWheelZoom: false }).setView([19.07, 72.88], 11)
        window.L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
            maxZoom: 18,
            attribution: '&copy; OpenStreetMap contributors',
        }).addTo(map)
        drawStations(await get('stations'))
    }
    const hotspots = await get('hotspots')
    if (map) drawHotspots(hotspots)
    else drawHotspotsListOnly(hotspots)

    subscribe(async (e) => {
        if (e.type === 'tick' && e.changed.includes('hotspots')) {
            const fresh = await get('hotspots')
            if (map) drawHotspots(fresh)
            else drawHotspotsListOnly(fresh)
        }
    })
}

function drawHotspotsListOnly(hotspots) {
    document.getElementById('hotspot-list').replaceChildren(...hotspots.map((hs) =>
        h('div', { class: 'list-group-item d-flex justify-content-between px-0' }, hs.name,
            h('span', { class: `badge bg-${listTone(hs.congestionIndex)}` }, hs.congestionIndex))))
}

main()
