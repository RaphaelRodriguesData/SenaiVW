/** Procura interferências (braço × peças, braço × braço, peça carregada × postos): npx tsx scripts/collide.ts */
import { Matrix4, Vector3 } from 'three'
import { engine } from '../src/data/engine'
import { useTwin } from '../src/store/useTwin'
import { world } from '../src/sim/world'
import { ARM, rootMatrix, servoToDelta } from '../src/sim/kinematics'
import { BANCADA, ROBOT_IDS, type RobotId } from '../src/config/bancada.config'

const P = BANCADA.postos
const D2R = Math.PI / 180
const T3 = (v: Vector3) => new Matrix4().makeTranslation(v.x, v.y, v.z)

/** Pontos do braço em mm (mundo): ombro, cotovelo, punho, ponta. */
function joints(id: RobotId, servos: number[]) {
  const d = servoToDelta(id, servos)
  const m0 = rootMatrix(id).multiply(T3(ARM.base)).multiply(new Matrix4().makeRotationY(d[0]))
  const m1 = m0.clone().multiply(T3(ARM.shoulder.clone().sub(ARM.base))).multiply(new Matrix4().makeRotationZ(-d[1]))
  const m2 = m1.clone().multiply(T3(ARM.elbow.clone().sub(ARM.shoulder))).multiply(new Matrix4().makeRotationZ(-d[2]))
  const m3 = m2.clone().multiply(T3(ARM.wrist.clone().sub(ARM.elbow))).multiply(new Matrix4().makeRotationZ(-d[3])).multiply(new Matrix4().makeRotationX(d[4]))
  const o = (m: Matrix4) => new Vector3().applyMatrix4(m).multiplyScalar(1000)
  const tip = ARM.tip.clone().sub(ARM.wrist).applyMatrix4(m3).multiplyScalar(1000)
  return [o(m1), o(m2), o(m3), tip]
}

interface Box { name: string; c: Vector3; h: Vector3; yaw: number } // mm
function box(name: string, x: number, y0: number, z: number, sx: number, sy: number, sz: number, yawDeg: number): Box {
  return { name, c: new Vector3(x, y0 + sy / 2, z), h: new Vector3(sx / 2, sy / 2, sz / 2), yaw: yawDeg * D2R }
}
function distBox(p: Vector3, b: Box) {
  const d = p.clone().sub(b.c)
  const c = Math.cos(-b.yaw), s = Math.sin(-b.yaw)
  const lx = d.x * c + d.z * s, lz = -d.x * s + d.z * c
  const q = new Vector3(Math.abs(lx) - b.h.x, Math.abs(d.y) - b.h.y, Math.abs(lz) - b.h.z)
  const out = new Vector3(Math.max(q.x, 0), Math.max(q.y, 0), Math.max(q.z, 0)).length()
  return out + Math.min(Math.max(q.x, q.y, q.z), 0)
}
function segPts(a: Vector3, b: Vector3, step = 4) {
  const n = Math.max(1, Math.ceil(a.distanceTo(b) / step))
  return Array.from({ length: n + 1 }, (_, i) => a.clone().lerp(b, i / n))
}
function segSeg(a: Vector3, b: Vector3, c: Vector3, d: Vector3) {
  let m = Infinity
  for (const p of segPts(a, b, 6)) for (const q of segPts(c, d, 6)) m = Math.min(m, p.distanceTo(q))
  return m
}

const fixtures: Box[] = [
  box('dispositivo', P.dispositivo.pos[0], 0, P.dispositivo.pos[1], 115, 35, 169, P.dispositivo.yaw),
  box('assoalho', P.chassi.pos[0], 0, P.chassi.pos[1], 108.5, 3, 284.8, P.chassi.yaw),
  box('capa (2º andar)', P.chassi.pos[0], 43, P.chassi.pos[1], 90, 3, 261.7, P.chassi.yaw),
  ...[[-38, -36.3], [38, -36.3], [-38, 41.7], [38, 41.7]].map(([x, z], i) => {
    const a = P.chassi.yaw * D2R
    return box(`pino-guia ${i + 1}`, P.chassi.pos[0] + x * Math.cos(a) + z * Math.sin(a), 0, P.chassi.pos[1] - x * Math.sin(a) + z * Math.cos(a), 9, 43, 9, 0)
  }),
  box('berço carroceria', P.berçoCarroceria.pos[0], 0, P.berçoCarroceria.pos[1], 95, 10, 89, P.berçoCarroceria.yaw),
  box('descarte', P.descarte.pos[0], 0, P.descarte.pos[1], 60, 8, 60, P.descarte.yaw),
]
const R_LINK = 16, R_TOOL = 11

const worst = new Map<string, { pen: number; t: number; step: number; task: string }>()
function hit(key: string, pen: number, t: number, task: string) {
  if (pen < 3) return
  const w = worst.get(key)
  if (!w || pen > w.pen) worst.set(key, { pen, t, step: useTwin.getState().step, task })
}

const s = useTwin.getState
for (let i = 0; i < 360; i++) engine.tick(1 / 60)
engine.source.start()
const dt = 1 / 60
let t = 0
for (let i = 0; i < 60 * 150; i++) {
  engine.tick(dt); t += dt
  if (i % 3) continue
  const J: Record<string, Vector3[]> = {}
  for (const id of ROBOT_IDS) J[id] = joints(id, world.robots[id].servos)
  for (const id of ROBOT_IDS) {
    const [sh, el, wr, tp] = J[id]
    const task = s().robots[id].task ?? ''
    const links: [string, Vector3, Vector3, number][] = [['braço', sh, el, R_LINK], ['antebraço', el, wr, R_LINK], ['ferramenta', wr, tp, R_TOOL]]
    for (const [ln, a, b, r] of links) {
      for (const f of fixtures) {
        let m = Infinity
        for (const p of segPts(a, b)) m = Math.min(m, distBox(p, f))
        if (ln === 'ferramenta' && m > -12) continue // a ferramenta encosta de propósito
        hit(`${id} ${ln} × ${f.name}`, r - m, t, task)
      }
      // mesa
      hit(`${id} ${ln} × mesa`, r - Math.min(a.y, b.y), t, task)
      // peças paradas (não seguradas por este robô)
      for (const o of world.objects.values()) {
        if (o.holder === id || o.fade === -1) continue
        const sz = o.kind === 'battery' ? [74.7, 22, 79.5] : [129, 111, 309]
        const bx = box(o.kind === 'battery' ? 'bateria' : 'carroceria', o.pos.x * 1000, o.pos.y * 1000, o.pos.z * 1000, sz[0], sz[1], sz[2], o.yaw / D2R)
        let m = Infinity
        for (const p of segPts(a, b)) m = Math.min(m, distBox(p, bx))
        if (ln === 'ferramenta' && m > -12) continue
        hit(`${id} ${ln} × ${bx.name} (${o.slot ?? o.holder ?? 'solta'})`, r - m, t, task)
      }
    }
    for (const other of ROBOT_IDS) {
      if (other <= id) continue
      const [, e2, w2, t2] = J[other]
      const segsA = [[sh, el], [el, wr], [wr, tp]], segsB = [[J[other][0], e2], [e2, w2], [w2, t2]]
      let m = Infinity
      for (const [a, b] of segsA) for (const [c, d] of segsB) m = Math.min(m, segSeg(a, b, c, d))
      hit(`${id} × ${other}`, 2 * R_LINK - m, t, task)
    }
  }
  // peça carregada × postos e outros braços
  for (const o of world.objects.values()) {
    if (!o.holder) continue
    const sz = o.kind === 'battery' ? [74.7, 22, 79.5] : [129, 111, 309]
    const bx = box('x', o.pos.x * 1000, o.pos.y * 1000, o.pos.z * 1000, sz[0], sz[1], sz[2], o.yaw / D2R)
    for (const f of fixtures) {
      const corners: Vector3[] = []
      for (const sx of [-1, 1]) for (const sy of [0, 1]) for (const sz2 of [-1, 1]) {
        const lx = sx * bx.h.x, lz = sz2 * bx.h.z
        corners.push(new Vector3(bx.c.x + lx * Math.cos(bx.yaw) + lz * Math.sin(bx.yaw), o.pos.y * 1000 + sy * sz[1] * 0.98 + 1, bx.c.z - lx * Math.sin(bx.yaw) + lz * Math.cos(bx.yaw)))
      }
      corners.push(new Vector3(bx.c.x, o.pos.y * 1000 + 1, bx.c.z))
      const m = Math.min(...corners.map((p) => distBox(p, f)))
      hit(`${o.kind === 'battery' ? 'bateria' : 'carroceria'} levada por ${o.holder} × ${f.name}`, -m, t, s().robots[o.holder].task ?? '')
    }
    for (const id of ROBOT_IDS) {
      if (id === o.holder) continue
      const [sh, el, wr, tp] = J[id]
      let m = Infinity
      for (const [a, b] of [[sh, el], [el, wr], [wr, tp]]) for (const p of segPts(a, b)) m = Math.min(m, distBox(p, bx))
      hit(`${o.kind === 'battery' ? 'bateria' : 'carroceria'} levada por ${o.holder} × braço ${id}`, R_LINK - m, t, s().robots[o.holder].task ?? '')
    }
  }
}
console.log('ciclos:', s().counters.produced)
const rows = [...worst.entries()].sort((a, b) => b[1].pen - a[1].pen)
for (const [k, v] of rows) console.log(`${v.pen.toFixed(0).padStart(4)} mm  ${k}  · etapa ${v.step} · t=${v.t.toFixed(1)}s · ${v.task}`)
