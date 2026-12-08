/**
 * Estado "vivo" da bancada, atualizado a cada quadro (fora do React para não re-renderizar a 60 fps).
 * Tanto a simulação quanto o WebSocket escrevem aqui; a cena 3D só lê.
 */
import { Vector3 } from 'three'
import { BANCADA, ROBOT_IDS, type RobotId } from '../config/bancada.config'
import { forward, homePose, wrapPi } from './kinematics'

export type ObjKind = 'battery' | 'body'
/** Centro entre os 4 pinos-guia do assoalho, onde o case de pilhas assenta. */
function encaixeChassi() {
  const c = BANCADA.postos.chassi
  const a = c.yaw * Math.PI / 180
  const [ex, ez] = c.encaixeBateria
  return new Vector3(
    (c.pos[0] + ex * Math.cos(a) + ez * Math.sin(a)) / 1000,
    (c.elevacao + c.alturaDeck) / 1000,
    (c.pos[1] - ex * Math.sin(a) + ez * Math.cos(a)) / 1000,
  )
}

/** Centro do rebaixo do dispositivo (onde o case de pilhas encaixa), no mundo. */
function encaixeDispositivo() {
  const d = BANCADA.postos.dispositivo
  const a = d.yaw * Math.PI / 180
  const [ex, ez] = d.encaixe
  return new Vector3(
    (d.pos[0] + ex * Math.cos(a) + ez * Math.sin(a)) / 1000,
    d.alturaApoio / 1000,
    (d.pos[1] - ex * Math.sin(a) + ez * Math.cos(a)) / 1000,
  )
}

export type SlotId = 'device' | 'reject' | 'chassisBattery' | 'bodyCradle' | 'chassisBody'

export interface WorldObject {
  id: string
  kind: ObjKind
  pos: Vector3 // centro da base, metros
  yaw: number
  holder: RobotId | null
  rel: number // yaw relativo à ferramenta enquanto preso
  slot: SlotId | null
  stackIndex: number
  opacity: number
  fade: 0 | 1 | -1 // -1 sumindo, 1 aparecendo
  fadeDelay: number
  cells: number[] // tensões reais das 6 pilhas (só baterias)
}

export interface SlotDef {
  id: SlotId
  kind: ObjKind
  pos: Vector3 // base do objeto quando encaixado (stackIndex 0)
  yaw: number
  stack?: number // altura de empilhamento (m)
  label: string
}

const mm = (v: number) => v / 1000
const D2R = Math.PI / 180
const P = BANCADA.postos

export const GRAB_HEIGHT: Record<ObjKind, number> = { battery: mm(22), body: mm(111) }

export const SLOTS: Record<SlotId, SlotDef> = {
  // o rebaixo do dispositivo (80 × 74 mm) só aceita o case (74,7 × 79,5 mm) girado 90°
  device: { id: 'device', kind: 'battery', pos: encaixeDispositivo(), yaw: (P.dispositivo.yaw + 90) * D2R, label: 'Berço de teste' },
  reject: { id: 'reject', kind: 'battery', pos: new Vector3(mm(P.descarte.pos[0]), mm(P.descarte.alturaApoio), mm(P.descarte.pos[1])), yaw: P.descarte.yaw * D2R, stack: mm(22), label: 'Descarte' },
  chassisBattery: { id: 'chassisBattery', kind: 'battery', pos: encaixeChassi(), yaw: P.chassi.yaw * D2R, label: 'Chassi' },
  bodyCradle: { id: 'bodyCradle', kind: 'body', pos: new Vector3(mm(P.berçoCarroceria.pos[0]), mm(P.berçoCarroceria.alturaApoio), mm(P.berçoCarroceria.pos[1])), yaw: P.berçoCarroceria.yaw * D2R, label: 'Berço da carroceria' },
  chassisBody: { id: 'chassisBody', kind: 'body', pos: new Vector3(mm(P.chassi.pos[0]), mm(P.chassi.elevacao), mm(P.chassi.pos[1])), yaw: P.chassi.yaw * D2R, label: 'Chassi' },
}

export interface RobotLive {
  servos: number[] // 6 canais: base, braço, antebraço, punho pitch, punho yaw, garra
  magnet: boolean // R3: eletroímã · R1: pontas de prova medindo (não pega peça)
  holding: string | null
}

type Listener = () => void

class World {
  robots: Record<RobotId, RobotLive> = Object.fromEntries(
    ROBOT_IDS.map((id) => [id, { servos: [...homePose(id), BANCADA.movimento.garraAberta], magnet: false, holding: null }]),
  ) as Record<RobotId, RobotLive>
  objects = new Map<string, WorldObject>()
  /** Muda sempre que o operador mexe no jog — movimentos pausados recomeçam da pose atual. */
  jogEpoch = 0
  /** Veículo saindo da bancada: deslocamento (m) ao longo da frente do carro e opacidade do assoalho. */
  car = { offset: 0, chassisOpacity: 1, wheelAngle: 0 }
  private seq = 0
  private listeners = new Set<Listener>()
  /** Avisos de pega/soltura para o log de eventos. */
  onEvent: (source: string, msg: string) => void = () => {}

  subscribe(fn: Listener) {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private changed() {
    this.listeners.forEach((l) => l())
  }

  spawn(kind: ObjKind, slot: SlotId, cells: number[] = [], fadeIn = false): WorldObject {
    const def = SLOTS[slot]
    const idx = def.stack ? this.inSlot(slot).length : 0
    const o: WorldObject = {
      id: `${kind}-${++this.seq}`,
      kind,
      pos: def.pos.clone().add(new Vector3(0, (def.stack ?? 0) * idx, 0)),
      yaw: def.yaw,
      holder: null,
      rel: 0,
      slot,
      stackIndex: idx,
      opacity: fadeIn ? 0 : 1,
      fade: fadeIn ? 1 : 0,
      fadeDelay: 0,
      cells,
    }
    this.objects.set(o.id, o)
    this.changed()
    return o
  }

  remove(id: string) {
    for (const r of Object.values(this.robots)) if (r.holding === id) r.holding = null
    this.objects.delete(id)
    this.changed()
  }

  fadeOut(id: string, delay = 0) {
    const o = this.objects.get(id)
    if (o) { o.fade = -1; o.fadeDelay = delay }
  }

  inSlot(slot: SlotId) {
    return [...this.objects.values()].filter((o) => o.slot === slot && o.fade !== -1).sort((a, b) => a.stackIndex - b.stackIndex)
  }
  topOf(slot: SlotId) {
    const l = this.inSlot(slot)
    return l[l.length - 1]
  }
  grabPoint(o: WorldObject) {
    return o.pos.clone().add(new Vector3(0, GRAB_HEIGHT[o.kind], 0))
  }
  slotGrabPoint(slot: SlotId, kind: ObjKind) {
    const def = SLOTS[slot]
    const idx = def.stack ? this.inSlot(slot).length : 0
    return def.pos.clone().add(new Vector3(0, (def.stack ?? 0) * idx + GRAB_HEIGHT[kind], 0))
  }

  toolActive(id: RobotId) {
    const r = this.robots[id]
    if (id === 'R1') return false // R1 só mede, não transporta
    return id === 'R2' ? r.servos[5] >= (BANCADA.movimento.garraAberta + BANCADA.movimento.garraFechada) / 2 : r.magnet
  }

  /** Pega/solta por proximidade — vale para simulação, jog manual e dados reais. */
  update(dt: number) {
    let structural = false
    for (const id of ROBOT_IDS) {
      const r = this.robots[id]
      const fk = forward(id, r.servos)
      const active = this.toolActive(id)
      if (active && !r.holding) {
        let best: WorldObject | null = null
        let bestD = 0.03
        for (const o of this.objects.values()) {
          if (o.holder || o.fade === -1) continue
          if (o.slot && SLOTS[o.slot].stack && this.topOf(o.slot)?.id !== o.id) continue
          const d = this.grabPoint(o).distanceTo(fk.tip)
          if (d < bestD) { bestD = d; best = o }
        }
        if (best) {
          best.holder = id
          best.rel = wrapPi(best.yaw - fk.toolYaw)
          const from = best.slot ? SLOTS[best.slot].label : 'mesa'
          best.slot = null
          r.holding = best.id
          structural = true
          this.onEvent(id, `${best.kind === 'battery' ? 'Bateria' : 'Carroceria'} pega (${from})`)
        }
      } else if (!active && r.holding) {
        const o = this.objects.get(r.holding)
        r.holding = null
        if (o) {
          o.holder = null
          const tipBase = fk.tip.clone().sub(new Vector3(0, GRAB_HEIGHT[o.kind], 0))
          let target: SlotDef | null = null
          let bestD = 0.06
          for (const s of Object.values(SLOTS)) {
            if (s.kind !== o.kind) continue
            if (!s.stack && this.inSlot(s.id).length > 0) continue
            const g = this.slotGrabPoint(s.id, o.kind)
            const d = g.distanceTo(fk.tip)
            if (d < bestD) { bestD = d; target = s }
          }
          if (target) {
            o.stackIndex = target.stack ? this.inSlot(target.id).length : 0
            o.pos.copy(target.pos).add(new Vector3(0, (target.stack ?? 0) * o.stackIndex, 0))
            o.yaw = target.yaw + (o.kind === 'battery' ? Math.round(wrapPi(o.yaw - target.yaw) / Math.PI) * Math.PI : 0)
            o.slot = target.id
            this.onEvent(id, `${o.kind === 'battery' ? 'Bateria' : 'Carroceria'} solta em ${target.label}`)
          } else {
            o.pos.set(tipBase.x, 0, tipBase.z)
            o.slot = null
            this.onEvent(id, `${o.kind === 'battery' ? 'Bateria' : 'Carroceria'} solta fora de posição`)
          }
          structural = true
        }
      }
      if (r.holding) {
        const o = this.objects.get(r.holding)
        if (o) {
          o.pos.copy(fk.tip).sub(new Vector3(0, GRAB_HEIGHT[o.kind], 0))
          o.yaw = fk.toolYaw + o.rel
        }
      }
    }
    for (const o of [...this.objects.values()]) {
      if (o.fade === 1) {
        o.opacity = Math.min(1, o.opacity + dt / 0.6)
        if (o.opacity >= 1) o.fade = 0
      } else if (o.fade === -1) {
        if (o.fadeDelay > 0) { o.fadeDelay -= dt; continue }
        o.opacity -= dt / 0.8
        if (o.opacity <= 0) { this.objects.delete(o.id); structural = true }
      }
    }
    if (structural) this.changed()
  }

  clearAll() {
    this.objects.clear()
    for (const r of Object.values(this.robots)) { r.holding = null; r.magnet = false }
    this.changed()
  }
}

export const world = new World()
