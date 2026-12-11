/**
 * Configuração da bancada física — edite aqui para calibrar o gêmeo digital.
 *
 * Unidades: milímetros (mm) e graus (°). Origem no centro da placa branca,
 * X para a direita, Z para a frente (lado do operador), Y para cima.
 * A canaleta fica no fundo (Z negativo).
 * A linha começa pelo lado DIREITO (R1, X positivo) e vai para o ESQUERDO (R3, X negativo),
 * como na bancada real.
 */

export type RobotId = 'R1' | 'R2' | 'R3'
export const ROBOT_IDS: RobotId[] = ['R1', 'R2', 'R3']

/** Nomes dos canais de servo, na mesma ordem do Tinkercad / firmware. */
export const JOINT_NAMES = ['Base', 'Braço', 'Antebraço', 'Punho pitch', 'Punho yaw', 'Garra'] as const

export interface RobotConfig {
  id: RobotId
  nome: string
  funcao: string
  /** Centro da base preta sobre a mesa (mm). */
  pos: [number, number]
  /** R1: pontas de prova (6 divisores de tensão) · R2: garra · R3: eletroímã */
  ferramenta: 'sensores' | 'eletroima' | 'garra'
  /** Sentido de cada servo (+1/-1) para casar com a montagem real. */
  sentido: [number, number, number, number, number]
  /** Ângulos-limite de cada servo (0–180 por padrão). */
  limites: [number, number][]
}

export const BANCADA = {
  mesa: { largura: 1052, profundidade: 794 },

  robos: [
    {
      id: 'R1', nome: 'Robô 1', funcao: 'Teste de bateria',
      pos: [300, -170], ferramenta: 'sensores',
      sentido: [1, 1, 1, 1, 1], limites: Array(6).fill([0, 180]),
    },
    {
      id: 'R2', nome: 'Robô 2', funcao: 'Instalação da bateria',
      pos: [30, -180], ferramenta: 'garra',
      sentido: [1, 1, 1, 1, 1], limites: Array(6).fill([0, 180]),
    },
    {
      id: 'R3', nome: 'Robô 3', funcao: 'Casamento da carroceria',
      pos: [-390, -170], ferramenta: 'eletroima',
      sentido: [1, 1, 1, 1, 1], limites: Array(6).fill([0, 180]),
    },
  ] as RobotConfig[],

  /** Postos de trabalho (centro em mm, rotação em graus). */
  postos: {
    /** Berço cinza onde o operador coloca a bateria; o R1 desce as pontas de prova nela. */
    // encaixe: centro do rebaixo onde vai o case de pilhas, em mm a partir do centro da peça (X, Z locais)
    // yaw 135°: invertido e girado ~45°, com os 6 furos de medição virados para o R1
    // furosMedicao: centro dos 6 furos em volta do LED (X, Z locais, mm), onde entram as pontas do R1
    dispositivo: { pos: [165, -10] as [number, number], yaw: 135, alturaApoio: 30, encaixe: [0, -30] as [number, number], furosMedicao: [0, 62.1] as [number, number], topo: 30 },
    descarte: { pos: [-25, 15] as [number, number], yaw: 0, alturaApoio: 0 },
    /** Assoalho: lado retangular (traseira) virado para a canaleta, frente arredondada para o operador. */
    // O carrinho tem 2 andares: 1º = componentes (Nano, L298N, motores, servo, HC-06);
    // 2º = capa sobre os 4 pinos, com o berço do case de pilhas.
    // alturaDeck = topo da capa (mm); encaixeBateria = centro do berço (X, Z locais, mm)
    // elevacao = quanto as rodas levantam o carrinho do chão (mm), como no carrinho real
    chassi: { pos: [-175, -160] as [number, number], yaw: 180, elevacao: 16, alturaDeck: 46, encaixeBateria: [0, 2.7] as [number, number] },
    berçoCarroceria: { pos: [-360, 52] as [number, number], yaw: -90, alturaApoio: 10 },
  },

  /** Itens de cenário. */
  cenario: {
    andon: [488, -300] as [number, number],
    fonte: [415, -322] as [number, number],
    botoeira: [405, 345] as [number, number],
    canaletaZ: -372,
    arduinos: [
      { nome: 'Uno central (supervisório)', placa: 'uno', link: 'MASTER', pos: [145, -330] as [number, number] },
      { nome: 'Uno R1', placa: 'uno', link: 'R1', pos: [230, -332] as [number, number] },
      { nome: 'Uno R2', placa: 'uno', link: 'R2', pos: [-70, -330] as [number, number] },
      { nome: 'Uno R3', placa: 'uno', link: 'R3', pos: [-285, -335] as [number, number] },
      { nome: 'Mega do dispositivo (leitura das pilhas)', placa: 'mega', link: 'DISP', pos: [275, 115] as [number, number] },
    ] as { nome: string; placa: 'uno' | 'mega'; link: 'MASTER' | 'R1' | 'R2' | 'R3' | 'DISP'; pos: [number, number] }[],
    rele: [-475, -320] as [number, number],
  },

  /** Ajuste de direção da carroceria importada (0 ou 180) caso a frente fique invertida. */
  carroceriaYawOffset: 0,

  /** Depois do casamento o ID. Buzz sai andando (Arduino Nano no assoalho). Ideia ainda em aberto. */
  // igual ao carrinho real: anda 4 s em linha reta quando recebe o GO do R3
  veiculo: { saiAndando: true, distancia: 620, duracaoS: 4 },

  /** Modo real (bancada física). */
  real: {
    /** Tempo máximo entre o sinal de início (Rn;START) e o de fim (Rn;DONE) antes de acusar falha. */
    timeoutFimS: 120,
  },

  teste: {
    /** Pilhas de 1,5 V. Se qualquer pilha medir 1,30 V ou menos, o pack é reprovado (valor final do grupo). */
    limiteV: 1.3,
    nominalV: [1.42, 1.6] as [number, number],
    defeitoV: [1.0, 1.3] as [number, number],
    /** Probabilidade de um pack sair com defeito na simulação. */
    taxaDefeito: 0.2,
    duracaoS: 2.6,
  },

  movimento: {
    /** Velocidade máxima de junta (°/s) na simulação. */
    velocidade: 75,
    folgaAproximacao: 55, // mm acima do ponto de pega
    garraAberta: 40,
    garraFechada: 125,
  },
}

export function robotConfig(id: RobotId): RobotConfig {
  return BANCADA.robos.find((r) => r.id === id)!
}
