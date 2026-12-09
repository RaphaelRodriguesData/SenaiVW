import { useMemo, useState } from 'react'
import { BANCADA } from '../config/bancada.config'
import { ackAlarm, useTwin, type AlarmLevel } from '../store/useTwin'
import { CycleChart, PackChart } from './charts'
import { copyText, csv, download, hhmmss } from './csv'
import { LEVEL_COLOR, LEVEL_LABEL } from './labels'

const fmtS = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${v.toFixed(1).replace('.', ',')} s`)
const LEVELS: AlarmLevel[] = ['EMERGENCY', 'CRITICAL', 'ERROR', 'WARNING']

function Kpis() {
  const c = useTwin((s) => s.counters)
  const history = useTwin((s) => s.history)
  const tests = useTwin((s) => s.tests)
  const alarms = useTwin((s) => s.alarms)
  const best = history.length ? Math.min(...history.map((h) => h.cycle)) : null
  const okTests = tests.filter((t) => t.ok).length
  const active = alarms.filter((a) => a.active && !a.acked).length
  const tiles: { label: string; value: string; note: string; tone?: 'warn' | 'bad' }[] = [
    { label: 'ID. Buzz montados', value: String(c.produced), note: history.length ? `último às ${hhmmss(history[history.length - 1].ts)}` : 'nenhum ainda' },
    { label: 'Ciclo médio', value: fmtS(c.avgCycle), note: `último ${fmtS(c.lastCycle)}` },
    { label: 'Melhor ciclo', value: fmtS(best), note: history.length ? `em ${history.length} ${history.length === 1 ? 'veículo' : 'veículos'}` : '—' },
    { label: 'Aprovação no teste', value: tests.length ? `${Math.round((okTests / tests.length) * 100)}%` : '—', note: `${okTests} de ${tests.length} ${tests.length === 1 ? 'pack' : 'packs'}` },
    { label: 'Packs descartados', value: String(c.rejected), note: tests.length ? `${tests.length - okTests} reprovados no teste` : '—', tone: c.rejected ? 'warn' : undefined },
    { label: 'Alarmes não reconhecidos', value: String(active), note: `${alarms.length} no histórico`, tone: active ? 'bad' : undefined },
  ]
  return (
    <div className="kpis">
      {tiles.map((t) => (
        <div key={t.label} className={`kpi ${t.tone ? `is-${t.tone}` : ''}`}>
          <span>{t.label}</span>
          <b>{t.value}</b>
          <small>{t.note}</small>
        </div>
      ))}
    </div>
  )
}

const inPreview = typeof window !== 'undefined' && window.self !== window.top

function ReportButton() {
  const [busy, setBusy] = useState(false)
  const make = async () => {
    setBusy(true)
    try {
      const { buildReport, reportFileName } = await import('../report/buildReport')
      const s = useTwin.getState()
      const now = new Date()
      const doc = buildReport({ history: s.history, tests: s.tests, alarms: s.alarms, events: s.events, counters: s.counters, mode: s.mode, limitV: BANCADA.teste.limiteV, generatedAt: now })
      doc.save(reportFileName(now))
      s.log('OPERADOR', 'Relatório PDF gerado')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="report-btn">
      <button className="btn btn-primary" onClick={make} disabled={busy}>{busy ? 'Gerando…' : 'Gerar relatório PDF'}</button>
      {inPreview && <small>Neste preview o navegador pode bloquear o download. Na versão local (npm run dev) funciona.</small>}
    </div>
  )
}

function Exports() {
  const [msg, setMsg] = useState('')
  const flash = (t: string) => {
    setMsg(t)
    setTimeout(() => setMsg(''), 2200)
  }
  const get = () => useTwin.getState()
  const items: [string, string, () => string][] = [
    ['Produção', 'producao-idbuzz.csv', () => csv.producao(get().history)],
    ['Testes de pilhas', 'testes-pilhas.csv', () => csv.testes(get().tests)],
    ['Eventos', 'eventos.csv', () => csv.eventos(get().events)],
    ['Alarmes', 'alarmes.csv', () => csv.alarmes(get().alarms)],
  ]
  return (
    <div className="exports">
      <span>Exportar CSV</span>
      {items.map(([label, file, make]) => (
        <span key={file} className="export-item">
          <button className="btn-small" onClick={() => { download(file, make()); flash(`${file} baixado`) }}>{label}</button>
          <button className="btn-small icon" title={`Copiar ${label.toLowerCase()} para a área de transferência`} aria-label={`Copiar ${label}`} onClick={async () => flash((await copyText(make())) ? `${label} copiado` : 'Não foi possível copiar')}>
            <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden><rect x="5" y="5" width="9" height="9" rx="1.5" fill="none" stroke="currentColor" strokeWidth="1.5" /><path d="M11 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h.5" fill="none" stroke="currentColor" strokeWidth="1.5" /></svg>
          </button>
        </span>
      ))}
      <output className="hint" aria-live="polite">{msg}</output>
    </div>
  )
}

function AlarmTable() {
  const alarms = useTwin((s) => s.alarms)
  const ackAll = useTwin((s) => s.ackAll)
  const [levels, setLevels] = useState<Set<AlarmLevel>>(new Set(LEVELS))
  const [onlyActive, setOnlyActive] = useState(false)
  const [q, setQ] = useState('')
  const rows = useMemo(
    () =>
      alarms.filter(
        (a) => levels.has(a.level) && (!onlyActive || (a.active && !a.acked)) && (!q || `${a.source} ${a.msg}`.toLowerCase().includes(q.toLowerCase())),
      ),
    [alarms, levels, onlyActive, q],
  )
  const toggle = (l: AlarmLevel) => {
    const n = new Set(levels)
    if (n.has(l)) n.delete(l)
    else n.add(l)
    setLevels(n)
  }
  return (
    <section className="dpanel">
      <header>
        <h2>Alarmes <small>{rows.length} de {alarms.length}</small></h2>
        <button className="btn-small" disabled={!alarms.some((a) => a.active && !a.acked)} onClick={ackAll}>Reconhecer todos</button>
      </header>
      <div className="filters">
        {LEVELS.map((l) => (
          <button key={l} className={`chip ${levels.has(l) ? 'on' : ''}`} aria-pressed={levels.has(l)} style={{ ['--c' as string]: LEVEL_COLOR[l] }} onClick={() => toggle(l)}>
            <i />{LEVEL_LABEL[l]}
          </button>
        ))}
        <label className="check"><input type="checkbox" checked={onlyActive} onChange={(e) => setOnlyActive(e.target.checked)} /> <span>Só não reconhecidos</span></label>
        <input className="search" type="search" placeholder="Buscar origem ou texto" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="dtable">
        {rows.length === 0 ? (
          <p className="empty">{alarms.length ? 'Nenhum alarme com esses filtros.' : 'Nenhum alarme registrado. Use a aba Falhas para provocar um.'}</p>
        ) : (
          <table>
            <thead><tr><th>Horário</th><th>Nível</th><th>Origem</th><th>Mensagem</th><th>Situação</th></tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.id} className={a.active && !a.acked ? 'is-active' : !a.active ? 'is-past' : ''}>
                  <td className="t">{hhmmss(a.ts)}</td>
                  <td className="lv"><span className="lvl" style={{ ['--c' as string]: LEVEL_COLOR[a.level] }}>{LEVEL_LABEL[a.level]}</span></td>
                  <td className="src">{a.source}</td>
                  <td>{a.msg}</td>
                  <td className="st">
                    {a.active && !a.acked ? <button className="btn-small" onClick={() => ackAlarm(a.id)}>Reconhecer</button> : a.active ? 'Reconhecido' : 'Normalizado'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </section>
  )
}

function EventTable() {
  const events = useTwin((s) => s.events)
  const [src, setSrc] = useState('')
  const [q, setQ] = useState('')
  const sources = useMemo(() => [...new Set(events.map((e) => e.source))].sort(), [events])
  const rows = useMemo(
    () => events.filter((e) => (!src || e.source === src) && (!q || e.msg.toLowerCase().includes(q.toLowerCase()))),
    [events, src, q],
  )
  return (
    <section className="dpanel">
      <header>
        <h2>Eventos <small>{rows.length} de {events.length}</small></h2>
      </header>
      <div className="filters">
        <label className="select">
          <span>Origem</span>
          <select value={src} onChange={(e) => setSrc(e.target.value)}>
            <option value="">Todas</option>
            {sources.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
        <input className="search" type="search" placeholder="Buscar texto" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="dtable">
        <table>
          <thead><tr><th>Horário</th><th>Origem</th><th>Evento</th></tr></thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="t">{hhmmss(e.ts)}</td>
                <td className="src">{e.source}</td>
                <td style={e.level && e.level !== 'INFO' ? { color: LEVEL_COLOR[e.level] } : undefined}>{e.msg}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

export function DataPage() {
  const history = useTwin((s) => s.history)
  const tests = useTwin((s) => s.tests)
  const mode = useTwin((s) => s.mode)
  const limit = BANCADA.teste.limiteV
  const lastCycles = history.slice(-40)
  const lastTests = tests.slice(-40)
  return (
    <div className="data-page">
      <div className="data-head">
        <div>
          <h1>Dados da produção</h1>
          <p>Atualiza ao vivo a partir da {mode === 'SIM' ? 'simulação' : 'bancada real'}. A linha continua rodando enquanto você está aqui.</p>
        </div>
        <div className="data-actions">
          <ReportButton />
          <Exports />
        </div>
      </div>
      <Kpis />
      <div className="data-charts">
        <section className="dpanel">
          <header>
            <h2>Tempo de ciclo por veículo</h2>
            <small>{lastCycles.length > 1 ? `últimos ${lastCycles.length}` : ''}</small>
          </header>
          {lastCycles.length ? (
            <>
              <CycleChart data={lastCycles} />
              <p className="chart-note"><i className="dot-warn" aria-hidden /> houve pack descartado antes desse veículo</p>
            </>
          ) : (
            <p className="empty">Nenhum veículo concluído. Pressione Start na Operação e os ciclos aparecem aqui.</p>
          )}
        </section>
        <section className="dpanel">
          <header>
            <h2>Menor tensão de cada pack testado</h2>
            <small>{lastTests.length > 1 ? `últimos ${lastTests.length}` : ''}</small>
          </header>
          {lastTests.length ? (
            <>
              <PackChart data={lastTests} limit={limit} />
              <p className="chart-note"><i className="dot-bad" aria-hidden /> não conforme (alguma pilha no limite ou abaixo) · passe o mouse para ver as 6 pilhas</p>
            </>
          ) : (
            <p className="empty">Nenhum pack testado ainda.</p>
          )}
        </section>
      </div>
      <div className="data-tables">
        <AlarmTable />
        <EventTable />
      </div>
    </div>
  )
}
