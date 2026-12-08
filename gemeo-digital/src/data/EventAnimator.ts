/**
 * Modo real por eventos: o Uno central avisa quando cada robô começa e termina
 * (R1;START … R1;DONE) e o gêmeo anima o robô correspondente com os mesmos movimentos
 * da simulação. Não precisa dos ângulos dos servos — se eles chegarem (Rn;JOINTS),
 * os ângulos reais têm prioridade e a animação daquele robô é cancelada.
 */
import type { RobotId } from '../config/bancada.config'
import { world } from '../sim/world'
import { CellBase, Halt, Move, Runner, Until, st, type Proc } from './cell'

export class EventAnimator extends CellBase {
  private runners = new Map<string, Runner>()
  private done: Record<RobotId, boolean> = { R1: false, R2: false, R3: false }

  fail(id: RobotId | 'SYS', msg: string): never {
    st().raise('WARNING', id, `Animação do gêmeo: ${msg}`)
    throw new Halt()
  }

  tick(dt: number) {
    for (const [key, r] of [...this.runners]) {
      try {
        // o robô real já terminou e a animação ainda não: acelera para alcançar
        const late = (key === 'R2' || key === 'R1') && this.done[key as RobotId]
        r.tick(late ? dt * 4 : dt)
        if (r.done) this.runners.delete(key)
      } catch (e) {
        this.runners.delete(key)
        if (!(e instanceof Halt)) console.error(e)
      }
    }
  }

  busy(id: RobotId) {
    return this.runners.has(id)
  }

  cancel(id: RobotId) {
    this.runners.delete(id)
  }

  /** O central mandou o robô começar. Se o anterior ainda está animando, ele termina rápido. */
  start(id: RobotId) {
    if (id === 'R2') this.done.R1 = true
    if (id === 'R3') { this.done.R1 = true; this.done.R2 = true }
    this.done[id] = false
    const gen = id === 'R1' ? this.r1() : id === 'R2' ? this.r2() : this.r3()
    this.runners.set(id, new Runner(gen))
  }

  /** O robô avisou que terminou. */
  finish(id: RobotId) {
    this.done[id] = true
  }

  /** R1 desce as pontas de prova e fica medindo até o DONE. */
  private *r1(): Proc {
    let bat = world.inSlot('device')[0]
    if (!bat) bat = world.spawn('battery', 'device', [], true) // o operador já colocou a bateria real
    const { above, contact, roll } = this.probeTargets()
    this.robotState('R1', 'MOVING', 'Levando as pontas de prova até os furos de medição')
    yield new Move(this, 'R1', this.ikOrFail('R1', above, roll))
    yield new Move(this, 'R1', this.ikOrFail('R1', contact, roll), 0.35)
    world.robots.R1.magnet = true
    this.robotState('R1', 'WORKING', 'Medindo as 6 pilhas')
    yield new Until(() => this.done.R1)
    world.robots.R1.magnet = false
    yield new Move(this, 'R1', this.ikOrFail('R1', above, roll), 0.6)
    yield* this.homeProc('R1')
  }

  /** R2 leva a bateria ao descarte ou ao assoalho, conforme o resultado do teste. */
  private *r2(): Proc {
    const bat = world.inSlot('device')[0]
    if (!bat) {
      st().log('R2', 'Sem bateria no berço do gêmeo para animar')
      return
    }
    const ok = st().testState !== 'NOK'
    yield* this.transfer('R2', bat, ok ? 'chassisBattery' : 'reject', 3, 4, ['Retirando do berço', ok ? 'Instalando no assoalho' : 'Levando ao descarte'])
    if (!ok) world.fadeOut(bat.id, 2.2)
    yield* this.homeProc('R2')
  }

  /** R3 faz o casamento; depois o carro sai andando e entra um assoalho novo. */
  private *r3(): Proc {
    const body = world.inSlot('bodyCradle')[0]
    if (!body) {
      st().log('R3', 'Sem carroceria no berço do gêmeo para animar')
      return
    }
    yield* this.transfer('R3', body, 'chassisBody', 5, 6, ['Pegando carroceria', 'Casamento com o assoalho'])
    yield* this.homeProc('R3')
    yield new Until(() => this.done.R3)
    st().set({ step: 7 })
    yield* this.driveAway()
    world.spawn('body', 'bodyCradle', [], true)
    st().set({ step: -1, testState: 'IDLE' })
  }
}
