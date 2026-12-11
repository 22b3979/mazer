// Validation + creation of user-reported incidents. Shared by POST /api/incidents and the
// browser fallback, so the form gets exactly the same error messages in both modes.

export const SEVERITIES = ['low', 'medium', 'high']

/**
 * Validate a report and, if valid, add it to state.
 * Returns { incident } on success or { errors: { field: message } } on failure.
 */
export function addIncident(state, input = {}, now = new Date()) {
    const errors = {}
    const routeId = String(input.routeId ?? '').trim()
    const severity = String(input.severity ?? '').trim()
    const message = String(input.message ?? '').trim()

    if (!state.routes.some((r) => r.id === routeId)) errors.routeId = 'Pick a route from the list'
    if (!SEVERITIES.includes(severity)) errors.severity = `Severity must be one of ${SEVERITIES.join(', ')}`
    if (message.length < 5 || message.length > 140) errors.message = 'Describe the incident in 5-140 characters'
    if (Object.keys(errors).length) return { errors }

    const incident = {
        id: `R-${now.getTime()}`,
        time: now.toTimeString().slice(0, 5),
        routeId,
        severity,
        message,
        source: 'reported',
    }
    state.incidents = [incident, ...state.incidents].slice(0, 50)
    return { incident }
}
