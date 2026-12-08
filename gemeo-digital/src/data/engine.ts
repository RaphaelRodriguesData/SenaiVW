/** Liga a fonte de dados ativa ao relógio da cena e sincroniza o store da HMI a 10 Hz. */
import { ROBOT_IDS } from '../config/bancada.config'
import { world } from '../sim/world'
import { useTwin } from '../store/useTwin'
import type { DataSource } from './DataSource'
import { SimulationSource } from './SimulationSource'
import { WebSocketSource } from './WebSocketSource'

let source: DataSource = new SimulationSource()
let acc = 0

export const engine = {
  get source() {
    return source
  },
  get sim(): SimulationSource | null {
    return source instanceof SimulationSource ? source : null
  },
  setMode(mode: 'SIM' | 'REAL') {
    if (source.kind === mode) return
    source.dispose()
    world.clearAll()
    useTwin.getState().set({ mode, step: -1, testState: 'IDLE', cells: [0, 0, 0, 0, 0, 0] })
    source = mode === 'SIM' ? new SimulationSource() : new WebSocketSource(useTwin.getState().ws.url)
    useTwin.getState().log('SYS', mode === 'SIM' ? 'Modo SIMULAÇÃO' : 'Modo REAL (WebSocket)')
  },
  tick(realDt: number) {
    const dt = Math.min(realDt, 0.1)
    const sim = source.kind === 'SIM' ? dt * useTwin.getState().speed : dt
    source.tick(sim)
    world.update(sim)
    acc += realDt
    if (acc > 0.1) {
      acc = 0
      const s = useTwin.getState()
      const robots = { ...s.robots }
      for (const id of ROBOT_IDS) {
        const r = world.robots[id]
        robots[id] = { ...robots[id], servos: r.servos.map((v) => Math.round(v)), magnet: r.magnet, holding: !!r.holding }
      }
      const cradle = world.inSlot('device').length
      s.set({ robots, counters: s.counters.cradle === cradle ? s.counters : { ...s.counters, cradle } })
    }
  },
}

/** Relógio próprio: a simulação continua mesmo com a cena 3D escondida (página Dados). */
let last = performance.now()
function loop(now: number) {
  engine.tick((now - last) / 1000)
  last = now
  requestAnimationFrame(loop)
}
if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(loop)
