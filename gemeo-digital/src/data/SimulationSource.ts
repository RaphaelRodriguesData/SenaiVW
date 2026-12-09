/**
 * Simulação da bancada: máquina de estados do sistema e dos robôs, ciclo de produção,
 * teste das pilhas e injeção de falhas. O ciclo é escrito como geradores — cada `yield`
 * é uma tarefa (movimento, espera, ferramenta) que avança com o tempo simulado.
 */
import { BANCADA, ROBOT_IDS, type RobotId } from '../config/bancada.config'
import { world, GRAB_HEIGHT, type WorldObject } from '../sim/world'
import type { DataSource } from './DataSource'
import { CellBase, Halt, M, Move, Parallel, Runner, Until, Wait, ease, st, type Proc, type Task } from './cell'

/* ------------------------------------------------------------- simulação */

export class SimulationSource extends CellBase implements DataSource {
  readonly kind = 'SIM' as const
  private runner: Runner | null = null
  private simTime = 0
  private cycleTimes: number[] = []
  private rejectStreak = 0
  private commsT = 0
  private heartbeatT = 0

  constructor() {
    super()
    world.onEvent = (src, msg) => st().log(src, msg)
    st().resetLinks('ok')
    this.boot()
  }

  /* ---------- infraestrutura ---------- */


  fail(id: RobotId | 'SYS', msg: string, level: 'ERROR' | 'CRITICAL' = 'ERROR'): never {
    if (st().sys === 'ERROR' || st().sys === 'EMERGENCY') throw new Halt()
    st().raise(level, id, msg)
    if (id !== 'SYS') this.robotState(id, 'ERROR')
    st().set({ sys: 'ERROR' })
    throw new Halt()
  }

  private boot() {
    world.clearAll()
    this.seedScene(true)
    st().set({ sys: 'INITIALIZING', step: -1, stepVariant: null })
    st().log('SYS', 'Inicializando: conectando ao Uno central e aos 3 robôs…')
    this.runner = new Runner(this.initProc())
  }

  private seedScene(withBattery: boolean) {
    if (withBattery && world.inSlot('device').length === 0) this.placeBattery(true)
    if (world.inSlot('bodyCradle').length === 0 && world.inSlot('chassisBody').length === 0) world.spawn('body', 'bodyCradle')
  }

  private makeCells(): number[] {
    const T = BANCADA.teste
    const rate = st().faults.rejectRate
    const rnd = (a: number, b: number) => a + Math.random() * (b - a)
    const cells = Array.from({ length: 6 }, () => rnd(T.nominalV[0], T.nominalV[1]))
    if (Math.random() < rate) {
      const n = Math.random() < 0.7 ? 1 : 2
      for (let k = 0; k < n; k++) cells[Math.floor(Math.random() * 6)] = rnd(T.defeitoV[0], T.defeitoV[1])
    }
    return cells
  }

  /* ---------- processos ---------- */

  private *initProc(): Proc {
    for (const id of ROBOT_IDS) this.robotState(id, 'HOMING', 'Referenciando')
    yield new Wait(0.6)
    yield new Parallel(ROBOT_IDS.map((id) => this.homeProc(id)))
    for (const id of ROBOT_IDS) st().log(id, 'Online · heartbeat OK')
    st().set({ sys: 'IDLE', step: -1 })
    st().raise('INFO', 'SYS', 'Bancada pronta. Pressione START para iniciar a produção.')
  }






  private *testProc(obj: WorldObject, quiet = false): Generator<Task, boolean, unknown> {
    const T = BANCADA.teste
    if (!quiet) st().set({ step: 2 })
    st().set({ testState: 'TESTING', cells: [0, 0, 0, 0, 0, 0] })
    st().log('DISP', 'Teste iniciado: Mega lendo os 6 divisores de tensão do R1')
    if (st().faults.nextReject) {
      obj.cells[Math.floor(Math.random() * 6)] = 0.4 + Math.random() * 0.4
      st().set((s) => ({ faults: { ...s.faults, nextReject: false } }))
      st().log('FALHA', 'Falha injetada: pack com pilha descarregada')
    }
    let t = 0
    yield {
      update: (dt: number) => {
        t += dt
        const k = Math.min(1, t / T.duracaoS)
        const shown = obj.cells.map((v, i) => {
          const ki = Math.min(1, Math.max(0, (k - i * 0.08) / 0.45))
          return v * ease(ki) + (ki < 1 ? (Math.random() - 0.5) * 0.06 : 0)
        })
        st().set({ cells: shown })
        return k >= 1
      },
    }
    const okCells = obj.cells.every((v) => v > T.limiteV) // 1,30 V ou menos reprova
    st().set({ cells: obj.cells.slice(), testState: okCells ? 'OK' : 'NOK' })
    st().addTest(obj.cells, okCells)
    if (!quiet) st().set({ stepVariant: okCells ? 'ok' : 'nok' })
    const worst = Math.min(...obj.cells)
    if (okCells) st().log('DISP', `Pack em conformidade · menor pilha ${worst.toFixed(2)} V`)
    else {
      const bad = obj.cells.map((v, i) => (v <= T.limiteV ? `P${i + 1}=${v.toFixed(2)} V` : null)).filter(Boolean).join(', ')
      st().raise('WARNING', 'DISP', `Pack em deformidade (${bad}). Enviado ao descarte.`)
    }
    return okCells
  }

  /** R1 desce as 6 pontas de prova sobre a bateria no berço, o Mega lê as tensões, R1 sobe. */
  private *probeAndTest(bat: WorldObject): Generator<Task, boolean, unknown> {
    const id: RobotId = 'R1'
    const { above, contact, roll } = this.probeTargets()
    st().set({ step: 1 })
    this.robotState(id, 'MOVING', 'Levando as pontas de prova até os furos de medição')
    yield new Move(this, id, this.ikOrFail(id, above, roll))
    yield new Move(this, id, this.ikOrFail(id, contact, roll), 0.35)
    this.robotState(id, 'WORKING', 'Medindo as 6 pilhas')
    world.robots[id].magnet = true // pontas de prova encostadas
    const ok = (yield* this.testProc(bat)) as boolean
    world.robots[id].magnet = false
    yield new Move(this, id, this.ikOrFail(id, above, roll), 0.6)
    return ok
  }


  private *cycleProc(): Generator<Task, 'done' | 'rejected', unknown> {
    const s0 = this.simTime
    st().set({ step: 0, stepVariant: null, testState: 'IDLE', cells: [0, 0, 0, 0, 0, 0] })

    // 1) operador coloca a bateria no berço de teste
    if (world.inSlot('device').length === 0) {
      this.robotState('R1', 'IDLE', 'Aguardando bateria no berço')
      if (st().autoRefill) {
        yield new Wait(1.2)
        if (world.inSlot('device').length === 0) this.placeBattery()
      } else {
        st().raise('WARNING', 'OPERADOR', 'Berço de teste vazio. Coloque uma bateria para continuar.')
      }
      yield new Until(() => world.inSlot('device').length > 0)
      yield new Wait(0.6)
    }
    const bat = world.inSlot('device')[0]

    // 2) R1 testa com as pontas de prova e volta para home
    const ok = (yield* this.probeAndTest(bat)) as boolean
    yield* this.homeProc('R1')

    // 3) R2 retira e decide
    if (!ok) {
      yield* this.transfer('R2', bat, 'reject', 3, 4, ['Retirando do berço', 'Levando ao descarte'])
      world.fadeOut(bat.id, 2.2)
      st().set((s) => ({ counters: { ...s.counters, rejected: s.counters.rejected + 1 } }))
      yield* this.homeProc('R2')
      st().set({ testState: 'IDLE' })
      return 'rejected'
    }
    yield* this.transfer('R2', bat, 'chassisBattery', 3, 4, ['Retirando do berço', 'Instalando no assoalho'])
    st().set((s) => ({ counters: { ...s.counters, approved: s.counters.approved + 1 } }))

    // 4) R3 faz o casamento enquanto R2 volta para home
    const body = world.inSlot('bodyCradle')[0]
    if (!body) this.fail('R3', 'Carroceria não encontrada no berço', 'ERROR')
    const self = this
    yield new Parallel([
      this.homeProc('R2'),
      (function* () {
        yield* self.transfer('R3', body!, 'chassisBody', 5, 6, ['Pegando carroceria', 'Casamento com o assoalho'])
        yield* self.homeProc('R3')
      })(),
    ])

    // 5) veículo pronto: sai andando e a bancada recebe um assoalho e uma carroceria novos
    st().set({ step: 7, sys: 'COMPLETED' })
    const dt = this.simTime - s0
    this.cycleTimes.push(dt)
    const avg = this.cycleTimes.reduce((a, b) => a + b, 0) / this.cycleTimes.length
    st().set((s) => ({
      counters: { ...s.counters, produced: s.counters.produced + 1, lastCycle: dt, avgCycle: avg },
      history: [...s.history, { n: s.counters.produced + 1, ts: Date.now(), cycle: dt, rejectedBefore: this.rejectStreak }].slice(-200),
    }))
    this.rejectStreak = 0
    st().raise('INFO', 'LINHA', `ID. Buzz nº ${st().counters.produced} liberado · ciclo de ${dt.toFixed(1)} s`)
    yield* this.driveAway()
    world.spawn('body', 'bodyCradle', [], true)
    st().set({ testState: 'IDLE' })
    return 'done'
  }

  /** Um ciclo completo por vez: o R1 só testa a próxima bateria depois do casamento. */
  private *productionProc(): Proc {
    while (true) {
      if (st().sys === 'COMPLETED' || st().sys === 'IDLE') st().set({ sys: 'RUNNING' })
      const r = (yield* this.cycleProc()) as 'done' | 'rejected'
      if (r === 'rejected') this.rejectStreak++
      if (!st().continuous || st().stopRequested) break
    }
    st().set({ sys: 'IDLE', step: -1, stopRequested: false })
    for (const id of ROBOT_IDS) this.robotState(id, 'IDLE', 'Em home')
    st().raise('INFO', 'SYS', 'Produção parada ao fim do ciclo.')
  }

  /* ---------- ciclo de vida ---------- */

  tick(dt: number) {
    const sys = st().sys
    if (sys === 'PAUSED' || sys === 'EMERGENCY' || sys === 'OFFLINE') return
    this.simTime += dt

    // comunicação: falha simulada em um elo da cadeia (USB, Uno central, um robô...)
    this.heartbeatT += dt
    const commFault = st().faults.comms
    if (commFault && sys !== 'ERROR') {
      if (st().links[commFault].status !== 'down') {
        st().setLink(commFault, 'down', 'falha simulada')
        const hit: RobotId[] = commFault === 'WS' || commFault === 'USB' || commFault === 'MASTER' ? ROBOT_IDS : commFault === 'DISP' ? [] : [commFault]
        for (const id of hit) st().setRobot(id, { comms: 'TIMEOUT', state: 'OFFLINE' })
        this.commsT = 0
      }
      this.commsT += dt
      if (this.commsT > 1.5) {
        // parada de segurança: sem comunicação não dá para continuar o ciclo
        if (st().sys !== 'ERROR') st().set({ sys: 'ERROR' })
        this.runner = null
        return
      }
    }

    if (sys === 'ERROR') return
    if (this.runner) {
      try {
        this.runner.tick(dt)
        if (this.runner.done) this.runner = null
      } catch (e) {
        this.runner = null
        if (!(e instanceof Halt)) {
          console.error(e)
          st().raise('CRITICAL', 'SYS', `Erro interno da simulação: ${(e as Error).message}`)
          st().set({ sys: 'ERROR' })
        }
      }
    }
  }

  start() {
    const sys = st().sys
    if (sys === 'PAUSED') {
      st().set({ sys: 'RUNNING' })
      st().log('OPERADOR', 'Retomar')
      return
    }
    if (sys !== 'IDLE') {
      if (sys === 'ERROR' || sys === 'EMERGENCY') st().raise('WARNING', 'SYS', 'START bloqueado: faça RESET antes de reiniciar.')
      return
    }
    st().set({ sys: 'RUNNING', stopRequested: false })
    st().log('OPERADOR', 'START')
    this.runner = new Runner(this.productionProc())
  }

  pause() {
    if (st().sys !== 'RUNNING' && st().sys !== 'COMPLETED') return
    st().set({ sys: 'PAUSED' })
    st().log('OPERADOR', 'PAUSE')
  }

  stop() {
    const sys = st().sys
    if (sys === 'RUNNING' || sys === 'PAUSED' || sys === 'COMPLETED') {
      st().set({ stopRequested: true })
      if (sys === 'PAUSED') st().set({ sys: 'RUNNING' })
      st().log('OPERADOR', 'STOP: a linha para ao fim do ciclo atual')
    }
  }

  emergency() {
    if (st().sys === 'EMERGENCY') return
    st().set({ sys: 'EMERGENCY' })
    // eletroímã continua energizado: a peça não cai durante a emergência (falha segura)
    st().raise('EMERGENCY', 'BOTOEIRA', 'Emergência acionada. Movimentos bloqueados — destrave e faça RESET.')
    for (const id of ROBOT_IDS) this.robotState(id, 'ERROR')
  }

  reset() {
    const sys = st().sys
    if (sys === 'RUNNING') {
      st().raise('WARNING', 'SYS', 'RESET ignorado com a linha em produção. Use PAUSE ou STOP antes.')
      return
    }
    st().log('OPERADOR', 'RESET')
    st().clearAlarms()
    st().set((s) => ({ faults: { ...s.faults, stall: null, comms: null }, stopRequested: false, testState: 'IDLE', cells: [0, 0, 0, 0, 0, 0] }))
    for (const id of ROBOT_IDS) st().setRobot(id, { comms: 'OK' })
    st().resetLinks('ok')
    // peças fora de posição saem da bancada; o restante volta ao estado inicial
    for (const o of [...world.objects.values()]) {
      if (o.slot !== 'device' && o.slot !== 'bodyCradle') world.remove(o.id)
    }
    for (const id of ROBOT_IDS) { world.robots[id].holding = null; world.robots[id].magnet = false; world.robots[id].servos[5] = M.garraAberta }
    world.car.offset = 0
    world.car.chassisOpacity = 1
    this.seedScene(false)
    st().set({ sys: 'INITIALIZING', step: -1, stepVariant: null })
    this.runner = new Runner(this.initProc())
  }

  jog(robot: RobotId, joint: number, value: number) {
    const sys = st().sys
    if (!(sys === 'IDLE' || sys === 'PAUSED' || sys === 'ERROR')) return
    world.robots[robot].servos[joint] = value
    world.jogEpoch++
  }

  setMagnet(robot: RobotId, on: boolean) {
    const sys = st().sys
    if (!(sys === 'IDLE' || sys === 'PAUSED' || sys === 'ERROR')) return
    world.robots[robot].magnet = on
    st().log(robot, `Eletroímã ${on ? 'ligado' : 'desligado'} (jog)`)
  }

  home(robot: RobotId | 'ALL') {
    if (st().sys !== 'IDLE') return
    const ids = robot === 'ALL' ? ROBOT_IDS : [robot]
    world.jogEpoch++
    const procs = ids.map((id) => this.homeProc(id))
    this.runner = new Runner((function* () { yield new Parallel(procs) })())
  }

  /** Reproduz os pontos gravados no jog (só com a linha pronta). */
  playPoints(robot: RobotId, points: number[][]) {
    if (st().sys !== 'IDLE' || !points.length) return false
    world.jogEpoch++
    const self = this
    const n = robot === 'R2' ? 6 : 5
    this.runner = new Runner((function* () {
      st().log(robot, `Reproduzindo ${points.length} ponto(s) gravado(s)`)
      for (let i = 0; i < points.length; i++) {
        self.robotState(robot, 'MOVING', `Ponto ${i + 1} de ${points.length}`)
        yield new Move(self, robot, points[i].slice(0, n), 0.8)
        yield new Wait(0.35)
      }
      self.robotState(robot, 'IDLE', 'Sequência concluída')
    })())
    return true
  }

  /** Operador coloca uma bateria nova no berço de teste. */
  placeBattery(silent = false) {
    if (world.inSlot('device').length > 0) return
    world.spawn('battery', 'device', this.makeCells(), !silent)
    if (!silent) st().log('OPERADOR', 'Bateria colocada no berço de teste')
  }

  dispose() {
    this.runner = null
  }
}

export { GRAB_HEIGHT }
