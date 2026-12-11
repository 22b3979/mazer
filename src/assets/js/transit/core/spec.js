// The layout spec contract: which widget types exist and which props each one needs.
// Kept DOM-free so it can be validated in Node tests and in the Playground editor.

export const WIDGET_SCHEMAS = {
    stat: { required: ['label', 'source', 'field'], optional: ['format', 'icon', 'tone', 'hint'] },
    chart: { required: ['title', 'source', 'chart'], optional: ['x', 'series', 'label', 'value', 'height', 'dualAxis'] },
    table: { required: ['title', 'source', 'columns'], optional: ['link'] },
    list: { required: ['title', 'source', 'label', 'value'], optional: ['sub', 'max', 'format', 'invert'] },
    feed: { required: ['title', 'source'], optional: [] },
    note: { required: ['title', 'body'], optional: ['tone'] },
    gauge: { required: ['title', 'source', 'field'], optional: ['max', 'suffix', 'label', 'height'] },
}

/** localStorage key where the Playground saves a custom layout for the dashboard. */
export const LAYOUT_KEY = 'transitpulse.layout'

export const CHART_KINDS = ['area', 'line', 'bar', 'donut', 'heatmap']

/**
 * Validate a layout spec. Returns a list of human-readable errors (empty = valid).
 * Paths look like "rows[1].widgets[0].source" so the Playground can point at the problem.
 */
export function validateSpec(spec, schemas = WIDGET_SCHEMAS) {
    const errors = []
    if (!spec || typeof spec !== 'object' || Array.isArray(spec)) return ['Spec must be a JSON object']
    if (!Array.isArray(spec.rows)) return ['Spec needs a "rows" array']

    spec.rows.forEach((row, ri) => {
        if (!row || !Array.isArray(row.widgets)) {
            errors.push(`rows[${ri}] needs a "widgets" array`)
            return
        }
        row.widgets.forEach((w, wi) => {
            const path = `rows[${ri}].widgets[${wi}]`
            const schema = schemas[w?.type]
            if (!schema) {
                errors.push(`${path}: unknown type "${w?.type}" (use one of: ${Object.keys(schemas).join(', ')})`)
                return
            }
            for (const key of schema.required) {
                if (w[key] === undefined || w[key] === '') errors.push(`${path}: "${w.type}" needs "${key}"`)
            }
            if (w.col !== undefined && !(Number.isInteger(w.col) && w.col >= 1 && w.col <= 12)) {
                errors.push(`${path}: "col" must be an integer 1-12`)
            }
            if (w.type === 'chart' && w.chart && !CHART_KINDS.includes(w.chart)) {
                errors.push(`${path}: chart must be one of ${CHART_KINDS.join(', ')}`)
            }
            if (w.type === 'table' && w.columns && !Array.isArray(w.columns)) {
                errors.push(`${path}: "columns" must be an array`)
            }
        })
    })
    return errors
}

/**
 * Bootstrap column classes from a 1-12 desktop width. Small widgets (KPI cards) go two-up
 * on phones/tablets; anything wider stacks full-width until the lg breakpoint, so a 8+4
 * row never leaves a half-empty line on a tablet.
 */
export function colClasses(col = 12) {
    const small = col <= 3 ? 6 : 12
    return `col-${small} col-md-${small} col-lg-${col}`
}
