/**
 * Cinemática do braço de 4+1 GDL (base, braço, antebraço, punho pitch, punho yaw).
 *
 * A geometria vem do CAD "Robotic Arm.iam" (unidades em cm, Y para cima),
 * com o braço esticado para -X na pose de referência, em que todos os servos ficam em 90°.
 * A mesma cadeia de transformações é usada pela cena 3D e pela simulação,
 * então o que se vê é exatamente o que a simulação calcula.
 */
import { Matrix4, Vector3, MathUtils } from 'three'
import { BANCADA, type RobotId, robotConfig } from '../config/bancada.config'

const D2R = MathUtils.DEG2RAD

/** Pivôs do CAD (cm). */
export const ARM = {
  base: new Vector3(16.711, 19.26, -4.962),
  shoulder: new Vector3(15.374, 25.943, -4.561),
  elbow: new Vector3(12.277, 37.536, -4.804),
  wrist: new Vector3(3.5, 39.48, -3.88),
  tip: new Vector3(-8.06, 39.194, -4.795),
  bottomY: 13.30751,
  scale: 0.01, // cm -> m
}

/** Coordenadas planares (r, y) de cada pivô relativas ao eixo da base, em cm. */
function planar(p: Vector3) {
  return { r: ARM.base.x - p.x, y: p.y }
}
const S = planar(ARM.shoulder)
const E = planar(ARM.elbow)
const W = planar(ARM.wrist)
const T = planar(ARM.tip)
const seg = (a: { r: number; y: number }, b: { r: number; y: number }) => ({
  len: Math.hypot(b.r - a.r, b.y - a.y),
  ang: Math.atan2(b.y - a.y, b.r - a.r),
})
const L1 = seg(S, E)
const L2 = seg(E, W)
const L3 = seg(W, T)

/** Servos 0..4 (graus) -> deltas de junta (rad), considerando sentido de montagem. */
export function servoToDelta(id: RobotId, servos: number[]) {
  const s = robotConfig(id).sentido
  return [0, 1, 2, 3, 4].map((i) => (servos[i] - 90) * s[i] * D2R)
}
export function deltaToServo(id: RobotId, d: number[]) {
  const s = robotConfig(id).sentido
  return d.map((v, i) => 90 + (v / D2R) * s[i])
}

/** Pontos de trabalho de cada robô, usados para orientar a base (servo 90° aponta para o centro deles). */
function workCentroid(id: RobotId): [number, number] {
  const p = BANCADA.postos
  const pts: [number, number][] =
    id === 'R1' ? [p.dispositivo.pos, [p.dispositivo.pos[0], p.dispositivo.pos[1] + 40]]
    : id === 'R2' ? [p.dispositivo.pos, p.descarte.pos, p.chassi.pos]
    : [p.chassi.pos, p.berçoCarroceria.pos]
  return [pts.reduce((a, b) => a + b[0], 0) / pts.length, pts.reduce((a, b) => a + b[1], 0) / pts.length]
}

export function mountYaw(id: RobotId) {
  const [cx, cz] = workCentroid(id)
  const [px, pz] = robotConfig(id).pos
  // o braço aponta para -X local; queremos -X local na direção (dx, dz)
  return Math.atan2(cz - pz, -(cx - px))
}

/** Matriz do referencial do robô (metros, mundo) até o referencial do CAD (cm). */
export function rootMatrix(id: RobotId) {
  const [px, pz] = robotConfig(id).pos
  return new Matrix4()
    .makeTranslation(px / 1000, 0, pz / 1000)
    .multiply(new Matrix4().makeRotationY(mountYaw(id)))
    .multiply(new Matrix4().makeScale(ARM.scale, ARM.scale, ARM.scale))
    .multiply(new Matrix4().makeTranslation(-ARM.base.x, -ARM.bottomY, -ARM.base.z))
}

const tmp = new Matrix4()
function T3(v: Vector3) {
  return tmp.clone().makeTranslation(v.x, v.y, v.z)
}

/** Cinemática direta: posição da ponta (m, mundo) e eixo lateral da ferramenta. */
export function forward(id: RobotId, servos: number[]) {
  const d = servoToDelta(id, servos)
  const m = rootMatrix(id)
    .multiply(T3(ARM.base))
    .multiply(new Matrix4().makeRotationY(d[0]))
    .multiply(T3(ARM.shoulder.clone().sub(ARM.base)))
    .multiply(new Matrix4().makeRotationZ(-d[1]))
    .multiply(T3(ARM.elbow.clone().sub(ARM.shoulder)))
    .multiply(new Matrix4().makeRotationZ(-d[2]))
    .multiply(T3(ARM.wrist.clone().sub(ARM.elbow)))
    .multiply(new Matrix4().makeRotationZ(-d[3]))
    .multiply(new Matrix4().makeRotationX(d[4]))
  const tip = ARM.tip.clone().sub(ARM.wrist).applyMatrix4(m)
  const origin = new Vector3().applyMatrix4(m)
  const zAxis = new Vector3(0, 0, 1).applyMatrix4(m).sub(origin).normalize()
  const xAxis = new Vector3(-1, 0, 0).applyMatrix4(m).sub(origin).normalize() // direção da ferramenta
  return { tip, toolYaw: Math.atan2(zAxis.x, zAxis.z), toolDir: xAxis, matrix: m }
}

export const wrapPi = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/**
 * Cinemática inversa: leva a ponta da ferramenta até `target` (m, mundo).
 * Tenta a ferramenta o mais vertical possível (apontando para baixo) e vai inclinando
 * até achar uma solução dentro dos limites dos servos. `rollDelta` é o giro do punho yaw (rad).
 */
export function inverse(id: RobotId, target: Vector3, rollDelta = 0): number[] | null {
  const inv = rootMatrix(id).invert()
  const p = target.clone().applyMatrix4(inv) // em cm, referencial do CAD
  const dx = p.x - ARM.base.x
  const dz = p.z - ARM.base.z
  const d0 = Math.atan2(dz, -dx)
  const r = Math.hypot(dx, dz)
  const lim = robotConfig(id).limites
  const ok = (servo: number[]) => servo.every((v, i) => v >= lim[i][0] - 1e-6 && v <= lim[i][1] + 1e-6)

  for (let deg = -90; deg <= 10; deg += 5) {
    const e3 = deg * D2R
    const wr = r - L3.len * Math.cos(e3)
    const wy = p.y - L3.len * Math.sin(e3)
    const vx = wr - S.r
    const vy = wy - S.y
    const D = Math.hypot(vx, vy)
    if (D > L1.len + L2.len - 1e-4 || D < Math.abs(L1.len - L2.len) + 1e-4) continue
    const a = Math.acos((L1.len ** 2 + D ** 2 - L2.len ** 2) / (2 * L1.len * D))
    const e1 = Math.atan2(vy, vx) + a // cotovelo para cima
    const er = S.r + L1.len * Math.cos(e1)
    const ey = S.y + L1.len * Math.sin(e1)
    const e2 = Math.atan2(wy - ey, wr - er)
    const d1 = e1 - L1.ang
    const d2 = e2 - L2.ang - d1
    const d3 = e3 - L3.ang - d1 - d2
    const servo = deltaToServo(id, [d0, d1, d2, d3, rollDelta])
    if (ok(servo)) return servo.map((v) => Math.round(v * 10) / 10)
  }
  return null
}

/** Pose de repouso: ferramenta para baixo, recolhida e alta, apontando para o centro de trabalho. */
export function homePose(id: RobotId): number[] {
  const root = rootMatrix(id)
  const front = new Vector3(ARM.base.x - 14, ARM.bottomY + 21, ARM.base.z).applyMatrix4(root)
  return inverse(id, front) ?? [90, 90, 90, 90, 90]
}
