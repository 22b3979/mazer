// Shared page chrome: the live-status pill in the header and incident toasts.
import { init, subscribe } from './data.js'
import { h } from './dom.js'

export function mountLiveStatus() {
    const pill = document.getElementById('tp-live')
    const clock = document.getElementById('tp-updated')
    if (!pill) return

    const set = (text, tone) => {
        pill.className = `tp-status tp-status-${tone}`
        pill.lastChild.textContent = text
    }

    subscribe((e) => {
        if (e.type === 'status') {
            if (e.mode === 'local') set('Live · in-browser simulation', 'local')
            else set(e.connected ? 'Live · WebSocket' : 'Reconnecting…', e.connected ? 'ok' : 'warn')
        }
        if (e.updatedAt && clock) clock.textContent = `Updated ${new Date(e.updatedAt).toLocaleTimeString()}`
        if (e.type === 'tick' && e.incident) toast(e.incident)
    })
    init()
}

function toast(incident) {
    let stack = document.getElementById('tp-toasts')
    if (!stack) {
        stack = h('div', { id: 'tp-toasts', class: 'tp-toasts', 'aria-live': 'polite' })
        document.body.append(stack)
    }
    const el = h('div', { class: `tp-toast tp-toast-${incident.severity}` },
        h('strong', {}, `${incident.routeId} · ${incident.severity}`),
        h('div', {}, incident.message))
    stack.append(el)
    setTimeout(() => el.remove(), 6000)
}
