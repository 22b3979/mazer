// TransitPulse mock backend: REST resources + a WebSocket live feed.
// Run: npm run api  (port 3001). In dev, Vite proxies /api and /ws here.
import express from 'express'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { WebSocketServer } from 'ws'
import { createState, select } from '../src/assets/js/transit/core/transforms.js'
import { tick } from '../src/assets/js/transit/core/simulate.js'
import { ask } from '../src/assets/js/transit/core/copilot.js'

const PORT = Number(process.env.PORT) || 3001
const TICK_MS = Number(process.env.TICK_MS) || 4000
const seed = JSON.parse(readFileSync(new URL('../src/static/data/transit.json', import.meta.url), 'utf8'))
const state = createState(seed)

const app = express()
app.use(express.json())

app.get('/api/health', (_req, res) => res.json({ ok: true, updatedAt: state.updatedAt }))

app.post('/api/copilot', (req, res) => {
    const q = req.body?.q
    if (typeof q !== 'string' || q.length > 300) return res.status(400).json({ error: 'Body must be { q: string } (max 300 chars)' })
    res.json(ask(state, q))
})

// One generic resource route; the shared select() decides what exists.
app.get('/api/:source', (req, res) => {
    const data = select(state, req.params.source, req.query)
    if (data === undefined) return res.status(404).json({ error: `Unknown resource "${req.params.source}"` })
    res.json(data)
})

// Serve the built dashboard too, so `npm start` is a one-process demo.
app.use(express.static(fileURLToPath(new URL('../dist', import.meta.url))))

const server = createServer(app)
const wss = new WebSocketServer({ server, path: '/ws' })

wss.on('connection', (socket) => {
    socket.send(JSON.stringify({ type: 'hello', updatedAt: state.updatedAt, tickMs: TICK_MS }))
})

// The socket only says *what* changed; clients re-read those resources over REST.
// Keeps one source of truth (the REST API) and tiny socket messages.
setInterval(() => {
    const { changed, incident } = tick(state)
    const msg = JSON.stringify({ type: 'tick', changed, incident, updatedAt: state.updatedAt })
    for (const client of wss.clients) if (client.readyState === 1) client.send(msg)
}, TICK_MS)

server.listen(PORT, () => console.log(`TransitPulse API on http://localhost:${PORT} (ws: /ws, tick ${TICK_MS}ms)`))
