# TransitPulse: a JSON-driven city transit monitor built on Mazer

**Live demo:** https://22b3979.github.io/mazer/ (static hosting, so it runs in in-browser simulation mode; run `npm start` locally for the Express + WebSocket backend)

A customised fork of [Mazer](https://github.com/zuramai/mazer) (Bootstrap 5, MIT) that monitors bus, metro and rail across a city: ridership, delays, congestion hotspots, live incidents, and a Copilot that answers questions like *"which route is most delayed right now?"*

The Operations dashboard is **described in JSON** (`src/static/data/dashboard.layout.json`) and rendered to DOM by a small widget engine. You can edit that JSON live in a Monaco-powered Layout Playground.

![Operations](docs/screenshots/operations.jpg)

## Setup

Requires Node 18+.

```bash
npm install --legacy-peer-deps   # Mazer's older plugins have peer conflicts
npm run api                      # Express + WebSocket API on :3001
npm run dev                      # Vite dev server (proxies /api and /ws to :3001)
npm test                         # unit tests (node:test, no extra deps)
```

One-process production demo: `npx vite build && npm start`, then open http://localhost:3001.

Static hosting also works: serve `dist/` anywhere (e.g. GitHub Pages). If the API is unreachable, the app loads `data/transit.json` and runs the same logic and live simulation in the browser.

## What changed

| Area | Change |
|---|---|
| Pages | Operations (`index.html`), Routes, Route detail (`route.html?id=`), Live Map, Incidents, Analytics, Copilot, Layout Playground. Original dashboard kept as `mazer-dashboard.html`. |
| Data | `src/static/data/transit.json` (14 routes, 10 stations, 8 geo-located hotspots, hourly/weekly demand, revenue, incidents) and two UI specs: `dashboard.layout.json`, `analytics.layout.json`. |
| Backend | `server/index.js`: Express REST (`GET /api/:source`, `POST /api/incidents`, `POST /api/copilot`) + `ws` live feed on `/ws`. |
| Frontend JS | `src/assets/js/transit/`: data layer, renderer, widget registry, page scripts. ES modules, no framework. |
| Theme | Primary token `$blue` changed to transit teal in `_variables.scss` (light + dark); text brand mark; `pages/transit.scss`. |
| Navigation | `sidebar-items.json`: new TransitPulse section; Mazer's component pages kept below it. |
| Build | `vite.config.js`: dev proxy for `/api` and `/ws`; title changed. |

## How it works

```
transit.json ──► core/ (pure JS: select, tick, ask, validateSpec)
                    │                         │
           server/index.js              data.js (browser)
           REST + WebSocket   ◄─fetch─   server mode | local fallback
                                              │
dashboard.layout.json ──► renderer.js ──► components.js ──► Bootstrap DOM
```

- **One source of logic.** `src/assets/js/transit/core/` has no DOM and no I/O. The Express server and the browser fallback import the same `select()`, `tick()` and `ask()`, so both modes give identical answers, and the logic is unit-tested in Node.
- **REST for data, WebSocket for "something changed".** Every 4 s the server advances the simulation and broadcasts `{ changed: ['routes', 'stats', …] }`. Widgets bound to those sources re-fetch over REST. Socket messages stay tiny and there is one source of truth.
- **Layout spec.** Each widget is `{ type, col, source, …props }`. `source` reads like a REST path (`"routes?sort=avgDelayMin&order=desc&limit=6"`). `validateSpec()` checks the spec against a schema and reports exact paths (`rows[1].widgets[0]: "stat" needs "field"`). A failing widget renders an inline error without breaking the page.
- **Widgets:** `stat`, `chart` (area/line/bar/donut/heatmap, optional `dualAxis`), `gauge`, `table` (cell renderers: `mode`, `delay`, `load`, `routeLink`, …), `list` (optional `invert`), `feed`, `note`. To add a type, write a function in `components.js` and add its schema in `core/spec.js`.
- **Three ways to make a page with the same engine:** Operations loads a JSON file (editable in the Playground), Analytics is *only* a JSON file plus the generic `layout-page.js`, and Route detail generates its spec in code at runtime.
- **Copilot.** A deterministic intent matcher (keywords/regex) over live state: most/least delayed, crowding by mode, hotspots, route lookup (`"340"`, `"aqua line"`), mode comparison, peak hour, incidents. It returns the answer text, the rows it used, and the intent name. No LLM or API key. `ask()` is the seam for adding one.
- **Incidents.** The report form validates in the browser for instant feedback; the server re-validates with the same `addIncident()` rules, answers `422` with field-level errors or `201`, and broadcasts the new incident to every client.
- **Safety.** All rendering goes through `dom.js`'s `h()` helper with `textContent`, never `innerHTML`, so JSON typed into the Playground cannot inject markup. `POST /api/copilot` validates its body.

## API

| Method | Path | Notes |
|---|---|---|
| GET | `/api/stats` | City KPIs (ridership-weighted delay and on-time %) |
| GET | `/api/routes` | `q`, `mode`, `status`, `sort`, `order`, `limit`, or `page` + `pageSize` for paged results |
| GET | `/api/modes`, `/api/hourlyLoad`, `/api/weeklyOnTime` | Chart data |
| GET | `/api/hotspots`, `/api/stations` | `limit` |
| GET | `/api/incidents` | `severity`, `routeId`, `limit` |
| GET | `/api/route?id=`, `/api/history?id=` | One route; its rolling delay/load trend |
| GET | `/api/dailyRidership`, `/api/revenue` | Analytics data |
| POST | `/api/incidents` | `{ routeId, severity, message }` → `201` or `422 { errors }` |
| POST | `/api/copilot` | `{ "q": "which route is most delayed?" }` |
| WS | `/ws` | `{ type: "tick", changed: [...], incident }` |

All data is synthetic and for demonstration only.
