import { BANCADA } from '../config/bancada.config'
import { engine } from '../data/engine'
import { useTwin } from '../store/useTwin'

function Commands() {
  const sys = useTwin((s) => s.sys)
  const mode = useTwin((s) => s.mode)
  const speed = useTwin((s) => s.speed)
  const continuous = useTwin((s) => s.continuous)
  const autoRefill = useTwin((s) => s.autoRefill)
  const set = useTwin((s) => s.set)
  const src = engine.source
  const canStart = sys === 'IDLE' || sys === 'PAUSED'
  const canPause = sys === 'RUNNING' || sys === 'COMPLETED'
  const canStop = sys === 'RUNNING' || sys === 'PAUSED' || sys === 'COMPLETED'
  const canReset = sys === 'ERROR' || sys === 'EMERGENCY' || sys === 'IDLE' || sys === 'PAUSED'
  return (
    <section className="panel">
      <h2>Comandos</h2>
      <div className="cmd-grid">
        <button className="cmd cmd-start" disabled={mode === 'SIM' && !canStart} onClick={() => src.start()}>
          {sys === 'PAUSED' ? 'Retomar' : 'Start'}
        </button>
        <button className="cmd cmd-pause" disabled={mode === 'SIM' && !canPause} onClick={() => src.pause()}>Pause</button>
        <button className="cmd cmd-stop" disabled={mode === 'SIM' && !canStop} onClick={() => src.stop()} title="Para a linha ao fim do ciclo atual">Stop</button>
        <button className="cmd cmd-reset" disabled={mode === 'SIM' && !canReset} onClick={() => src.reset()} title="Limpa falhas, retira peças fora de posição e leva os robôs para home">Reset</button>
      </div>
      <button className={`estop ${sys === 'EMERGENCY' ? 'is-on' : ''}`} onClick={() => src.emergency()} aria-pressed={sys === 'EMERGENCY'}>
        <span className="estop-cap" aria-hidden />
        <span>
          <b>Emergência</b>
          <small>{sys === 'EMERGENCY' ? 'Acionada. Faça Reset para rearmar.' : 'Bloqueia todos os movimentos'}</small>
        </span>
      </button>
      {mode === 'SIM' && (
        <div className="sim-opts">
          <label className="range">
            <span>Velocidade da simulação <output>{speed.toFixed(speed < 1 ? 2 : 1)}×</output></span>
            <input type="range" min={0.25} max={4} step={0.25} value={speed} onChange={(e) => set({ speed: Number(e.target.value) })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={continuous} onChange={(e) => set({ continuous: e.target.checked })} />
            <span>Ciclo contínuo</span>
          </label>
          <label className="check">
            <input type="checkbox" checked={autoRefill} onChange={(e) => set({ autoRefill: e.target.checked })} />
            <span>Operador coloca a próxima bateria sozinho</span>
          </label>
        </div>
      )}
    </section>
  )
}

const fmt = (v: number | null) => (v == null ? '—' : `${v.toFixed(1)} s`)

function Production() {
  const c = useTwin((s) => s.counters)
  const mode = useTwin((s) => s.mode)
  const tested = c.approved + c.rejected
  return (
    <section className="panel">
      <h2>Produção</h2>
      <div className="produced">
        <span className="produced-swatch" aria-hidden />
        <div>
          <b>{c.produced}</b>
          <span>ID. Buzz montados</span>
        </div>
      </div>
      <dl className="stats">
        <div><dt>Baterias aprovadas</dt><dd>{c.approved}</dd></div>
        <div><dt>Enviadas ao descarte</dt><dd className={c.rejected ? 'warn' : ''}>{c.rejected}</dd></div>
        <div><dt>Aprovação no teste</dt><dd>{tested ? `${Math.round((c.approved / tested) * 100)}%` : '—'}</dd></div>
        <div><dt>Último ciclo</dt><dd>{fmt(c.lastCycle)}</dd></div>
        <div><dt>Ciclo médio</dt><dd>{fmt(c.avgCycle)}</dd></div>
      </dl>
      {mode === 'SIM' && (
        <div className="magazine">
          <span className={`cradle-dot ${c.cradle ? 'full' : ''}`} aria-hidden />
          <span>{c.cradle ? 'Bateria no berço de teste' : 'Berço de teste vazio'}</span>
          <button className="btn-small" disabled={c.cradle > 0} onClick={() => engine.source.placeBattery()}>Colocar bateria</button>
        </div>
      )}
    </section>
  )
}

function Device() {
  const cells = useTwin((s) => s.cells)
  const test = useTwin((s) => s.testState)
  const lim = BANCADA.teste.limiteV
  const max = 1.7
  return (
    <section className="panel">
      <h2>
        Dispositivo de medição
        <span className={`badge badge-${test.toLowerCase()}`}>
          {test === 'IDLE' ? 'Aguardando pack' : test === 'TESTING' ? 'Medindo' : test === 'OK' ? 'Conforme' : 'Não conforme'}
        </span>
      </h2>
      <div className="cells" style={{ ['--lim' as string]: `${(lim / max) * 100}%` }}>
        {cells.map((v, i) => {
          const bad = test !== 'TESTING' && test !== 'IDLE' && v <= lim
          return (
            <div key={i} className={`cell ${bad ? 'is-bad' : ''}`}>
              <span className="cell-label">P{i + 1}</span>
              <div className="cell-track">
                <div className="cell-fill" style={{ width: `${Math.min(100, (Math.max(0, v) / max) * 100)}%` }} />
                <div className="cell-limit" />
              </div>
              <output>{v > 0.01 ? v.toFixed(2) : '—'}</output>
            </div>
          )
        })}
      </div>
      <p className="hint">Pilhas de 1,5 V. Reprova se qualquer pilha medir {lim.toFixed(2).replace('.', ',')} V ou menos (A0–A5).</p>
    </section>
  )
}

export function LeftPanel() {
  return (
    <aside className="side side-left">
      <Commands />
      <Device />
      <Production />
    </aside>
  )
}
