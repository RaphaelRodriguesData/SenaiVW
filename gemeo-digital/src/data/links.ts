/**
 * Cadeia de comunicação da bancada real, na ordem em que a informação passa:
 *
 *   Gêmeo ←WebSocket→ ponte Python ←USB→ Uno central ←sinais início/fim→ R1 · R2 · R3 · Mega
 *
 * Quando um elo cai, tudo que vem depois dele fica sem dados. O diagnóstico aponta o
 * PRIMEIRO elo com falha (a causa) e não os efeitos em cascata.
 */
export type LinkId = 'WS' | 'USB' | 'MASTER' | 'R1' | 'R2' | 'R3' | 'DISP'
export type LinkStatus = 'ok' | 'down' | 'unknown'

export interface LinkState {
  status: LinkStatus
  detail: string
  since: number
}

export const LINK_ORDER: LinkId[] = ['WS', 'USB', 'MASTER', 'R1', 'R2', 'R3', 'DISP']

export const LINK_INFO: Record<LinkId, { name: string; medium: string; parent: LinkId | null; down: string; hint: string }> = {
  WS: {
    name: 'Backend Python',
    medium: 'WebSocket',
    parent: null,
    down: 'Backend Python não conectado',
    hint: 'Abra um terminal e rode: python tools/serial_ws_bridge.py --port COM3 (confira o endereço na aba Conexão).',
  },
  USB: {
    name: 'Cabo USB',
    medium: 'Serial 9600',
    parent: 'WS',
    down: 'USB não conectado',
    hint: 'Confira o cabo e a porta COM (python tools/serial_ws_bridge.py --list). Feche o Monitor Serial da IDE do Arduino, ele prende a porta.',
  },
  MASTER: {
    name: 'Uno central',
    medium: 'supervisório',
    parent: 'USB',
    down: 'Uno central não responde',
    hint: 'A porta abriu, mas não chegam dados. Confira se o sketch do Uno central está carregado, se ele imprime as mensagens (Serial.println) e se o baud é 9600.',
  },
  R1: {
    name: 'Robô 1',
    medium: 'sinais início/fim',
    parent: 'MASTER',
    down: 'R1 não respondeu',
    hint: 'Confira o fio de início (central D13 → R1 D13, com 10k ao GND), o fio de fim (R1 D12 → central D5), o GND comum, a alimentação do R1 e se o sketch dele tem pontos gravados.',
  },
  R2: {
    name: 'Robô 2',
    medium: 'sinais início/fim',
    parent: 'MASTER',
    down: 'R2 não respondeu',
    hint: 'Confira o fio de início (R1 D12 → R2 D13, com 10k ao GND), o fio de fim (R2 D12 → central D6), o GND comum, a alimentação do R2 e se o sketch dele tem pontos gravados.',
  },
  R3: {
    name: 'Robô 3',
    medium: 'sinais início/fim',
    parent: 'MASTER',
    down: 'R3 não respondeu',
    hint: 'Confira o fio de início (R2 D12 → R3 D13, com 10k ao GND), o fio de fim (R3 D2 → central D7, com 10k ao GND), o GND comum, a alimentação do R3 e se o sketch dele tem pontos gravados.',
  },
  DISP: {
    name: 'Mega do dispositivo',
    medium: 'leitura das pilhas',
    parent: 'MASTER',
    down: 'Mega do dispositivo não respondeu',
    hint: 'Confira a ligação entre o Mega e o Uno central, o GND comum e os 6 divisores de tensão do R1.',
  },
}

/** Estado efetivo: se o elo de cima caiu, os de baixo ficam "sem dados" (não é culpa deles). */
export function effective(links: Record<LinkId, LinkState>, id: LinkId): LinkStatus | 'blocked' {
  let p = LINK_INFO[id].parent
  while (p) {
    if (links[p].status !== 'ok') return 'blocked'
    p = LINK_INFO[p].parent
  }
  return links[id].status
}

/** Primeira falha na cadeia (a causa). Robôs/dispositivo só contam se o Uno central está ok. */
export function rootCause(links: Record<LinkId, LinkState>): LinkId | null {
  for (const id of LINK_ORDER) if (effective(links, id) === 'down') return id
  return null
}

export const initialLinks = (status: LinkStatus): Record<LinkId, LinkState> =>
  Object.fromEntries(LINK_ORDER.map((id) => [id, { status, detail: '', since: Date.now() }])) as Record<LinkId, LinkState>
