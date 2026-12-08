import { useEffect, useState } from 'react'
import { setPage, useTwin } from '../store/useTwin'
import { engine } from '../data/engine'
import { SYS_COLOR, SYS_LABEL } from './labels'
import { LINK_INFO, rootCause } from '../data/links'

function Clock() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 1000)
    return () => clearInterval(t)
  }, [])
  return <time className="clock">{now.toLocaleTimeString('pt-BR')}</time>
}

export function TopBar() {
  const sys = useTwin((s) => s.sys)
  const mode = useTwin((s) => s.mode)
  const ws = useTwin((s) => s.ws.status)
  const stopRequested = useTwin((s) => s.stopRequested)
  const active = useTwin((s) => s.alarms.filter((a) => a.active && !a.acked).length)
  const page = useTwin((s) => s.ui.page)
  const links = useTwin((s) => s.links)
  const cause = rootCause(links)
  const allOk = Object.values(links).every((l) => l.status === 'ok')
  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark" aria-hidden />
        <div>
          <h1>Bancada ID. Buzz</h1>
          <p>Gêmeo digital da montagem robotizada</p>
        </div>
      </div>

      <nav className="pages" aria-label="Telas">
        <button className={page === 'operacao' ? 'on' : ''} aria-current={page === 'operacao' ? 'page' : undefined} onClick={() => setPage('operacao')}>Operação</button>
        <button className={page === 'dados' ? 'on' : ''} aria-current={page === 'dados' ? 'page' : undefined} onClick={() => setPage('dados')}>Dados</button>
      </nav>

      <div className="topbar-right">
        <div className="segmented" role="radiogroup" aria-label="Fonte de dados">
          {(['SIM', 'REAL'] as const).map((m) => (
            <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'on' : ''} onClick={() => engine.setMode(m)}>
              {m === 'SIM' ? 'Simulação' : 'Bancada real'}
            </button>
          ))}
        </div>
        <button
          className={`link-status ${cause ? 'is-bad' : ''}`}
          title={cause ? `${LINK_INFO[cause].down}. ${links[cause].detail}` : 'Ver a cadeia de comunicação'}
          onClick={() => { const s = useTwin.getState(); setPage('operacao'); s.set({ ui: { ...s.ui, page: 'operacao', tab: 'conexao' } }) }}
        >
          <i className={cause ? 'bad' : allOk ? 'ok' : 'warn'} />
          {cause ? LINK_INFO[cause].down : mode === 'SIM' ? 'Comunicação simulada' : allOk ? 'Bancada conectada' : ws === 'conectando' ? 'Conectando ao backend…' : 'Aguardando a bancada'}
        </button>
        {active > 0 && (
          <button className="alarm-count" onClick={() => setPage('dados')} title="Ver alarmes na página Dados">
            {active} {active === 1 ? 'alarme' : 'alarmes'}
          </button>
        )}
        <div className={`sys-state sys-${sys.toLowerCase()}`} style={{ ['--c' as string]: SYS_COLOR[sys] }}>
          <i />
          <span>{stopRequested && sys === 'RUNNING' ? 'Parando ao fim do ciclo' : SYS_LABEL[sys]}</span>
        </div>
        <Clock />
      </div>
    </header>
  )
}
