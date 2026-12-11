// Tiny hyperscript helper. Everything user- or data-provided goes in via textContent,
// never innerHTML, so a layout typed into the Playground cannot inject markup.

export function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs || {})) {
        if (value === undefined || value === null || value === false) continue
        if (key === 'class') el.className = value
        else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value)
        else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2), value)
        else el.setAttribute(key, value === true ? '' : value)
    }
    for (const child of children.flat(Infinity)) {
        if (child === undefined || child === null || child === false) continue
        el.append(child instanceof Node ? child : document.createTextNode(String(child)))
    }
    return el
}

export const icon = (name) => h('i', { class: `bi bi-${name}` })

export const formatters = {
    compact: (n) => new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(n),
    number: (n) => Number(n).toLocaleString('en-IN'),
    percent: (n) => `${n}%`,
    minutes: (n) => `${n} min`,
    raw: (n) => String(n),
}

export const format = (value, kind = 'raw') => (formatters[kind] || formatters.raw)(value)
