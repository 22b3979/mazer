// Generic page controller: renders whatever layout JSON the mount element points at.
// A new dashboard page = one HTML shell + one JSON file. No new JavaScript.
//   <section data-layout="data/analytics.layout.json"></section>
import { get, subscribe } from '../data.js'
import { renderLayout } from '../renderer.js'
import { mountLiveStatus } from '../live.js'

async function main() {
    mountLiveStatus()
    const mount = document.querySelector('[data-layout]')
    const spec = await (await fetch(mount.dataset.layout)).json()
    const view = renderLayout(spec, mount, { get })
    subscribe((e) => { if (e.type === 'tick') view.refresh(e.changed) })
}

main()
