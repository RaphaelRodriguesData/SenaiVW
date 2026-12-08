/**
 * Vista explodida: clicar num robô, no ID. Buzz ou no Uno central separa as peças na própria
 * cena e mostra etiquetas com os componentes (lista do TCC da turma 2TC-D).
 * Só desloca o desenho: as poses e os dados ao vivo continuam valendo (funciona também no modo real).
 */
import type { Object3D } from 'three'
import type { RobotId } from '../config/bancada.config'

export type ExplodeTarget = RobotId | 'carro' | 'central'

/** Quanto está explodido agora (0 = montado, 1 = aberto), suavizado a cada quadro. */
export const explode = { amt: 0, target: null as ExplodeTarget | null }

export function explodeFor(t: ExplodeTarget) {
  return explode.target === t ? explode.amt : 0
}

/** Pontos onde as etiquetas 3D ficam presas (objeto da cena + texto). */
export interface Anchor { target: ExplodeTarget; obj: Object3D; title: string; sub?: string; dy?: number; show?: () => boolean }
export const anchors = new Map<string, Anchor>()

export function anchor(key: string, a: Omit<Anchor, 'obj'>) {
  return (obj: Object3D | null) => {
    if (obj) anchors.set(key, { ...a, obj })
    else anchors.delete(key)
  }
}

/** Cartão de componentes por alvo (resumo para leitura rápida). */
export const EXPLODE_INFO: Record<ExplodeTarget, { title: string; station: string; items: [string, string][] }> = {
  R1: {
    title: 'Robô 1', station: 'Estação de inspeção',
    items: [
      ['Controlador', 'Arduino Uno R3 (A1)'],
      ['Motores', '3× servo MG995 (base, ombro, cotovelo) + 2× micro-servo MG90S (punho)'],
      ['Ponta', 'Pente de contatos de medição (6 pontas)'],
      ['Medição', 'Arduino Mega 2560 + 6× sensores divisores de tensão (0–25 Vcc)'],
    ],
  },
  R2: {
    title: 'Robô 2', station: 'Estação de encaixe / retrabalho',
    items: [
      ['Controlador', 'Arduino Uno R3 (A2)'],
      ['Motores', '3× servo MG995 (base, ombro, cotovelo) + 2× micro-servo MG90S (punho e garra)'],
      ['Ponta', 'Garra paralela impressa em 3D (PLA)'],
      ['Função', 'Encaixe no assoalho ou desvio para retrabalho'],
    ],
  },
  R3: {
    title: 'Robô 3', station: 'Estação de casamento',
    items: [
      ['Controlador', 'Arduino Uno R3 (A3)'],
      ['Motores', '3× servo MG995 (base, ombro, cotovelo) + 2× micro-servo MG90S (punho)'],
      ['Ponta', 'Eletroímã + módulo relé'],
      ['Função', 'Içamento e casamento (marriage) da carroceria'],
    ],
  },
  carro: {
    title: 'VW ID. Buzz', station: 'Produto final',
    items: [
      ['Topo', 'Carroceria bicolor impressa em 3D (branco / amarelo-limão)'],
      ['2º andar', 'Pack 6S: 6× células AAA (9,00 V nominais) no berço'],
      ['1º andar', 'Assoalho (plataforma MEB) com Arduino Nano + shield, HC-06, ponte H L298N, 2 motores TT e servo MG90S da direção'],
    ],
  },
  central: {
    title: 'Painel / Central', station: 'Supervisório',
    items: [
      ['Controlador', 'Arduino Uno Central (AC) + ponte Python/USB'],
      ['Segurança', 'Botoeira industrial: emergência NF, start/rearme, seletora auto/manual'],
      ['Energia', 'Fonte chaveada + bornes DIN + canaleta'],
    ],
  },
}
