import { get, subscribe } from '../data.js'
import { h } from '../dom.js'
import { cellRenderers } from '../components.js'
import { mountLiveStatus } from '../live.js'

// UI state lives in one object and is mirrored to the URL, so a filtered view is shareable.
const url = new URLSearchParams(location.search)
const state = {
    q: url.get('q') || '',
    mode: url.get('mode') || 'all',
    status: url.get('status') || 'all',
    sort: url.get('sort') || 'avgDelayMin',
    order: url.get('order') || 'desc',
    page: Number(url.get('page')) || 1,
    pageSize: 8,
}

const $ = (sel) => document.querySelector(sel)
const tbody = $('#routes-table tbody')

function syncControls() {
    $('#q').value = state.q
    $('#status').value = state.status
    document.getElementById(`mode-${state.mode}`).checked = true
    document.querySelectorAll('th[data-sort]').forEach((th) => {
        th.classList.toggle('tp-sorted', th.dataset.sort === state.sort)
        th.dataset.order = th.dataset.sort === state.sort ? state.order : ''
        th.setAttribute('aria-sort', th.dataset.sort === state.sort ? (state.order === 'asc' ? 'ascending' : 'descending') : 'none')
    })
}

async function load() {
    const params = new URLSearchParams(Object.entries(state).filter(([, v]) => v !== '' && v !== 'all'))
    const shareable = new URLSearchParams(params)
    shareable.delete('pageSize')
    history.replaceState(null, '', `?${shareable}`)
    const res = await get(`routes?${params}`)
    state.page = res.page

    tbody.replaceChildren(...(res.items.length ? res.items.map((r) => h('tr', {},
        h('td', {}, cellRenderers.routeLink(r.id)),
        h('td', {}, r.name),
        h('td', {}, cellRenderers.mode(r.mode)),
        h('td', { class: 'd-none d-lg-table-cell text-muted' }, `${r.from} → ${r.to}`),
        h('td', {}, cellRenderers.delay(r.avgDelayMin)),
        h('td', {}, `${r.onTimePct}%`),
        h('td', {}, cellRenderers.load(r.loadPct)),
        h('td', { class: 'd-none d-md-table-cell' }, cellRenderers.compact(r.ridersToday)),
    )) : [h('tr', {}, h('td', { colspan: 8, class: 'text-center text-muted py-4' }, 'No routes match these filters.'))]))

    const from = res.total ? (res.page - 1) * res.pageSize + 1 : 0
    $('#summary').textContent = `Showing ${from}-${Math.min(res.page * res.pageSize, res.total)} of ${res.total} routes`
    $('#pager').replaceChildren(...Array.from({ length: res.pages }, (_, i) => i + 1).map((p) =>
        h('li', { class: `page-item ${p === res.page ? 'active' : ''}` },
            h('a', { class: 'page-link', href: '#', onclick: (e) => { e.preventDefault(); state.page = p; load() } }, p))))
    syncControls()
}

// Debounce typing so we don't fire a request per keystroke.
let timer
$('#q').addEventListener('input', (e) => {
    clearTimeout(timer)
    timer = setTimeout(() => { state.q = e.target.value.trim(); state.page = 1; load() }, 200)
})
$('#mode-filter').addEventListener('change', (e) => { state.mode = e.target.value; state.page = 1; load() })
$('#status').addEventListener('change', (e) => { state.status = e.target.value; state.page = 1; load() })
document.querySelectorAll('th[data-sort]').forEach((th) => {
    th.tabIndex = 0
    const sortBy = () => {
        state.order = state.sort === th.dataset.sort && state.order === 'desc' ? 'asc' : 'desc'
        state.sort = th.dataset.sort
        load()
    }
    th.addEventListener('click', sortBy)
    th.addEventListener('keydown', (e) => { if (e.key === 'Enter') sortBy() })
})

mountLiveStatus()
load()
subscribe((e) => { if (e.type === 'tick' && e.changed.includes('routes')) load() })
