// The JSON -> DOM engine. Takes a layout spec, fetches each widget's data source,
// renders it through the registry and keeps it live when the data layer says a source changed.

import { h } from './dom.js'
import { registry as defaultRegistry } from './components.js'
import { validateSpec, colClasses } from './core/spec.js'
import { parseSource } from './core/transforms.js'

function errorCard(message) {
    return h('div', { class: 'alert alert-light-danger' }, h('i', { class: 'bi bi-exclamation-triangle' }), ` ${message}`)
}

/**
 * renderLayout(spec, mount, { get, registry }) -> { errors, refresh(changed), destroy() }
 * - get(src): async data getter (REST or local fallback, see data.js)
 * - one failing widget shows an inline error and never breaks the rest of the page
 */
export function renderLayout(spec, mount, { get, registry = defaultRegistry }) {
    const errors = validateSpec(spec)
    mount.replaceChildren()
    if (errors.length) {
        mount.append(h('div', { class: 'alert alert-danger' },
            h('strong', {}, 'Layout spec has problems:'),
            h('ul', { class: 'mb-0 mt-2' }, errors.map((e) => h('li', {}, e)))))
        return { errors, refresh() {}, destroy() {} }
    }

    const instances = []
    for (const row of spec.rows) {
        const rowEl = h('div', { class: 'row' })
        if (row.title) mount.append(h('h5', { class: 'tp-row-title' }, row.title))
        for (const widget of row.widgets) {
            const col = h('div', { class: colClasses(widget.col) },
                h('div', { class: 'card tp-card tp-skeleton' }, h('div', { class: 'card-body' }, h('span', { class: 'placeholder col-6' }), h('span', { class: 'placeholder col-8 mt-2' }))))
            rowEl.append(col)
            const inst = { widget, col, source: widget.source ? parseSource(widget.source).source : null }
            instances.push(inst)
            mountWidget(inst)
        }
        mount.append(rowEl)
    }

    async function mountWidget(inst) {
        try {
            const data = inst.source ? await get(inst.widget.source) : null
            const out = registry[inst.widget.type](inst.widget, data)
            inst.update = out.update
            inst.destroy = out.destroy
            inst.col.replaceChildren(out.el)
        } catch (err) {
            inst.col.replaceChildren(errorCard(`${inst.widget.type} "${inst.widget.title || inst.widget.label || ''}": ${err.message}`))
        }
    }

    return {
        errors,
        /** Re-read only the widgets whose source is in `changed`. */
        async refresh(changed) {
            await Promise.all(instances
                .filter((i) => i.source && changed.includes(i.source) && i.update)
                .map(async (i) => {
                    try { i.update(await get(i.widget.source)) } catch { /* keep last good data */ }
                }))
        },
        destroy() {
            instances.forEach((i) => i.destroy?.())
        },
    }
}
