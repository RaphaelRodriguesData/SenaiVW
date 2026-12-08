import { create } from 'zustand'
import type { ExplodeTarget } from '../scene/explode'
import { ROBOT_IDS, type RobotId } from '../config/bancada.config'
import { LINK_INFO, initialLinks, type LinkId, type LinkState, type LinkStatus } from '../data/links'

export type SysState = 'OFFLINE' | 'INITIALIZING' | 'IDLE' | 'RUNNING' | 'PAUSED' | 'ERROR' | 'EMERGENCY' | 'COMPLETED'
export type RobotState = 'OFFLINE' | 'IDLE' | 'MOVING' | 'WORKING' | 'HOMING' | 'ERROR'
export type AlarmLevel = 'INFO' | 'WARNING' | 'ERROR' | 'CRITICAL' | 'EMERGENCY'
export type TestState = 'IDLE' | 'TESTING' | 'OK' | 'NOK'
export type Page = 'operacao' | 'dados'
export const pageFromHash = (): Page => (typeof location !== 'undefined' && location.hash === '#dados' ? 'dados' : 'operacao')

/** Um pack testado no dispositivo: as 6 tensões e o resultado. */
export interface TestRecord {
  n: number
  ts: number
  cells: number[]
  ok: boolean
  min: number
}

export type CameraPreset = 'geral' | 'topo' | 'R1' | 'R2' | 'R3' | 'dispositivo' | 'casamento'

export interface Alarm {
  id: number
  ts: number
  level: AlarmLevel
  source: string
  msg: string
  active: boolean
  acked: boolean
}
export interface LogEvent {
  id: number
  ts: number
  source: string
  msg: string
  level?: AlarmLevel
}
export interface RobotView {
  state: RobotState
  task: string
  comms: 'OK' | 'TIMEOUT'
  servos: number[]
  magnet: boolean
  holding: boolean
}

/** Um veículo concluído: tempo de ciclo e quantos packs foram descartados antes dele. */
export interface CycleRecord {
  n: number
  ts: number
  cycle: number
  rejectedBefore: number
}

export interface Counters {
  produced: number
  approved: number
  rejected: number
  lastCycle: number | null
  avgCycle: number | null
  /** baterias no berço de teste (0 ou 1) */
  cradle: number
}

export interface TwinState {
  mode: 'SIM' | 'REAL'
  sys: SysState
  stopRequested: boolean
  step: number
  stepVariant: 'ok' | 'nok' | null
  speed: number
  continuous: boolean
  autoRefill: boolean
  history: CycleRecord[]
  /** Pontos gravados no jog (como o potenciômetro + botão de cada robô). */
  taught: Record<RobotId, number[][]>
  tests: TestRecord[]
  addTest: (cells: number[], ok: boolean) => void
  robots: Record<RobotId, RobotView>
  cells: number[]
  testState: TestState
  counters: Counters
  alarms: Alarm[]
  events: LogEvent[]
  faults: { nextReject: boolean; stall: RobotId | null; comms: LinkId | null; rejectRate: number }
  links: Record<LinkId, LinkState>
  setLink: (id: LinkId, status: LinkStatus, detail?: string) => void
  resetLinks: (status: LinkStatus) => void
  ws: { url: string; status: 'desconectado' | 'conectando' | 'conectado' | 'erro'; lastMsg: number | null }
  ui: { page: Page; selected: RobotId | null; camera: CameraPreset; cameraNonce: number; tab: 'robos' | 'jog' | 'falhas' | 'conexao'; measure: boolean; probe: [number, number] | null; follow: boolean; explode: ExplodeTarget | null }
  set: (p: Partial<TwinState> | ((s: TwinState) => Partial<TwinState>)) => void
  setRobot: (id: RobotId, p: Partial<RobotView>) => void
  log: (source: string, msg: string, level?: AlarmLevel) => void
  raise: (level: AlarmLevel, source: string, msg: string) => void
  ackAll: () => void
  clearAlarms: () => void
  setCamera: (c: CameraPreset) => void
  /** Abre/fecha a vista explodida (mesmo alvo fecha). */
  toggleExplode: (t: ExplodeTarget | null) => void
}

let nid = 0
const MAX = 500

export const useTwin = create<TwinState>((set, get) => ({
  mode: 'SIM',
  sys: 'OFFLINE',
  stopRequested: false,
  step: -1,
  stepVariant: null,
  speed: 1,
  continuous: true,
  autoRefill: true,
  history: [],
  taught: { R1: [], R2: [], R3: [] },
  tests: [],
  robots: Object.fromEntries(
    ROBOT_IDS.map((id) => [id, { state: 'OFFLINE', task: 'Aguardando', comms: 'OK', servos: [90, 90, 90, 90, 90, 40], magnet: false, holding: false }]),
  ) as Record<RobotId, RobotView>,
  cells: [0, 0, 0, 0, 0, 0],
  testState: 'IDLE',
  counters: { produced: 0, approved: 0, rejected: 0, lastCycle: null, avgCycle: null, cradle: 0 },
  alarms: [],
  events: [],
  faults: { nextReject: false, stall: null, comms: null, rejectRate: 0.2 },
  links: initialLinks('ok'),
  ws: { url: 'ws://localhost:8765', status: 'desconectado', lastMsg: null },
  ui: { page: pageFromHash(), selected: null, camera: 'geral', cameraNonce: 0, tab: 'robos', measure: false, probe: null, follow: false, explode: null },

  set: (p) => set(p as never),
  setLink: (id, status, detail = '') => {
    const cur = get().links[id]
    if (cur.status === status && cur.detail === detail) return
    set((s) => ({ links: { ...s.links, [id]: { status, detail, since: Date.now() } } }))
    const label = id === 'DISP' ? 'MEGA' : id === 'MASTER' ? 'CENTRAL' : id === 'WS' ? 'BACKEND' : id
    if (status === 'down') get().raise(id === 'WS' || id === 'USB' || id === 'MASTER' ? 'CRITICAL' : 'ERROR', label, `${LINK_INFO[id].down}${detail ? `: ${detail}` : ''}`)
    else if (status === 'ok' && cur.status === 'down') get().log(label, `${LINK_INFO[id].name}: comunicação restabelecida`)
  },
  resetLinks: (status) => set({ links: initialLinks(status) }),
  addTest: (cells, ok) =>
    set((s) => ({ tests: [...s.tests, { n: (s.tests.at(-1)?.n ?? 0) + 1, ts: Date.now(), cells: cells.slice(), ok, min: Math.min(...cells) }].slice(-300) })),
  setRobot: (id, p) => set((s) => ({ robots: { ...s.robots, [id]: { ...s.robots[id], ...p } } })),
  log: (source, msg, level) =>
    set((s) => ({ events: [{ id: ++nid, ts: Date.now(), source, msg, level }, ...s.events].slice(0, MAX) })),
  raise: (level, source, msg) => {
    get().log(source, msg, level)
    if (level === 'INFO') return
    set((s) => ({
      alarms: [{ id: ++nid, ts: Date.now(), level, source, msg, active: true, acked: false }, ...s.alarms].slice(0, MAX),
    }))
  },
  ackAll: () => set((s) => ({ alarms: s.alarms.map((a) => ({ ...a, acked: true })) })),
  clearAlarms: () => set((s) => ({ alarms: s.alarms.map((a) => ({ ...a, active: false, acked: true })) })),
  setCamera: (c) => set((s) => ({ ui: { ...s.ui, camera: c, cameraNonce: s.ui.cameraNonce + 1 } })),
  toggleExplode: (t) => set((s) => {
    const next = t && s.ui.explode !== t ? t : null
    const robot = next === 'R1' || next === 'R2' || next === 'R3' ? next : null
    return {
      ui: {
        ...s.ui, explode: next, follow: next ? false : s.ui.follow,
        selected: robot ?? (next ? s.ui.selected : s.ui.selected),
      },
    }
  }),
}))

export const STEPS = [
  { robot: 'Operador', title: 'Bateria no berço', where: 'berço de teste' },
  { robot: 'R1', title: 'Posiciona sensores', where: 'berço de teste' },
  { robot: 'R1 + Mega', title: 'Testa 6 pilhas', where: 'berço de teste' },
  { robot: 'R2', title: 'Retira bateria', where: 'berço de teste' },
  { robot: 'R2', title: 'Instala ou descarta', where: 'assoalho / descarte' },
  { robot: 'R3', title: 'Pega carroceria', where: 'berço da carroceria' },
  { robot: 'R3', title: 'Casamento', where: 'assoalho' },
  { robot: 'Linha', title: 'ID. Buzz liberado', where: 'saída' },
] as const

export function setPage(page: Page) {
  const s = useTwin.getState()
  s.set({ ui: { ...s.ui, page } })
  try {
    history.replaceState(null, '', page === 'dados' ? '#dados' : location.pathname + location.search)
  } catch { /* hash indisponível */ }
}
export function ackAlarm(id: number) {
  useTwin.getState().set((s) => ({ alarms: s.alarms.map((a) => (a.id === id ? { ...a, acked: true } : a)) }))
}
