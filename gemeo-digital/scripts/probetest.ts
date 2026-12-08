/** Confere se as 6 pontas do R1 caem nos 6 furos do dispositivo (npx tsx scripts/probetest.ts) */
import { Vector3 } from 'three'
import { engine } from '../src/data/engine'
import { world } from '../src/sim/world'
import { forward } from '../src/sim/kinematics'
import { BANCADA } from '../src/config/bancada.config'
const d = BANCADA.postos.dispositivo
const a = d.yaw * Math.PI / 180
const holes = [[-7.65, 56.4], [7.65, 56.4], [-7.65, 67.8], [7.65, 67.8], [-15.3, 62.1], [15.3, 62.1]].map(([x, z]) =>
  new Vector3(d.pos[0] + x * Math.cos(a) + z * Math.sin(a), 0, d.pos[1] - x * Math.sin(a) + z * Math.cos(a)))
const pins: [number, number][] = [[-5.7, -7.65], [-5.7, 7.65], [5.7, -7.65], [5.7, 7.65], [0, -15.3], [0, 15.3]]
for (let i = 0; i < 360; i++) engine.tick(1 / 60)
engine.source.start()
for (let i = 0; i < 60 * 30; i++) {
  engine.tick(1 / 60)
  if (world.robots.R1.magnet) {
    const f = forward('R1', world.robots.R1.servos)
    const tip = f.tip.clone().multiplyScalar(1000)
    const Z = new Vector3(Math.sin(f.toolYaw), 0, Math.cos(f.toolYaw))
    const Y = new Vector3().crossVectors(Z, f.toolDir).normalize()
    const P = pins.map(([y, z]) => tip.clone().addScaledVector(Y, y).addScaledVector(Z, z))
    const err = P.map((p) => Math.min(...holes.map((h) => Math.hypot(p.x - h.x, p.z - h.z))))
    console.log('ponta do braço y =', tip.y.toFixed(1), 'mm · erro de cada ponta até o furo (mm):', err.map((e) => e.toFixed(1)).join(' '))
    break
  }
}
