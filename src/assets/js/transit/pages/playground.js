import { get, subscribe } from '../data.js'
import { h } from '../dom.js'
import { renderLayout } from '../renderer.js'
import { WIDGET_SCHEMAS, LAYOUT_KEY } from '../core/spec.js'
import { mountLiveStatus } from '../live.js'

const MONACO = 'https://cdn.jsdelivr.net/npm/monaco-editor@0.52.0/min/vs'

const SNIPPETS = {
    'Stat: active vehicles': { type: 'stat', col: 3, label: 'Active vehicles', source: 'stats', field: 'activeVehicles', icon: 'truck-front', tone: 'blue' },
    'Chart: delay by mode': { type: 'chart', col: 6, title: 'Average delay by mode (min)', source: 'modes', chart: 'bar', x: 'mode', series: ['avgDelayMin'] },
    'Table: most crowded metro': { type: 'table', col: 6, title: 'Most crowded metro lines', source: 'routes?mode=metro&sort=loadPct&order=desc&limit=4', columns: [{ key: 'id', label: 'Line' }, { key: 'name' }, { key: 'loadPct', label: 'Load', render: 'load' }] },
    'List: slowest roads': { type: 'list', col: 4, title: 'Slowest roads (km/h)', source: 'hotspots?limit=4', label: 'name', sub: 'area', value: 'avgSpeedKmph', max: 45 },
    'Note': { type: 'note', col: 12, title: 'Monsoon advisory', body: 'Expect waterlogging at Andheri Subway and Sion between 4 and 7 pm.', tone: 'warning' },
}

let defaultSpec = null
let view = null
let getText = () => ''
let setText = () => {}

const problems = document.getElementById('problems')
const preview = document.getElementById('preview')

function showProblems(list) {
    problems.replaceChildren(list.length
        ? h('div', { class: 'alert alert-light-danger mb-0 small' }, h('strong', {}, `${list.length} problem(s)`), h('ul', { class: 'mb-0' }, list.map((p) => h('li', {}, p))))
        : h('div', { class: 'text-success small' }, h('i', { class: 'bi bi-check-circle' }), ' Spec is valid'))
}

function apply() {
    let spec
    try {
        spec = JSON.parse(getText())
    } catch (err) {
        showProblems([`JSON syntax: ${err.message}`])
        return null
    }
    view?.destroy()
    view = renderLayout(spec, preview, { get })
    showProblems(view.errors)
    return view.errors.length ? null : spec
}

let debounce
const scheduleApply = () => { clearTimeout(debounce); debounce = setTimeout(apply, 500) }

/** Monaco from CDN, with a plain <textarea> fallback when offline. */
function loadMonaco(host, initial) {
    return new Promise((resolve, reject) => {
        const s = document.createElement('script')
        s.src = `${MONACO}/loader.js`
        s.onerror = reject
        s.onload = () => {
            window.require.config({ paths: { vs: MONACO } })
            window.require(['vs/editor/editor.main'], () => {
                const editor = window.monaco.editor.create(host, {
                    value: initial,
                    language: 'json',
                    theme: document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'vs-dark' : 'vs',
                    minimap: { enabled: false },
                    fontSize: 13,
                    automaticLayout: true,
                    tabSize: 2,
                })
                editor.onDidChangeModelContent(scheduleApply)
                resolve({ get: () => editor.getValue(), set: (v) => editor.setValue(v) })
            }, reject)
        }
        document.head.append(s)
        setTimeout(() => reject(new Error('timeout')), 6000)
    })
}

function textareaEditor(host, initial) {
    const ta = h('textarea', { class: 'form-control font-monospace tp-textarea', spellcheck: 'false', 'aria-label': 'Layout JSON' })
    ta.value = initial
    ta.addEventListener('input', scheduleApply)
    host.replaceChildren(ta)
    return { get: () => ta.value, set: (v) => { ta.value = v } }
}

function buildReference() {
    document.getElementById('reference').replaceChildren(...Object.entries(WIDGET_SCHEMAS).map(([type, s]) =>
        h('div', { class: 'mb-1' }, h('code', {}, type), ' needs ', s.required.map((k) => h('code', { class: 'me-1' }, k)),
            s.optional.length ? h('span', { class: 'text-muted' }, ` · optional: ${s.optional.join(', ')}`) : null)))
}

function insertSnippet(name) {
    let spec
    try { spec = JSON.parse(getText()) } catch { return showProblems(['Fix the JSON before inserting a widget']) }
    spec.rows = spec.rows || []
    spec.rows.unshift({ widgets: [structuredClone(SNIPPETS[name])] })
    setText(JSON.stringify(spec, null, 2))
    apply()
}

async function main() {
    mountLiveStatus()
    buildReference()
    defaultSpec = await (await fetch('data/dashboard.layout.json')).json()
    const initial = localStorage.getItem(LAYOUT_KEY) || JSON.stringify(defaultSpec, null, 2)
    const host = document.getElementById('editor')

    let ed
    try { ed = await loadMonaco(host, initial) } catch { ed = textareaEditor(host, initial) }
    getText = ed.get
    setText = ed.set
    apply()

    const select = document.getElementById('snippet')
    Object.keys(SNIPPETS).forEach((k) => select.append(h('option', { value: k }, k)))
    select.addEventListener('change', () => { if (select.value) insertSnippet(select.value); select.value = '' })

    const saveBtn = document.getElementById('btn-save')
    const saveLabel = [...saveBtn.childNodes].map((n) => n.cloneNode(true))
    saveBtn.addEventListener('click', () => {
        const spec = apply()
        if (!spec) return
        // Saving the untouched default just clears the override, so Operations doesn't say "custom".
        const isDefault = JSON.stringify(spec) === JSON.stringify(defaultSpec)
        if (isDefault) localStorage.removeItem(LAYOUT_KEY)
        else localStorage.setItem(LAYOUT_KEY, JSON.stringify(spec, null, 2))

        saveBtn.replaceChildren(h('i', { class: 'bi bi-check2-all' }), ' Saved')
        setTimeout(() => saveBtn.replaceChildren(...saveLabel.map((n) => n.cloneNode(true))), 2000)
        problems.replaceChildren(h('div', { class: 'alert alert-light-success small mb-0' },
            h('i', { class: 'bi bi-check-circle' }),
            isDefault ? ' Default layout restored on the dashboard. ' : ' Your layout is now used on the dashboard. ',
            h('a', { href: 'index.html', class: 'alert-link' }, 'Open Operations →')))
    })
    document.getElementById('btn-reset').addEventListener('click', () => {
        localStorage.removeItem(LAYOUT_KEY)
        setText(JSON.stringify(defaultSpec, null, 2))
        apply()
    })
    document.getElementById('btn-download').addEventListener('click', () => {
        const a = h('a', { href: URL.createObjectURL(new Blob([getText()], { type: 'application/json' })), download: 'dashboard.layout.json' })
        a.click()
        setTimeout(() => URL.revokeObjectURL(a.href), 1000)
    })

    subscribe((e) => { if (e.type === 'tick') view?.refresh(e.changed) })
}

main()
