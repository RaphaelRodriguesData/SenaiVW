/**
 * Fonte REAL: recebe telemetria do backend Python do supervisório por WebSocket.
 * O backend é o único processo que abre a porta USB do Arduino mestre; o gêmeo só
 * escuta e envia comandos do operador. Se a conexão cair, a interface continua viva
 * e tenta reconectar sozinha.
 */
import { ROBOT_IDS, type RobotId } from '../config/bancada.config'
import { world } from '../sim/world'
import { useTwin, type AlarmLevel, type RobotState, type SysState, type TestState } from '../store/useTwin'
import type { DataSource } from './DataSource'
import { cmd, parse } from './protocol'
import { LINK_ORDER, type LinkId } from './links'
import { EventAnimator } from './EventAnimator'
import { BANCADA } from '../config/bancada.config'
import { homePose } from '../sim/kinematics'

const st = () => useTwin.getState()
const isRobot = (id: string): id is RobotId => (ROBOT_IDS as string[]).includes(id)

export class WebSocketSource implements DataSource {
  readonly kind = 'REAL' as const
  private ws: WebSocket | null = null
  private retry: ReturnType<typeof setTimeout> | null = null
  private disposed = false
  /** último Rn;JOINTS recebido (só quando o firmware manda os ângulos) */
  private lastHb: Record<string, number> = {}
  private anim = new EventAnimator()
  private startedAt: Partial<Record<RobotId, number>> = {}
  private cycleStart = 0
  private rejectStreak = 0
  private backendCounts = false
  private backendState = false

  constructor(private url: string) {
    st().set({ sys: 'OFFLINE', step: -1 })
    st().resetLinks('unknown')
    for (const id of ROBOT_IDS) st().setRobot(id, { state: 'OFFLINE', task: 'Sem dados', comms: 'TIMEOUT' })
    // cena inicial da bancada; as peças passam a seguir eletroímã/garra conforme a telemetria
    world.spawn('body', 'bodyCradle')
    world.spawn('battery', 'device')
    for (const id of ROBOT_IDS) world.robots[id].servos.splice(0, 5, ...homePose(id))
    this.connect()
  }

  private connect() {
    if (this.disposed) return
    st().set((s) => ({ ws: { ...s.ws, status: 'conectando' } }))
    let ws: WebSocket
    try {
      ws = new WebSocket(this.url)
    } catch {
      this.scheduleRetry()
      return
    }
    this.ws = ws
    ws.onopen = () => {
      st().set((s) => ({ ws: { ...s.ws, status: 'conectado' } }))
      st().setLink('WS', 'ok')
      st().raise('INFO', 'WS', `Conectado ao backend em ${this.url}`)
    }
    ws.onmessage = (ev) => {
      const text = typeof ev.data === 'string' ? ev.data : ''
      for (const line of text.split('\n')) this.handle(line)
    }
    ws.onerror = () => st().set((s) => ({ ws: { ...s.ws, status: 'erro' } }))
    ws.onclose = () => {
      if (this.disposed) return
      st().set((s) => ({ ws: { ...s.ws, status: 'desconectado' } }))
      st().setLink('WS', 'down', `nada respondendo em ${this.url}`)
      for (const id of LINK_ORDER) if (id !== 'WS') st().setLink(id, 'unknown')
      this.scheduleRetry()
    }
  }

  private scheduleRetry() {
    if (this.disposed || this.retry) return
    this.retry = setTimeout(() => {
      this.retry = null
      this.connect()
    }, 2500)
  }

  private handle(line: string) {
    const m = parse(line)
    if (!m) return
    st().set((s) => ({ ws: { ...s.ws, lastMsg: Date.now() } }))
    // primeira mensagem do central: robôs passam de "sem dados" para "aguardando sinal"
    for (const id of ROBOT_IDS) {
      if (st().robots[id].state === 'OFFLINE' && st().links[id].status === 'unknown') st().setRobot(id, { state: 'IDLE', task: 'Aguardando sinal de início', comms: 'OK' })
    }
    const d = m.data
    if (m.id === 'LINK') {
      // LINK;USB;DOWN;COM3 não encontrada  — vem da ponte serial
      const id = m.type as LinkId
      if ((LINK_ORDER as string[]).includes(id)) st().setLink(id, m.data[0]?.toUpperCase() === 'UP' ? 'ok' : 'down', m.data.slice(1).join(';'))
      return
    }
    if (isRobot(m.id)) {
      if (m.type === 'STATUS' && d[0]?.toUpperCase() === 'OFFLINE') {
        st().setLink(m.id, 'down', 'o Uno central não recebe resposta deste robô')
        st().setRobot(m.id, { comms: 'TIMEOUT', state: 'OFFLINE' })
        return
      }
      if (st().robots[m.id].comms !== 'OK') st().setRobot(m.id, { comms: 'OK' })
      if (st().links[m.id].status !== 'ok') st().setLink(m.id, 'ok')
      if (st().links.MASTER.status !== 'ok') st().setLink('MASTER', 'ok')
      const r = world.robots[m.id]
      switch (m.type) {
        case 'START':
          this.onStart(m.id)
          break
        case 'DONE':
          this.onDone(m.id)
          break
        case 'JOINTS': {
          // ângulos reais: têm prioridade sobre a animação por eventos
          this.lastHb[m.id] = performance.now()
          this.anim.cancel(m.id)
          if (st().robots[m.id].state === 'OFFLINE') st().setRobot(m.id, { state: 'IDLE', task: 'Recebendo ângulos reais' })
          const v = (d.length === 1 ? d[0].split(',') : d).map(Number)
          v.forEach((a, i) => { if (Number.isFinite(a) && i < 6) r.servos[i] = a })
          break
        }
        case 'STATUS': st().setRobot(m.id, { state: d[0] as RobotState }); break
        case 'TASK': st().setRobot(m.id, { task: d.join(';') }); break
        case 'MAGNET': r.magnet = d[0] === '1' || d[0]?.toUpperCase() === 'ON'; break
      }
      return
    }
    switch (`${m.id};${m.type}`) {
      case 'SYS;STATE': {
        this.backendState = true
        const sys = d[0]?.toUpperCase() as SysState
        st().set({ sys })
        if (sys === 'EMERGENCY') {
          // emergência única da bancada: para as animações e zera o que estava em andamento
          for (const id of ['R1', 'R2', 'R3'] as RobotId[]) {
            this.anim.cancel(id)
            delete this.startedAt[id]
            st().setRobot(id, { state: 'ERROR', task: 'Emergência acionada' })
          }
          this.cycleStart = 0
        } else if (sys === 'IDLE') {
          for (const id of ['R1', 'R2', 'R3'] as RobotId[]) if (st().robots[id].state === 'ERROR') st().setRobot(id, { state: 'IDLE', task: 'Aguardando sinal de início' })
        }
        break
      }
      case 'SYS;STEP': st().set({ step: Number(d[0]) }); break
      case 'SYS;COUNT': {
        this.backendCounts = true
        const [produced, approved, rejected] = (d.length === 1 ? d[0].split(',') : d).map(Number)
        st().set((s) => ({ counters: { ...s.counters, produced, approved, rejected } }))
        break
      }
      case 'DISP;STATUS':
        st().setLink('DISP', d[0]?.toUpperCase() === 'OFFLINE' ? 'down' : 'ok', d[0]?.toUpperCase() === 'OFFLINE' ? 'o mestre não alcança o dispositivo' : '')
        break
      case 'DISP;CELLS': st().set({ cells: (d.length === 1 ? d[0].split(',') : d).map(Number) }); break
      case 'DISP;RESULT':
        st().set({ testState: d[0] as TestState })
        if (d[0] === 'OK' || d[0] === 'NOK') {
          st().addTest(st().cells, d[0] === 'OK')
          st().set({ step: 2, stepVariant: d[0] === 'OK' ? 'ok' : 'nok' })
          if (d[0] === 'NOK') st().raise('WARNING', 'DISP', 'Pack em deformidade: vai para o descarte')
        }
        break
      default:
        if (m.id === 'ALARM') st().raise(m.type as AlarmLevel, d[0] ?? 'BACKEND', d.slice(1).join(';'))
        else if (m.id === 'HB' && isRobot(d[0])) this.lastHb[d[0]] = performance.now()
    }
  }

  /** Rn;START — o Uno central mandou o robô começar o ciclo próprio dele. */
  private onStart(id: RobotId) {
    this.startedAt[id] = performance.now()
    if (id === 'R1') {
      this.cycleStart = performance.now()
      st().set({ step: 1, stepVariant: null, testState: 'TESTING', cells: [0, 0, 0, 0, 0, 0] })
    }
    if (id === 'R2') st().set({ step: 3 })
    if (id === 'R3') st().set({ step: 5 })
    if (!this.backendState && st().sys !== 'RUNNING') st().set({ sys: 'RUNNING' })
    const task = id === 'R1' ? 'Testando a bateria' : id === 'R2' ? 'Movendo a bateria' : 'Fazendo o casamento'
    st().setRobot(id, { state: 'MOVING', task })
    st().log(id, 'Início do ciclo (sinal do Uno central)')
    // sem ângulos reais chegando, o gêmeo anima o robô
    const streaming = this.lastHb[id] && performance.now() - this.lastHb[id] < 2000
    if (!streaming) this.anim.start(id)
  }

  /** Rn;DONE — o robô avisou o fim do ciclo próprio dele. */
  private onDone(id: RobotId) {
    const t0 = this.startedAt[id]
    delete this.startedAt[id]
    this.anim.finish(id)
    st().setRobot(id, { state: 'IDLE', task: 'Ciclo concluído' })
    st().log(id, `Fim do ciclo${t0 ? ` em ${((performance.now() - t0) / 1000).toFixed(1)} s` : ''}`)
    if (this.backendCounts) return
    // contagem local, se o central não mandar SYS;COUNT
    if (id === 'R2') {
      const ok = st().testState !== 'NOK'
      if (!ok) this.rejectStreak++
      st().set((s) => ({ counters: { ...s.counters, approved: s.counters.approved + (ok ? 1 : 0), rejected: s.counters.rejected + (ok ? 0 : 1) } }))
    }
    if (id === 'R3') {
      if (!this.cycleStart) {
        // o gêmeo conectou no meio do ciclo: conta o carro, mas não inventa o tempo
        st().set((s) => ({ counters: { ...s.counters, produced: s.counters.produced + 1 } }))
        st().raise('INFO', 'LINHA', `ID. Buzz nº ${st().counters.produced} liberado`)
        this.rejectStreak = 0
        return
      }
      const dt = (performance.now() - this.cycleStart) / 1000
      this.cycleStart = 0
      st().set((s) => {
        const produced = s.counters.produced + 1
        const prev = s.history.map((h) => h.cycle)
        const avg = [...prev, dt].reduce((a, b) => a + b, 0) / (prev.length + 1)
        return {
          counters: { ...s.counters, produced, lastCycle: dt, avgCycle: avg },
          history: [...s.history, { n: produced, ts: Date.now(), cycle: dt, rejectedBefore: this.rejectStreak }].slice(-200),
        }
      })
      this.rejectStreak = 0
      st().raise('INFO', 'LINHA', `ID. Buzz nº ${st().counters.produced} liberado · ciclo de ${dt.toFixed(1)} s`)
      if (!this.backendState) setTimeout(() => { if (st().sys === 'RUNNING') st().set({ sys: 'IDLE' }) }, 6000)
    }
  }

  private send(text: string) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(text)
      st().log('OPERADOR', `→ ${text}`)
    } else {
      st().raise('WARNING', 'BACKEND', `Comando não enviado: backend Python não conectado (${text})`)
    }
  }

  tick(dt = 0) {
    this.anim.tick(dt)
    const now = performance.now()
    // robô recebeu START e não devolveu DONE dentro do tempo: provável fio Mandar/Receber ou robô travado
    const limit = BANCADA.real.timeoutFimS * 1000
    for (const id of ROBOT_IDS) {
      const t0 = this.startedAt[id]
      if (t0 && now - t0 > limit && st().links[id].status !== 'down') {
        st().setLink(id, 'down', `recebeu o sinal de início mas não sinalizou fim em ${BANCADA.real.timeoutFimS} s`)
        st().setRobot(id, { state: 'ERROR', task: 'Sem sinal de fim' })
      }
    }
    // só quando o firmware manda ângulos: robô que nunca apareceu enquanto os outros mandam
    const L = st().links
    const streaming = ROBOT_IDS.some((id) => this.lastHb[id])
    if (streaming && L.MASTER.status === 'ok' && Date.now() - L.MASTER.since > 3000) {
      for (const id of ROBOT_IDS) if (L[id].status === 'unknown') st().setLink(id, 'down', 'não mandou ângulos desde que o Uno central conectou')
    }
    for (const id of ROBOT_IDS) {
      const last = this.lastHb[id]
      if (last && now - last > 3000 && st().robots[id].comms === 'OK') {
        st().setRobot(id, { comms: 'TIMEOUT', state: 'OFFLINE' })
        if (st().links.MASTER.status === 'ok') st().setLink(id, 'down', 'parou de mandar os ângulos há mais de 3 s')
      }
    }
  }

  start() { this.send(cmd('START')) }
  pause() { this.send(cmd('PAUSE')) }
  stop() { this.send(cmd('STOP')) }
  reset() { this.send(cmd('RESET')) }
  emergency() { this.send(cmd('EMERGENCY')) }
  jog(robot: RobotId, joint: number, value: number) { this.send(cmd('JOG', robot, joint, Math.round(value))) }
  setMagnet(robot: RobotId, on: boolean) { this.send(cmd('MAGNET', robot, on ? 1 : 0)) }
  home(robot: RobotId | 'ALL') { this.send(cmd('HOME', robot)) }
  placeBattery() { st().log('OPERADOR', 'Na bancada real a bateria é colocada à mão no berço') }

  dispose() {
    this.disposed = true
    if (this.retry) clearTimeout(this.retry)
    this.ws?.close()
  }
}
