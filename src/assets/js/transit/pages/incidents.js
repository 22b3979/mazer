import { get, subscribe, reportIncident } from '../data.js'
import { h } from '../dom.js'
import { cellRenderers } from '../components.js'
import { mountLiveStatus } from '../live.js'

const SEV = { low: 'info', medium: 'warning', high: 'danger' }
const form = document.getElementById('report-form')
const status = document.getElementById('form-status')
const rowsEl = document.getElementById('incident-rows')
const filter = document.getElementById('sev-filter')
const message = document.getElementById('message')

async function loadLog() {
    const rows = await get(`incidents?severity=${filter.value}`)
    rowsEl.replaceChildren(...(rows.length ? rows.map((i) => h('tr', { class: i.source === 'reported' ? 'tp-new-row' : '' },
        h('td', { class: 'text-nowrap' }, i.time),
        h('td', {}, cellRenderers.routeLink(i.routeId)),
        h('td', {}, h('span', { class: `badge bg-${SEV[i.severity]}` }, i.severity)),
        h('td', {}, i.message),
        h('td', {}, h('small', { class: 'text-muted' }, i.source === 'reported' ? 'reported' : 'auto-detected')),
    )) : [h('tr', {}, h('td', { colspan: 5, class: 'text-center text-muted py-4' }, 'No incidents for this filter.'))]))
}

/** Show field errors (from the browser or the server) using Bootstrap's validation styles. */
function showErrors(errors = {}) {
    for (const el of form.querySelectorAll('[name]')) el.classList.remove('is-invalid')
    for (const fb of form.querySelectorAll('[data-for]')) fb.style.display = ''
    for (const [field, msg] of Object.entries(errors)) {
        const fb = form.querySelector(`[data-for="${field}"]`)
        if (fb) { fb.textContent = msg; fb.style.display = 'block' }
        form.querySelectorAll(`[name="${field}"]`).forEach((el) => el.classList.add('is-invalid'))
    }
}

form.addEventListener('submit', async (e) => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(form))
    // Quick client-side check for instant feedback; the server re-validates with the same rules.
    const local = {}
    if (!data.routeId) local.routeId = 'Pick a route from the list'
    if (!data.severity) local.severity = 'Choose a severity'
    if ((data.message || '').trim().length < 5) local.message = 'Describe the incident in 5-140 characters'
    if (Object.keys(local).length) return showErrors(local)

    const btn = form.querySelector('button[type=submit]')
    btn.disabled = true
    const { incident, errors } = await reportIncident(data)
    btn.disabled = false
    if (errors) return showErrors(errors)

    showErrors()
    form.reset()
    message.dispatchEvent(new Event('input'))
    status.replaceChildren(h('div', { class: 'alert alert-light-success small mb-0' },
        h('i', { class: 'bi bi-check-circle' }), ` Reported on ${incident.routeId} at ${incident.time}. Every open dashboard just got a live alert.`))
    loadLog()
})

message.addEventListener('input', () => { document.getElementById('count').textContent = `${message.value.length}/140` })
filter.addEventListener('change', loadLog)

async function main() {
    mountLiveStatus()
    const routes = await get('routes?sort=id')
    const select = document.getElementById('routeId')
    routes.forEach((r) => select.append(h('option', { value: r.id }, `${r.id} · ${r.name}`)))
    const preset = new URLSearchParams(location.search).get('route')
    if (preset) select.value = preset
    loadLog()
    subscribe((e) => { if (e.type === 'tick' && e.changed.includes('incidents')) loadLog() })
}

main()
