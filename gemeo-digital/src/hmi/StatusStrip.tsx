import { setPage, useTwin } from '../store/useTwin'
import { hhmmss } from './csv'
import { LEVEL_COLOR, LEVEL_LABEL } from './labels'

const fmtS = (v: number | null) => (v == null ? '—' : `${v.toFixed(1).replace('.', ',')} s`)

/** Prévia compacta embaixo da cena: alarme mais recente, último evento e três números. */
export function StatusStrip() {
  const alarm = useTwin((s) => s.alarms.find((a) => a.active && !a.acked))
  const pending = useTwin((s) => s.alarms.filter((a) => a.active && !a.acked).length)
  const ackAll = useTwin((s) => s.ackAll)
  const event = useTwin((s) => s.events[0])
  const c = useTwin((s) => s.counters)
  return (
    <section className="strip" aria-label="Resumo">
      <div className={`strip-alarm ${alarm ? 'is-on' : ''}`} style={alarm ? { ['--c' as string]: LEVEL_COLOR[alarm.level] } : undefined}>
        {alarm ? (
          <>
            <span className="lvl" style={{ ['--c' as string]: LEVEL_COLOR[alarm.level] }}>{LEVEL_LABEL[alarm.level]}</span>
            <span className="strip-text" title={alarm.msg}><b>{alarm.source}</b> {alarm.msg}</span>
            {pending > 1 && <span className="strip-more">+{pending - 1}</span>}
            <button className="btn-small" onClick={ackAll}>Reconhecer</button>
          </>
        ) : (
          <span className="strip-ok">Sem alarmes pendentes</span>
        )}
      </div>
      <div className="strip-event">
        {event && (
          <>
            <time>{hhmmss(event.ts)}</time>
            <span className="strip-text" title={event.msg}><b>{event.source}</b> {event.msg}</span>
          </>
        )}
      </div>
      <dl className="strip-stats">
        <div><dt>Montados</dt><dd>{c.produced}</dd></div>
        <div><dt>Descartes</dt><dd>{c.rejected}</dd></div>
        <div><dt>Ciclo médio</dt><dd>{fmtS(c.avgCycle)}</dd></div>
      </dl>
      <button className="btn strip-open" onClick={() => setPage('dados')}>Ver dados</button>
    </section>
  )
}
