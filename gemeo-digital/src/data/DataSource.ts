import type { RobotId } from '../config/bancada.config'

/**
 * Fonte de dados do gêmeo digital. A cena e a HMI não sabem se os dados vêm da
 * simulação local ou da bancada real — só falam com esta interface.
 */
export interface DataSource {
  readonly kind: 'SIM' | 'REAL'
  /** Chamado a cada quadro com dt em segundos (já multiplicado pela velocidade da simulação). */
  tick(dt: number): void
  start(): void
  pause(): void
  stop(): void
  reset(): void
  emergency(): void
  jog(robot: RobotId, joint: number, value: number): void
  setMagnet(robot: RobotId, on: boolean): void
  home(robot: RobotId | 'ALL'): void
  /** Operador coloca a bateria no berço de teste. */
  placeBattery(): void
  dispose(): void
}
