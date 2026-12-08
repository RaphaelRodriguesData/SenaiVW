/**
 * Protocolo texto entre o Uno central (via ponte Python / WebSocket) e o gêmeo digital.
 * Mesmo formato ID;TIPO;DADO da serial — a ponte só repassa.
 *
 *  Uno central -> gêmeo (eventos do ciclo — é o mínimo necessário)
 *    R1;START                          o central mandou o R1 começar o ciclo próprio
 *    R1;DONE                           o R1 avisou que terminou
 *    DISP;CELLS;1.45,1.47,...          tensões das 6 pilhas (Mega)
 *    DISP;RESULT;OK | NOK
 *    R2;START  R2;DONE  R3;START  R3;DONE
 *
 *  Opcionais
 *    R2;STATUS;OFFLINE                 robô não respondeu ao central
 *    DISP;STATUS;OFFLINE               Mega não respondeu
 *    R1;JOINTS;90,45,120,30,90,40      ângulos reais (se vierem, têm prioridade sobre a animação)
 *    R3;MAGNET;1                       eletroímã
 *    SYS;STATE;RUNNING                 OFFLINE | INITIALIZING | IDLE | RUNNING | PAUSED | ERROR | EMERGENCY | COMPLETED
 *    SYS;COUNT;produzidos,aprovadas,reprovadas
 *    ALARM;ERROR;R2;Servo travado      nível;origem;mensagem
 *
 *  Gêmeo -> Uno central (comandos do operador)
 *    CMD;START | CMD;PAUSE | CMD;STOP | CMD;RESET | CMD;EMERGENCY
 *    CMD;JOG;R1;2;120   CMD;MAGNET;R3;1   CMD;HOME;ALL
 *
 * Também aceita JSON: {"id":"R1","tipo":"START","dado":""}
 */
export interface Message {
  id: string
  type: string
  data: string[]
}

export function parse(raw: string): Message | null {
  const line = raw.trim()
  if (!line) return null
  if (line.startsWith('{')) {
    try {
      const j = JSON.parse(line)
      const dado = Array.isArray(j.dado) ? j.dado.map(String) : String(j.dado ?? '').split(';')
      return { id: String(j.id).toUpperCase(), type: String(j.tipo).toUpperCase(), data: dado }
    } catch {
      return null
    }
  }
  const [id, type, ...rest] = line.split(';')
  if (!id || !type) return null
  return { id: id.toUpperCase(), type: type.toUpperCase(), data: rest }
}

export const cmd = (...parts: (string | number)[]) => ['CMD', ...parts].join(';')
