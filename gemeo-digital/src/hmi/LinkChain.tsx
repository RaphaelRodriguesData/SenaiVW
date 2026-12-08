import { LINK_INFO, LINK_ORDER, effective, rootCause, type LinkId } from '../data/links'
import { useTwin } from '../store/useTwin'
import { hhmmss } from './csv'

const STATUS_TEXT = { ok: 'ok', down: 'falha', unknown: 'aguardando', blocked: 'sem dados' } as const

/** Cadeia Gêmeo → ponte Python → USB → Uno central → robôs, com o primeiro elo em falha destacado. */
export function LinkChain() {
  const links = useTwin((s) => s.links)
  const mode = useTwin((s) => s.mode)
  const cause = rootCause(links)
  const row = (id: LinkId) => {
    const st = effective(links, id)
    const info = LINK_INFO[id]
    const isCause = id === cause
    return (
      <li key={id} className={`link link-${st} ${isCause ? 'is-cause' : ''} ${info.parent === 'MASTER' ? 'is-leaf' : ''}`}>
        <i aria-hidden />
        <div>
          <b>{info.name}</b>
          <small>{info.medium}</small>
        </div>
        <span className="link-st">
          {STATUS_TEXT[st]}
          {st === 'blocked' && info.parent ? ` (${LINK_INFO[info.parent].name.toLowerCase()})` : ''}
        </span>
        {st === 'down' && links[id].detail && <p className="link-detail">{links[id].detail} · desde {hhmmss(links[id].since)}</p>}
      </li>
    )
  }
  return (
    <div className="chain">
      {cause ? (
        <div className="diag is-bad" role="alert">
          <b>{LINK_INFO[cause].down}</b>
          {links[cause].detail && <span>{links[cause].detail}</span>}
          <p>{LINK_INFO[cause].hint}</p>
        </div>
      ) : (
        <div className="diag">
          <b>{mode === 'SIM' ? 'Comunicação simulada: todos os elos ok' : LINK_ORDER.every((id) => links[id].status === 'ok') ? 'Bancada conectada: todos os elos ok' : 'Aguardando dados da bancada'}</b>
          {mode === 'SIM' && <p>Para ver como o gêmeo aponta uma falha, use Falhas → Perda de comunicação.</p>}
        </div>
      )}
      <ol className="links">
        <li className="link link-ok">
          <i aria-hidden />
          <div>
            <b>Gêmeo digital</b>
            <small>este navegador</small>
          </div>
          <span className="link-st">ok</span>
        </li>
        {(['WS', 'USB', 'MASTER'] as LinkId[]).map(row)}
        <li className="links-bus" aria-hidden>corrente de início/fim: central → R1 → R2 → R3 → central</li>
        {(['R1', 'R2', 'R3', 'DISP'] as LinkId[]).map(row)}
      </ol>
    </div>
  )
}
