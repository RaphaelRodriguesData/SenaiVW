/**
 * Peças comuns da célula robotizada: tarefas animadas (movimento, espera, paralelo) e os
 * movimentos de cada robô (pegar/entregar, ir para home, carro saindo). Usado pela
 * simulação e pelo modo real por eventos, para que os dois mexam os braços do mesmo jeito.
 */
import { Vector3 } from 'three'
import { BANCADA, type RobotId } from '../config/bancada.config'
import { forward, homePose, inverse, wrapPi } from '../sim/kinematics'
import { world, SLOTS, type SlotId, type WorldObject } from '../sim/world'
import { useTwin, type RobotState } from '../store/useTwin'

export const st = () => useTwin.getState()
export const M = BANCADA.movimento
export const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

export class Halt extends Error {}

export type Proc = Generator<Task, void | boolean | string, unknown>
export interface Task {
  update(dt: number): boolean
}




/* ------------------------------------------------------------------ tarefas */

export class Wait implements Task {
  private t = 0
  constructor(private s: number) {}
  update(dt: number) {
    this.t += dt
    return this.t >= this.s
  }
}
export class Until implements Task {
  constructor(private fn: () => boolean) {}
  update() {
    return this.fn()
  }
}

/** Executa vários processos em paralelo; termina quando todos terminam. */
export class Parallel implements Task {
  runners: Runner[]
  constructor(procs: Proc[]) {
    this.runners = procs.map((p) => new Runner(p))
  }
  update(dt: number) {
    for (const r of this.runners) r.tick(dt)
    return this.runners.every((r) => r.done)
  }
}

export class Runner {
  done = false
  private cur: Task | null = null
  constructor(private gen: Proc) {}
  tick(dt: number) {
    let guard = 0
    while (!this.done && guard++ < 50) {
      if (!this.cur) {
        const n = this.gen.next()
        if (n.done) { this.done = true; return }
        this.cur = n.value
      }
      if (this.cur.update(dt)) { this.cur = null; dt = 0 } else return
    }
  }
}

/** Movimento de junta com perfil suave; respeita falhas de servo travado e jog durante pausa. */
export class Move implements Task {
  private from: number[] | null = null
  private t = 0
  private dur = 0
  private stallT = 0
  private epoch = -1
  constructor(private sim: CellBase, private id: RobotId, private to: number[], private factor = 1) {}
  update(dt: number) {
    const live = world.robots[this.id].servos
    if (!this.from || this.epoch !== world.jogEpoch) {
      this.from = live.slice(0, this.to.length)
      this.epoch = world.jogEpoch
      const maxD = Math.max(...this.to.map((v, i) => Math.abs(v - this.from![i])))
      this.dur = Math.max(0.35, maxD / (M.velocidade * this.factor))
      this.t = 0
      this.sim.robotState(this.id, 'MOVING')
    }
    this.t += dt
    let k = Math.min(1, this.t / this.dur)
    if (st().faults.stall === this.id) {
      k = Math.min(k, 0.38)
      this.stallT += dt
      if (this.stallT > this.dur + 1.6) {
        this.sim.fail(this.id, `Servo travado: movimento não concluído em ${(this.dur + 1.6).toFixed(1)} s`, 'ERROR')
      }
    }
    const e = ease(k)
    for (let i = 0; i < this.to.length; i++) live[i] = this.from[i] + (this.to[i] - this.from[i]) * e
    if (k >= 1) {
      this.sim.robotState(this.id, 'WORKING')
      return true
    }
    return false
  }
}


/* ------------------------------------------------------------- célula */

export abstract class CellBase {
  /** Falha durante um movimento: a simulação para a linha; o modo real só registra. */
  abstract fail(id: RobotId | 'SYS', msg: string, level?: 'ERROR' | 'CRITICAL'): never

  robotState(id: RobotId, s: RobotState, task?: string) {
    const cur = st().robots[id]
    if (cur.state === s && (task === undefined || cur.task === task)) return
    st().setRobot(id, task === undefined ? { state: s } : { state: s, task })
  }

  protected *homeProc(id: RobotId): Proc {
    this.robotState(id, 'HOMING', 'Indo para home')
    world.robots[id].magnet = false
    yield new Move(this, id, homePose(id), 0.9)
    this.robotState(id, 'IDLE', 'Em home')
  }

  protected *tool(id: RobotId, on: boolean): Proc {
    const r = world.robots[id]
    if (id === 'R2') {
      const from = r.servos[5]
      const to = on ? M.garraFechada : M.garraAberta
      let t = 0
      yield {
        update: (dt: number) => {
          t += dt
          const k = Math.min(1, t / 0.45)
          r.servos[5] = from + (to - from) * ease(k)
          return k >= 1
        },
      }
    } else {
      r.magnet = on
      yield new Wait(0.25)
    }
  }

  /** Planeja os giros do punho na pega e na entrega para a peça chegar alinhada ao posto. */
  protected planRolls(id: RobotId, obj: WorldObject, pick: Vector3, place: Vector3, slotYaw: number, sym180: boolean) {
    const p0 = inverse(id, pick)
    const q0 = inverse(id, place)
    if (!p0 || !q0) this.fail(id, `Posição fora do alcance do braço (${!p0 ? 'pega' : 'entrega'})`, 'CRITICAL')
    const yp = forward(id, p0!).toolYaw
    const yq = forward(id, q0!).toolYaw
    const probe = forward(id, [...p0!.slice(0, 4), p0![4] + 10]).toolYaw
    const s = Math.sign(wrapPi(probe - yp)) || 1
    let K = wrapPi(slotYaw - obj.yaw - yq + yp)
    if (sym180 && Math.abs(K) > Math.PI / 2) K = wrapPi(K + Math.PI)
    const D = K / s
    return { pickRoll: -D / 2, placeRoll: D / 2 }
  }

  /**
   * Giro do punho para que o eixo dos dedos (toolYaw) fique em `yaw` (módulo 180°, a garra é simétrica).
   * Refina duas vezes pela cinemática direta, porque o punho não está sempre na vertical.
   */
  protected alignRoll(id: RobotId, p: Vector3, yaw: number) {
    const half = (a: number) => { const w = wrapPi(a); return w > Math.PI / 2 ? w - Math.PI : w < -Math.PI / 2 ? w + Math.PI : w }
    const base = inverse(id, p, 0)
    if (!base) this.fail(id, 'Posição fora do alcance do braço', 'CRITICAL')
    const y0 = forward(id, base!).toolYaw
    const probe = forward(id, [...base!.slice(0, 4), base![4] + 10]).toolYaw
    const s = Math.sign(wrapPi(probe - y0)) || 1
    let r = half(yaw - y0) * s
    for (let k = 0; k < 2; k++) {
      const q = inverse(id, p, r)
      if (!q) break
      r += half(yaw - forward(id, q).toolYaw) * s
    }
    return half(r)
  }

  /**
   * Ponto de medição do R1: centro dos 6 furos em volta do LED do dispositivo.
   * As pontas de prova (14 mm abaixo da ponta do braço) entram 6 mm nos furos.
   */
  protected probeTargets() {
    const d = BANCADA.postos.dispositivo
    const a = d.yaw * Math.PI / 180
    const [fx, fz] = d.furosMedicao
    const x = (d.pos[0] + fx * Math.cos(a) + fz * Math.sin(a)) / 1000
    const z = (d.pos[1] - fx * Math.sin(a) + fz * Math.cos(a)) / 1000
    const contact = new Vector3(x, (d.topo - 6 + 14) / 1000, z)
    const above = contact.clone().add(new Vector3(0, M.folgaAproximacao / 1000, 0))
    // fileira de 3 furos ao longo do X local do dispositivo = eixo Z do cabeçote
    const roll = this.alignRoll('R1', contact, a + Math.PI / 2)
    return { above, contact, roll }
  }

  protected ikOrFail(id: RobotId, p: Vector3, roll: number) {
    const s = inverse(id, p, roll)
    if (!s) this.fail(id, 'Posição fora do alcance do braço', 'CRITICAL')
    return s!
  }

  protected *transfer(id: RobotId, obj: WorldObject, slot: SlotId, pickStep: number, placeStep: number, task: [string, string]): Proc {
    const def = SLOTS[slot]
    const pick = world.grabPoint(obj)
    const place = world.slotGrabPoint(slot, obj.kind)
    const up = new Vector3(0, M.folgaAproximacao / 1000, 0)
    // Garra do R2: os dedos fecham sempre nas LATERAIS do case (eixo X local, 74,7 mm),
    // nunca nas diagonais. Nos outros casos, só mantém a orientação entre pega e entrega.
    const { pickRoll, placeRoll } = id === 'R2' && obj.kind === 'battery'
      ? { pickRoll: this.alignRoll(id, pick, obj.yaw + Math.PI / 2), placeRoll: this.alignRoll(id, place, def.yaw + Math.PI / 2) }
      : this.planRolls(id, obj, pick, place, def.yaw, obj.kind === 'battery')

    if (pickStep >= 0) st().set({ step: pickStep })
    this.robotState(id, 'MOVING', task[0])
    if (id === 'R2') yield* this.tool(id, false)
    yield new Move(this, id, this.ikOrFail(id, pick.clone().add(up), pickRoll))
    yield new Move(this, id, this.ikOrFail(id, pick.clone().add(new Vector3(0, 0.004, 0)), pickRoll), 0.45)
    yield new Move(this, id, this.ikOrFail(id, pick, pickRoll), 0.3)
    yield* this.tool(id, true)
    if (world.robots[id].holding !== obj.id) this.fail(id, 'Peça não detectada na ferramenta após a pega', 'ERROR')
    yield new Move(this, id, this.ikOrFail(id, pick.clone().add(up), pickRoll), 0.6)

    if (placeStep >= 0) st().set({ step: placeStep })
    this.robotState(id, 'MOVING', task[1])
    yield new Move(this, id, this.ikOrFail(id, place.clone().add(up), placeRoll))
    yield new Move(this, id, this.ikOrFail(id, place, placeRoll), 0.4)
    yield* this.tool(id, false)
    yield new Wait(0.15)
    yield new Move(this, id, this.ikOrFail(id, place.clone().add(up), placeRoll), 0.6)
  }

  /** O carro pronto sai andando pela frente da bancada (Nano no assoalho) e um assoalho novo aparece. */
  protected *driveAway(): Proc {
    const V = BANCADA.veiculo
    const onCar = [...world.inSlot('chassisBody'), ...world.inSlot('chassisBattery')]
    if (!V.saiAndando) {
      yield new Wait(1.6)
      for (const o of onCar) world.fadeOut(o.id)
      yield new Wait(0.9)
      return
    }
    st().log('LINHA', 'ID. Buzz saindo da bancada')
    const base = onCar.map((o) => o.pos.clone())
    const yaw = BANCADA.postos.chassi.yaw * Math.PI / 180
    const dir = new Vector3(Math.sin(yaw), 0, Math.cos(yaw)).multiplyScalar(-1) // frente do carro
    const dist = V.distancia / 1000
    let t = 0
    yield new Wait(0.8)
    yield {
      update: (dt: number) => {
        t += dt
        const k = Math.min(1, t / V.duracaoS)
        const d = dist * k * k // acelera saindo
        world.car.offset = d
        world.car.wheelAngle += (dt * (2 * dist * k / V.duracaoS)) / 0.02
        onCar.forEach((o, i) => {
          o.pos.copy(base[i]).addScaledVector(dir, d)
          o.opacity = k > 0.6 ? Math.max(0, 1 - (k - 0.6) / 0.4) : 1
        })
        world.car.chassisOpacity = k > 0.6 ? Math.max(0, 1 - (k - 0.6) / 0.4) : 1
        return k >= 1
      },
    }
    for (const o of onCar) world.remove(o.id)
    world.car.offset = 0
    let f = 0
    yield {
      update: (dt: number) => {
        f += dt
        world.car.chassisOpacity = Math.min(1, f / 0.7)
        return f >= 0.7
      },
    }
  }
}
