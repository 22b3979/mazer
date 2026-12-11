import { get, subscribe } from '../data.js'
import { renderLayout } from '../renderer.js'
import { mountLiveStatus } from '../live.js'
// The Playground saves a custom layout to localStorage; the dashboard honours it.
import { LAYOUT_KEY } from '../core/spec.js'

async function loadLayout() {
    const saved = localStorage.getItem(LAYOUT_KEY)
    if (saved) {
        try { return { spec: JSON.parse(saved), custom: true } } catch { localStorage.removeItem(LAYOUT_KEY) }
    }
    const res = await fetch('data/dashboard.layout.json')
    return { spec: await res.json(), custom: false }
}

// Wrapped in a function rather than top-level await: Mazer's build targets older browsers.
async function main() {
    mountLiveStatus()
    const { spec, custom } = await loadLayout()
    if (spec.title) document.getElementById('tp-title').textContent = spec.title + (custom ? ' (custom layout)' : '')

    const view = renderLayout(spec, document.getElementById('tp-dashboard'), { get })
    subscribe((e) => { if (e.type === 'tick') view.refresh(e.changed) })
}

main()
