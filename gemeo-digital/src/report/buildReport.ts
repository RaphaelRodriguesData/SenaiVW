/**
 * Relatório de produção em PDF (A4, vetorial). Função pura: recebe os dados e devolve o jsPDF,
 * então roda tanto no navegador quanto no Node (scripts/report-sample.ts).
 */
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'
import type { Alarm, Counters, CycleRecord, LogEvent, TestRecord } from '../store/useTwin'

export interface ReportData {
  history: CycleRecord[]
  tests: TestRecord[]
  alarms: Alarm[]
  events: LogEvent[]
  counters: Counters
  mode: 'SIM' | 'REAL'
  limitV: number
  generatedAt: Date
}

type RGB = [number, number, number]
const C = {
  ink: [26, 31, 37] as RGB,
  muted: [93, 103, 115] as RGB,
  faint: [140, 149, 160] as RGB,
  line: [215, 220, 225] as RGB,
  soft: [244, 246, 248] as RGB,
  band: [31, 37, 44] as RGB,
  mark: [79, 120, 163] as RGB,
  bad: [214, 64, 69] as RGB,
  warn: [201, 138, 0] as RGB,
  lime: [196, 224, 0] as RGB,
  white: [255, 255, 255] as RGB,
}
const LEVEL: Record<string, string> = { INFO: 'Info', WARNING: 'Atenção', ERROR: 'Erro', CRITICAL: 'Crítico', EMERGENCY: 'Emergência' }

const n1 = (v: number) => v.toFixed(1).replace('.', ',')
const n2 = (v: number) => v.toFixed(2).replace('.', ',')
const hms = (ts: number) => new Date(ts).toLocaleTimeString('pt-BR')
const dateTime = (d: Date) => `${d.toLocaleDateString('pt-BR')} às ${d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`

const W = 210
const M = 15 // margem
const CW = W - 2 * M

export function buildReport(d: ReportData): jsPDF {
  const doc = new jsPDF({ unit: 'mm', format: 'a4' })
  const fill = (c: RGB) => doc.setFillColor(...c)
  const stroke = (c: RGB) => doc.setDrawColor(...c)
  const ink = (c: RGB) => doc.setTextColor(...c)
  const font = (size: number, style: 'normal' | 'bold' = 'normal') => {
    doc.setFont('helvetica', style)
    doc.setFontSize(size)
  }

  // ---------- cabeçalho ----------
  fill(C.band)
  doc.rect(0, 0, W, 32, 'F')
  fill(C.white)
  doc.roundedRect(M, 9, 12, 6.2, 1.2, 1.2, 'F')
  fill(C.ink)
  doc.rect(M, 15, 12, 0.8, 'F')
  fill(C.lime)
  doc.roundedRect(M, 15.6, 12, 6.2, 1.2, 1.2, 'F')
  font(18, 'bold')
  ink(C.white)
  doc.text('Relatório de produção', M + 18, 15.5)
  font(10)
  ink([175, 185, 196])
  doc.text('Bancada ID. Buzz · gêmeo digital da montagem robotizada', M + 18, 21.5)
  font(9)
  doc.text(`Gerado em ${dateTime(d.generatedAt)}`, W - M, 13.5, { align: 'right' })
  doc.text(`Fonte dos dados: ${d.mode === 'SIM' ? 'simulação' : 'bancada real (WebSocket)'}`, W - M, 18.5, { align: 'right' })
  const span = d.history.length ? `${hms(d.history[0].ts)} a ${hms(d.history[d.history.length - 1].ts)}` : 'sem veículos concluídos'
  doc.text(`Período: ${span}`, W - M, 23.5, { align: 'right' })

  let y = 42

  // ---------- indicadores ----------
  const okTests = d.tests.filter((t) => t.ok).length
  const best = d.history.length ? Math.min(...d.history.map((h) => h.cycle)) : null
  const pending = d.alarms.filter((a) => a.active && !a.acked).length
  const kpis: [string, string, string, RGB?][] = [
    ['ID. Buzz montados', String(d.counters.produced), d.history.length ? `último às ${hms(d.history[d.history.length - 1].ts)}` : '—'],
    ['Ciclo médio', d.counters.avgCycle != null ? `${n1(d.counters.avgCycle)} s` : '—', d.counters.lastCycle != null ? `último ${n1(d.counters.lastCycle)} s` : '—'],
    ['Melhor ciclo', best != null ? `${n1(best)} s` : '—', `em ${d.history.length} ${d.history.length === 1 ? 'veículo' : 'veículos'}`],
    ['Aprovação no teste', d.tests.length ? `${Math.round((okTests / d.tests.length) * 100)}%` : '—', `${okTests} de ${d.tests.length} packs`],
    ['Packs descartados', String(d.counters.rejected), `limite por pilha ${n2(d.limitV)} V`, d.counters.rejected ? C.warn : undefined],
    ['Alarmes no período', String(d.alarms.length), pending ? `${pending} sem reconhecimento` : 'todos reconhecidos', pending ? C.bad : undefined],
  ]
  const kw = (CW - 2 * 5) / 3
  const kh = 21
  kpis.forEach(([label, value, note, tone], i) => {
    const x = M + (i % 3) * (kw + 5)
    const yy = y + Math.floor(i / 3) * (kh + 5)
    fill(C.soft)
    doc.roundedRect(x, yy, kw, kh, 1.5, 1.5, 'F')
    font(8.5)
    ink(C.muted)
    doc.text(label, x + 4, yy + 6)
    font(17, 'bold')
    ink(tone ?? C.ink)
    doc.text(value, x + 4, yy + 14)
    font(7.5)
    ink(C.faint)
    doc.text(note, x + 4, yy + 18.5)
  })
  y += 2 * kh + 5 + 11

  // ---------- gráficos ----------
  const chartFrame = (title: string, subtitle: string) => {
    font(11, 'bold')
    ink(C.ink)
    doc.text(title, M, y)
    font(8)
    ink(C.faint)
    doc.text(subtitle, W - M, y, { align: 'right' })
    y += 4
  }
  const axis = (x0: number, y0: number, w: number, h: number, ticks: number[], max: number, fmt: (v: number) => string) => {
    font(7)
    ticks.forEach((t) => {
      const ty = y0 + h * (1 - t / max)
      stroke(C.line)
      doc.setLineWidth(0.2)
      doc.line(x0, ty, x0 + w, ty)
      ink(C.faint)
      doc.text(fmt(t), x0 - 2, ty + 1, { align: 'right' })
    })
  }

  // tempo de ciclo
  const cyc = d.history.slice(-40)
  chartFrame('Tempo de ciclo por veículo', cyc.length ? `${cyc.length === d.history.length ? 'todos os' : 'últimos'} ${cyc.length} veículos · segundos` : '')
  {
    const x0 = M + 10, h = 44, w = CW - 10, y0 = y + 2
    if (!cyc.length) {
      font(9); ink(C.faint); doc.text('Nenhum veículo concluído no período.', M, y0 + 10)
    } else {
      const max = Math.ceil((Math.max(...cyc.map((c) => c.cycle)) * 1.15) / 5) * 5
      axis(x0, y0, w, h, [0, max / 2, max], max, (v) => `${Math.round(v)} s`)
      const slots = Math.max(cyc.length, 12)
      const bw = w / slots
      const avg = cyc.reduce((a, b) => a + b.cycle, 0) / cyc.length
      cyc.forEach((c, i) => {
        const bh = (h * c.cycle) / max
        const bx = x0 + i * bw + bw * 0.12
        fill(C.mark)
        doc.roundedRect(bx, y0 + h - bh, bw * 0.76, bh, 0.6, 0.6, 'F')
        doc.rect(bx, y0 + h - Math.min(bh, 1), bw * 0.76, Math.min(bh, 1), 'F')
        if (c.rejectedBefore) {
          fill(C.warn)
          doc.circle(bx + bw * 0.38, y0 + h - bh - 2.2, 0.9, 'F')
        }
        if (cyc.length <= 20 || i % Math.ceil(cyc.length / 20) === 0) {
          font(6.5); ink(C.faint)
          doc.text(String(c.n), bx + bw * 0.38, y0 + h + 3.5, { align: 'center' })
        }
      })
      const ay = y0 + h * (1 - avg / max)
      stroke(C.ink)
      doc.setLineWidth(0.3)
      doc.setLineDashPattern([1.2, 1.2], 0)
      doc.line(x0, ay, x0 + w, ay)
      doc.setLineDashPattern([], 0)
      font(7.5, 'bold'); ink(C.ink)
      doc.text(`média ${n1(avg)} s`, x0 + w, ay - 1.5, { align: 'right' })
      font(7); ink(C.faint)
      fill(C.warn); doc.circle(M + 1, y0 + h + 8.2, 0.9, 'F')
      doc.text('pack descartado antes desse veículo', M + 3, y0 + h + 9)
    }
    y = y0 + h + 17
  }

  // tensões
  const tst = d.tests.slice(-40)
  chartFrame('Menor tensão de cada pack testado', tst.length ? `${tst.length === d.tests.length ? 'todos os' : 'últimos'} ${tst.length} packs · volts` : '')
  {
    const x0 = M + 10, h = 44, w = CW - 10, y0 = y + 2, max = 1.7
    if (!tst.length) {
      font(9); ink(C.faint); doc.text('Nenhum pack testado no período.', M, y0 + 10)
    } else {
      axis(x0, y0, w, h, [0, 0.5, 1, 1.5], max, (v) => `${v.toFixed(1).replace('.', ',')} V`)
      const ly = y0 + h * (1 - d.limitV / max)
      stroke(C.warn)
      doc.setLineWidth(0.4)
      doc.setLineDashPattern([1.5, 1], 0)
      doc.line(x0, ly, x0 + w, ly)
      doc.setLineDashPattern([], 0)
      font(7.5, 'bold'); ink(C.warn)
      doc.text(`limite ${n2(d.limitV)} V`, x0 + w, ly - 1.5, { align: 'right' })
      const step = w / Math.max(tst.length, 12)
      const px = (i: number) => x0 + (i + 0.5) * step
      const py = (v: number) => y0 + h * (1 - Math.max(0, Math.min(max, v)) / max)
      stroke([180, 196, 214])
      doc.setLineWidth(0.3)
      for (let i = 1; i < tst.length; i++) doc.line(px(i - 1), py(tst[i - 1].min), px(i), py(tst[i].min))
      tst.forEach((t, i) => {
        fill(C.white)
        doc.circle(px(i), py(t.min), 1.35, 'F')
        fill(t.ok ? C.mark : C.bad)
        doc.circle(px(i), py(t.min), 1, 'F')
        if (tst.length <= 20 || i % Math.ceil(tst.length / 20) === 0) {
          font(6.5); ink(C.faint)
          doc.text(String(t.n), px(i), y0 + h + 3.5, { align: 'center' })
        }
      })
      font(7); ink(C.faint)
      fill(C.mark); doc.circle(M + 1, y0 + h + 8.2, 0.9, 'F')
      doc.text('conforme', M + 3, y0 + h + 9)
      fill(C.bad); doc.circle(M + 19, y0 + h + 8.2, 0.9, 'F')
      doc.text('não conforme (alguma pilha abaixo do limite)', M + 21, y0 + h + 9)
    }
    y = y0 + h + 15
  }

  // ---------- tabelas ----------
  const base = {
    margin: { left: M, right: M, top: 18, bottom: 16 },
    styles: { font: 'helvetica', fontSize: 8, cellPadding: 1.6, textColor: C.ink, lineColor: C.line, lineWidth: 0.1 },
    headStyles: { fillColor: C.band, textColor: C.white, fontStyle: 'bold' as const, fontSize: 8 },
    alternateRowStyles: { fillColor: C.soft },
    theme: 'grid' as const,
  }
  const section = (title: string, note: string) => {
    const lastY = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY
    if (lastY) y = lastY + 11
    if (y > 260) {
      doc.addPage()
      y = 22
    }
    font(11, 'bold'); ink(C.ink)
    doc.text(title, M, y)
    font(8); ink(C.faint)
    doc.text(note, W - M, y, { align: 'right' })
    y += 3
  }

  section('Veículos concluídos', `${d.history.length} no período`)
  autoTable(doc, {
    ...base,
    startY: y,
    head: [['Nº', 'Horário', 'Tempo de ciclo', 'Packs descartados antes']],
    body: d.history.length ? d.history.map((h) => [h.n, hms(h.ts), `${n1(h.cycle)} s`, h.rejectedBefore]) : [['—', '—', '—', '—']],
    columnStyles: { 0: { halign: 'right', cellWidth: 12 }, 2: { halign: 'right' }, 3: { halign: 'right' } },
  })

  section('Testes de pilhas', `${d.tests.length} packs · valores abaixo de ${n2(d.limitV)} V em vermelho`)
  autoTable(doc, {
    ...base,
    startY: y,
    head: [['Pack', 'Horário', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'Menor', 'Resultado']],
    body: d.tests.length
      ? d.tests.map((t) => [t.n, hms(t.ts), ...t.cells.map(n2), n2(t.min), t.ok ? 'Conforme' : 'Não conforme'])
      : [['—', '—', '—', '—', '—', '—', '—', '—', '—', '—']],
    columnStyles: { 0: { halign: 'right', cellWidth: 12 }, 2: { halign: 'right' }, 3: { halign: 'right' }, 4: { halign: 'right' }, 5: { halign: 'right' }, 6: { halign: 'right' }, 7: { halign: 'right' }, 8: { halign: 'right', fontStyle: 'bold' } },
    didParseCell: (h) => {
      if (h.section !== 'body' || !d.tests.length) return
      const t = d.tests[h.row.index]
      if (h.column.index >= 2 && h.column.index <= 8) {
        const v = h.column.index === 8 ? t.min : t.cells[h.column.index - 2]
        if (v < d.limitV) { h.cell.styles.textColor = C.bad; h.cell.styles.fontStyle = 'bold' }
      }
      if (h.column.index === 9 && !t.ok) { h.cell.styles.textColor = C.bad; h.cell.styles.fontStyle = 'bold' }
    },
  })

  section('Alarmes', `${d.alarms.length} no período`)
  autoTable(doc, {
    ...base,
    startY: y,
    head: [['Horário', 'Nível', 'Origem', 'Mensagem', 'Situação']],
    body: d.alarms.length
      ? [...d.alarms].reverse().map((a) => [hms(a.ts), LEVEL[a.level], a.source, a.msg, a.active ? (a.acked ? 'Reconhecido' : 'Ativo') : 'Normalizado'])
      : [['—', '—', '—', 'Nenhum alarme no período', '—']],
    columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 20 }, 2: { cellWidth: 20 }, 4: { cellWidth: 22 } },
    didParseCell: (h) => {
      if (h.section !== 'body' || h.column.index !== 1 || !d.alarms.length) return
      const lvl = [...d.alarms].reverse()[h.row.index].level
      h.cell.styles.textColor = lvl === 'WARNING' ? C.warn : lvl === 'INFO' ? C.mark : C.bad
      h.cell.styles.fontStyle = 'bold'
    },
  })

  const lastEvents = d.events.slice(0, 40).reverse()
  section('Últimos eventos', `${lastEvents.length} de ${d.events.length}`)
  autoTable(doc, {
    ...base,
    startY: y,
    head: [['Horário', 'Origem', 'Evento']],
    body: lastEvents.length ? lastEvents.map((e) => [hms(e.ts), e.source, e.msg]) : [['—', '—', 'Nenhum evento']],
    columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 24 } },
  })

  // ---------- rodapé ----------
  const pages = doc.getNumberOfPages()
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p)
    stroke(C.line)
    doc.setLineWidth(0.2)
    doc.line(M, 287, W - M, 287)
    font(7.5); ink(C.faint)
    doc.text('Gêmeo digital · Bancada de montagem robotizada VW ID. Buzz', M, 291.5)
    doc.text(`Página ${p} de ${pages}`, W - M, 291.5, { align: 'right' })
    if (p > 1) {
      font(8, 'bold'); ink(C.muted)
      doc.text('Relatório de produção · Bancada ID. Buzz', M, 11)
      font(8); ink(C.faint)
      doc.text(dateTime(d.generatedAt), W - M, 11, { align: 'right' })
    }
  }
  return doc
}

export function reportFileName(d: Date) {
  const p = (v: number) => String(v).padStart(2, '0')
  return `relatorio-idbuzz-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.pdf`
}
