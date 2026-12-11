import { askCopilot, getMode } from '../data.js'
import { h } from '../dom.js'
import { SUGGESTIONS } from '../core/copilot.js'
import { mountLiveStatus } from '../live.js'

const log = document.getElementById('chat-log')
const input = document.getElementById('ask-input')
const chips = document.getElementById('chips')

const ROW_KEYS = ['id', 'name', 'mode', 'avgDelayMin', 'onTimePct', 'loadPct', 'congestionIndex', 'avgSpeedKmph', 'hour', 'total', 'time', 'routeId', 'message', 'ridersToday', 'footfall', 'peakCrowdPct', 'revenueLakh', 'avgFare']

function miniTable(rows) {
    if (!rows?.length) return null
    const keys = ROW_KEYS.filter((k) => k in rows[0]).slice(0, 5)
    return h('div', { class: 'table-responsive mt-2' }, h('table', { class: 'table table-sm mb-0 tp-mini' },
        h('thead', {}, h('tr', {}, keys.map((k) => h('th', {}, k)))),
        h('tbody', {}, rows.map((r) => h('tr', {}, keys.map((k) => h('td', {}, r[k])))))))
}

function bubble(who, ...content) {
    const el = h('div', { class: `tp-msg tp-msg-${who}` }, h('div', { class: 'tp-bubble' }, ...content))
    log.append(el)
    log.scrollTop = log.scrollHeight
    return el
}

function renderChips(list) {
    chips.replaceChildren(...list.map((s) => h('button', { type: 'button', class: 'btn btn-sm btn-light-primary rounded-pill', onclick: () => send(s) }, s)))
}

async function send(question) {
    if (!question.trim()) return
    bubble('user', question)
    const thinking = bubble('bot', h('span', { class: 'tp-typing' }, h('span'), h('span'), h('span')))
    try {
        const a = await askCopilot(question)
        thinking.firstChild.replaceChildren(
            h('div', {}, a.text),
            miniTable(a.rows),
            h('div', { class: 'tp-meta' }, `intent: ${a.intent} · answered by: ${getMode() === 'server' ? 'API' : 'browser'}`))
        if (a.suggestions) renderChips(a.suggestions)
    } catch (err) {
        thinking.firstChild.replaceChildren(`Sorry, something went wrong: ${err.message}`)
    }
}

document.getElementById('ask-form').addEventListener('submit', (e) => {
    e.preventDefault()
    const q = input.value
    input.value = ''
    send(q)
})

mountLiveStatus()
renderChips(SUGGESTIONS)
bubble('bot', "Hi! I'm watching the live network feed. Ask me which route is most delayed, where traffic is worst, or how a specific route is doing.")
