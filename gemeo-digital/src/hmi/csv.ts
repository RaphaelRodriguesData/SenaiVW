import type { Alarm, CycleRecord, LogEvent, TestRecord } from '../store/useTwin'
import { LEVEL_LABEL } from './labels'

const cell = (v: string | number) => {
  const s = String(v)
  return /[",;\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}
/** CSV com ';' e vírgula decimal: abre direto no Excel em português. */
export const toCsv = (rows: (string | number)[][]) => rows.map((r) => r.map(cell).join(';')).join('\n')
export const hhmmss = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR')
const dec = (v: number, d = 2) => v.toFixed(d).replace('.', ',')

export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob(['﻿' + text], { type: 'text/csv;charset=utf-8' }))
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export const csv = {
  producao: (h: CycleRecord[]) =>
    toCsv([
      ['veiculo', 'horario', 'tempo_ciclo_s', 'packs_descartados_antes'],
      ...h.map((r) => [r.n, hhmmss(r.ts), dec(r.cycle), r.rejectedBefore]),
    ]),
  testes: (t: TestRecord[]) =>
    toCsv([
      ['pack', 'horario', 'P1_V', 'P2_V', 'P3_V', 'P4_V', 'P5_V', 'P6_V', 'menor_V', 'resultado'],
      ...t.map((r) => [r.n, hhmmss(r.ts), ...r.cells.map((v) => dec(v)), dec(r.min), r.ok ? 'conforme' : 'nao conforme']),
    ]),
  eventos: (e: LogEvent[]) =>
    toCsv([['horario', 'origem', 'nivel', 'mensagem'], ...[...e].reverse().map((r) => [hhmmss(r.ts), r.source, r.level ? LEVEL_LABEL[r.level] : '', r.msg])]),
  alarmes: (a: Alarm[]) =>
    toCsv([
      ['horario', 'nivel', 'origem', 'mensagem', 'situacao'],
      ...[...a].reverse().map((r) => [hhmmss(r.ts), LEVEL_LABEL[r.level], r.source, r.msg, r.active ? (r.acked ? 'reconhecido' : 'ativo') : 'normalizado']),
    ]),
}
