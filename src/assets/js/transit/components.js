// Widget registry. Each widget is a function (widget spec, data) -> { el, update(data) }.
// Adding a widget type = add a function here + its schema in core/spec.js.

import { h, icon, format } from './dom.js'
import { delayStatus } from './core/transforms.js'

const MODE_ICON = { bus: 'bus-front', metro: 'train-lightrail-front', rail: 'train-front' }
const STATUS_TONE = { 'on-time': 'success', minor: 'warning', severe: 'danger' }
const SEVERITY_TONE = { low: 'info', medium: 'warning', high: 'danger' }

function card(title, body, extra) {
    return h('div', { class: 'card tp-card' },
        title && h('div', { class: 'card-header d-flex justify-content-between align-items-center' },
            h('h4', { class: 'card-title mb-0' }, title), extra),
        h('div', { class: 'card-body' }, body))
}

// Cell renderers usable from the layout JSON: { "key": "loadPct", "render": "load" }
export const cellRenderers = {
    mode: (v) => h('span', { class: `tp-mode tp-mode-${v}` }, icon(MODE_ICON[v] || 'signpost'), ` ${v}`),
    delay: (v) => {
        const s = delayStatus(v)
        return h('span', { class: `badge bg-light-${STATUS_TONE[s]} text-${STATUS_TONE[s]}` }, `${v} min`)
    },
    status: (v) => h('span', { class: `badge bg-${STATUS_TONE[v] || 'secondary'}` }, v),
    load: (v) => {
        const tone = v > 110 ? 'danger' : v > 85 ? 'warning' : 'success'
        return h('div', { class: 'd-flex align-items-center gap-2', title: `${v}% of capacity` },
            h('div', { class: 'progress flex-grow-1', style: { height: '6px', minWidth: '60px' } },
                h('div', { class: `progress-bar bg-${tone}`, style: { width: `${Math.min(v, 100)}%` } })),
            h('small', { class: 'text-muted' }, `${v}%`))
    },
    routeLink: (v) => h('a', { href: `route.html?id=${encodeURIComponent(v)}`, class: 'fw-bold' }, v),
    percent: (v) => `${v}%`,
    number: (v) => format(v, 'number'),
    compact: (v) => format(v, 'compact'),
    text: (v) => String(v ?? ''),
}

function stat(w, data) {
    const value = h('h6', { class: 'font-extrabold mb-0 tp-stat-value' })
    const set = (d) => { value.textContent = format(d?.[w.field] ?? '-', w.format) }
    set(data)
    const el = h('div', { class: 'card tp-card' },
        h('div', { class: 'card-body px-4 py-4-5' },
            h('div', { class: 'd-flex align-items-center gap-3' },
                h('div', { class: `stats-icon ${w.tone || 'blue'}` }, icon(w.icon || 'activity')),
                h('div', {},
                    h('h6', { class: 'text-muted font-semibold mb-1' }, w.label),
                    value,
                    w.hint && h('small', { class: 'text-muted' }, w.hint)))))
    return { el, update: set }
}

function chart(w, data) {
    const target = h('div', { class: 'tp-chart' })
    const el = card(w.title, target)
    const isDonut = w.chart === 'donut'
    const isHeat = w.chart === 'heatmap'
    const build = (d) => {
        if (isDonut) return { series: d.map((r) => r[w.value]), labels: d.map((r) => r[w.label]) }
        // Heatmap: one row per series key, one cell per x value.
        if (isHeat) return { series: (w.series || []).map((k) => ({ name: k, data: d.map((r) => ({ x: r[w.x], y: r[k] })) })) }
        return { series: (w.series || []).map((k) => ({ name: k, data: d.map((r) => r[k]) })), categories: d.map((r) => r[w.x]) }
    }

    if (!window.ApexCharts) {
        target.append(h('p', { class: 'text-muted' }, 'Chart library not loaded on this page.'))
        return { el }
    }
    const b = build(data)
    const instance = new window.ApexCharts(target, {
        chart: { type: w.chart, height: w.height || 300, toolbar: { show: false }, fontFamily: 'inherit', background: 'transparent' },
        theme: { mode: document.documentElement.getAttribute('data-bs-theme') === 'dark' ? 'dark' : 'light' },
        colors: ['#0e7490', '#f59e0b', '#6366f1', '#ef4444', '#10b981'],
        series: b.series,
        // Apex crashes on bar charts if `labels` is present but undefined, so only set what applies.
        ...(isDonut ? { labels: b.labels } : isHeat ? {} : { xaxis: { categories: b.categories, tickAmount: 8 } }),
        // dualAxis: two series with different units (e.g. minutes vs %) get their own y-axis.
        ...(w.dualAxis && w.series?.length === 2
            ? { yaxis: [{ title: { text: w.series[0] } }, { opposite: true, title: { text: w.series[1] } }] }
            : {}),
        dataLabels: { enabled: isDonut },
        stroke: { curve: 'smooth', width: w.chart === 'bar' ? 0 : 2 },
        fill: w.chart === 'area' ? { type: 'gradient', gradient: { opacityFrom: 0.45, opacityTo: 0.05 } } : {},
        legend: { position: isDonut ? 'bottom' : 'top' },
        plotOptions: {
            bar: { borderRadius: 4, columnWidth: '55%' },
            // distributed: each mode is shaded on its own scale, so bus peaks are visible next to rail.
            heatmap: { radius: 3, shadeIntensity: 0.75, distributed: true },
        },
        ...(isHeat ? { colors: ['#0e7490'], dataLabels: { enabled: false }, stroke: { width: 1 } } : {}),
    })
    // Render once the card is in the DOM so Apex can measure its width. Live updates wait
    // for this promise: a tick arriving before the first paint would otherwise crash Apex.
    const rendered = new Promise((resolve) => requestAnimationFrame(() => instance.render().then(resolve)))
    return {
        el,
        update: (d) => rendered.then(() => {
            const n = build(d)
            // Rolling windows (e.g. live trend) shift their x labels too, not just the values.
            if (n.categories) instance.updateOptions({ xaxis: { categories: n.categories }, series: n.series }, false, false)
            else instance.updateSeries(n.series)
        }),
        destroy: () => instance.destroy(),
    }
}

function table(w, data) {
    const tbody = h('tbody')
    const head = h('thead', {}, h('tr', {}, w.columns.map((c) => h('th', {}, c.label ?? c.key))))
    const set = (rows) => {
        const list = Array.isArray(rows) ? rows : rows.items || []
        tbody.replaceChildren(...list.map((r) =>
            h('tr', {}, w.columns.map((c) => h('td', {}, (cellRenderers[c.render] || cellRenderers.text)(r[c.key], r))))))
    }
    set(data)
    const more = w.link && h('a', { href: w.link, class: 'btn btn-sm btn-light-primary' }, 'View all')
    return { el: card(w.title, h('div', { class: 'table-responsive' }, h('table', { class: 'table table-hover table-lg mb-0' }, head, tbody)), more), update: set }
}

function list(w, data) {
    const ul = h('div', { class: 'tp-list' })
    const max = w.max || 100
    const set = (rows) => ul.replaceChildren(...rows.map((r) => {
        const v = r[w.value]
        // "invert": low values are bad (e.g. road speed), so flip the colour scale.
        const ratio = w.invert ? 1 - v / max : v / max
        const tone = ratio > 0.75 ? 'danger' : ratio > 0.55 ? 'warning' : 'success'
        return h('div', { class: 'tp-list-item' },
            h('div', { class: 'd-flex justify-content-between' },
                h('div', {}, h('div', { class: 'fw-bold' }, r[w.label]), w.sub && h('small', { class: 'text-muted' }, r[w.sub])),
                h('span', { class: `fw-bold text-${tone}` }, format(v, w.format))),
            h('div', { class: 'progress mt-2', style: { height: '4px' } },
                h('div', { class: `progress-bar bg-${tone}`, style: { width: `${Math.min(100, (v / max) * 100)}%` } })))
    }))
    set(data)
    return { el: card(w.title, ul), update: set }
}

function feed(w, data) {
    const box = h('div', { class: 'tp-feed' })
    const set = (rows) => box.replaceChildren(...(rows.length ? rows : [{ message: 'All clear. No incidents.' }]).map((r) =>
        h('div', { class: 'tp-feed-item' },
            r.severity && h('span', { class: `tp-dot bg-${SEVERITY_TONE[r.severity]}` }),
            h('div', {},
                h('div', {}, r.routeId && h('strong', {}, `${r.routeId} · `), r.message),
                r.time && h('small', { class: 'text-muted' }, r.time)))))
    set(data)
    return { el: card(w.title, box, h('span', { class: 'tp-live-pill' }, 'live')), update: set }
}

function note(w) {
    return { el: h('div', { class: `alert alert-light-${w.tone || 'primary'} mb-4` }, h('h5', { class: 'alert-heading' }, w.title), h('p', { class: 'mb-0' }, w.body)) }
}

function gauge(w, data) {
    const target = h('div', { class: 'tp-chart' })
    const el = card(w.title, target)
    if (!window.ApexCharts) return { el }
    const max = w.max || 100
    const pct = (d) => Math.round(Math.min(100, ((d?.[w.field] ?? 0) / max) * 100))
    const instance = new window.ApexCharts(target, {
        chart: { type: 'radialBar', height: w.height || 260, background: 'transparent', fontFamily: 'inherit' },
        series: [pct(data)],
        labels: [w.label || w.field],
        colors: ['#0e7490'],
        plotOptions: {
            radialBar: {
                hollow: { size: '62%' },
                track: { background: 'rgba(127,127,127,.15)' },
                dataLabels: {
                    name: { offsetY: 22, color: '#8a94a6' },
                    value: { offsetY: -12, fontSize: '1.6rem', fontWeight: 700, color: undefined, formatter: () => `${format(current, 'number')}${w.suffix || ''}` },
                },
            },
        },
    })
    let current = data?.[w.field] ?? 0
    const rendered = new Promise((resolve) => requestAnimationFrame(() => instance.render().then(resolve)))
    return {
        el,
        update: (d) => rendered.then(() => { current = d?.[w.field] ?? 0; instance.updateSeries([pct(d)]) }),
        destroy: () => instance.destroy(),
    }
}

export const registry = { stat, chart, table, list, feed, note, gauge }
