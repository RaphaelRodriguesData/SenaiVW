/** Confere se a garra do R2 fecha nas laterais do case (npx tsx scripts/griptest.ts) */
import { engine } from '../src/data/engine'
import { useTwin } from '../src/store/useTwin'
import { world } from '../src/sim/world'
import { forward } from '../src/sim/kinematics'
const half = (a: number) => { let w = Math.atan2(Math.sin(a), Math.cos(a)); if (w > Math.PI / 2) w -= Math.PI; if (w < -Math.PI / 2) w += Math.PI; return w }
for (let i = 0; i < 360; i++) engine.tick(1 / 60)
engine.source.start()
let prev: string | null = null
let worst = 0
for (let i = 0; i < 60 * 120; i++) {
  engine.tick(1 / 60)
  const r = world.robots.R2
  if (r.holding && r.holding !== prev) {
    const o = world.objects.get(r.holding)!
    const ty = forward('R2', r.servos).toolYaw
    const err = Math.abs(half(ty - (o.yaw + Math.PI / 2))) * 180 / Math.PI
    worst = Math.max(worst, err)
    console.log('pega', o.slot ?? 'garra', 'erro lateral', err.toFixed(1), '°')
  }
  if (!r.holding && prev) {
    const o = world.objects.get(prev)
    if (o) {
      const ty = forward('R2', r.servos).toolYaw
      console.log('solta em', o.slot, 'erro lateral', (Math.abs(half(ty - (o.yaw + Math.PI / 2))) * 180 / Math.PI).toFixed(1), '° · altura', (o.pos.y * 1000).toFixed(1), 'mm')
    }
  }
  prev = r.holding
}
console.log('produzidos', useTwin.getState().counters.produced, 'pior erro', worst.toFixed(1))
