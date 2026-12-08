import { useState } from 'react'
import { BANCADA, JOINT_NAMES, ROBOT_IDS, robotConfig, type RobotId } from '../config/bancada.config'
import { engine } from '../data/engine'
import { world } from '../sim/world'
import { forward } from '../sim/kinematics'
import { copyText } from './csv'
import { useTwin } from '../store/useTwin'
import { ROBOT_STATE_LABEL, STATE_COLORS } from './labels'
import { LinkChain } from './LinkChain'
import { LINK_INFO, effective, type LinkId } from '../data/links'

function RobotCard({ id }: { id: RobotId }) {
  const r = useTwin((s) => s.robots[id])
  const selected = useTwin((s) => s.ui.selected === id)
  const link = useTwin((s) => effective(s.links, id))
  const cfg = robotConfig(id)
  const select = () => {
    const s = useTwin.getState()
    s.set({ ui: { ...s.ui, selected: id } })
  }
  const nJ = cfg.ferramenta === 'garra' ? 6 : 5
  return (
    <article className={`robot-card ${selected ? 'is-selected' : ''}`} onClick={select}>
      <header>
        <b>{id}</b>
        <span className="robot-fn">{cfg.funcao}</span>
        <span className="robot-state" style={{ ['--c' as string]: STATE_COLORS[r.state] }}>
          <i />
          {ROBOT_STATE_LABEL[r.state]}
        </span>
      </header>
      <p className="robot-task">{r.task}</p>
      <ul className="joints">
        {r.servos.slice(0, nJ).map((v, i) => (
          <li key={i}>
            <span>{JOINT_NAMES[i]}</span>
            <div className="joint-track"><div style={{ left: `${(v / 180) * 100}%` }} /></div>
            <output>{v}°</output>
          </li>
        ))}
      </ul>
      <footer>
        <span className={link === 'down' ? 'bad' : ''}>{link === 'ok' ? 'Comunicação ok' : link === 'down' ? 'Não respondeu' : link === 'blocked' ? 'Sem dados (falha antes)' : 'Aguardando sinal'}</span>
        <span>
          {cfg.ferramenta === 'garra' ? (r.servos[5] > 82 ? 'Garra fechada' : 'Garra aberta') : cfg.ferramenta === 'sensores' ? (r.magnet ? 'Sensores na bateria' : 'Sensores recolhidos') : r.magnet ? 'Eletroímã ligado' : 'Eletroímã desligado'}
        </span>
        {cfg.ferramenta !== 'sensores' && <span>{r.holding ? 'Com peça' : 'Sem peça'}</span>}
        <button className="btn-link" onClick={(e) => { e.stopPropagation(); useTwin.getState().setCamera(id) }}>Ver</button>
      </footer>
    </article>
  )
}

/** Posição da ponta (cinemática direta) e cópia da pose para comparar com a bancada. */
function TipReadout({ id, servos }: { id: RobotId; servos: number[] }) {
  const [copied, setCopied] = useState(false)
  const tip = forward(id, servos).tip
  const pose = `${id}: [${servos.map((v) => Math.round(v)).join(', ')}]`
  return (
    <div className="tip-readout">
      <div>
        <span>Ponta da ferramenta</span>
        <b>X {Math.round(tip.x * 1000)} · Y {Math.round(tip.y * 1000)} · Z {Math.round(tip.z * 1000)} mm</b>
      </div>
      <div>
        <span>Pose</span>
        <code>{pose}</code>
        <button
          className="btn-small"
          onClick={async () => {
            try { await navigator.clipboard.writeText(pose); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { setCopied(false) }
          }}
        >
          {copied ? 'Copiada' : 'Copiar pose'}
        </button>
      </div>
    </div>
  )
}

/** Pontos gravados: o mesmo fluxo dos robôs (potenciômetros + botão de gravar). */
function TeachPoints({ id }: { id: RobotId }) {
  const points = useTwin((s) => s.taught[id])
  const sys = useTwin((s) => s.sys)
  const mode = useTwin((s) => s.mode)
  const [msg, setMsg] = useState('')
  const n = robotConfig(id).ferramenta === 'garra' ? 6 : 5
  const save = (list: number[][]) => {
    const s = useTwin.getState()
    s.set({ taught: { ...s.taught, [id]: list } })
  }
  const record = () => {
    const pose = world.robots[id].servos.slice(0, n).map((v) => Math.round(v))
    save([...points, pose])
    useTwin.getState().log(id, `Ponto ${points.length + 1} gravado: [${pose.join(', ')}]`)
  }
  const go = (list: number[][]) => {
    if (mode === 'SIM') {
      if (!engine.sim?.playPoints(id, list)) setMsg('Disponível com a linha pronta (estado "Pronta").')
      else setMsg('')
    } else {
      const last = list[list.length - 1]
      last.forEach((v, j) => engine.source.jog(id, j, v))
    }
  }
  const code = `// ${id}: ${points.length} pontos gravados no gêmeo digital (${JOINT_NAMES.slice(0, n).join(', ')})\nconst int PONTOS_${id}[${points.length}][${n}] = {\n${points.map((p) => `  {${p.join(', ')}}`).join(',\n')}\n};`
  return (
    <div className="teach">
      <div className="teach-head">
        <b>Pontos gravados</b>
        <button className="btn btn-primary" onClick={record}>Gravar ponto</button>
      </div>
      {points.length === 0 ? (
        <p className="hint">Ajuste as juntas e grave cada posição, como no botão do robô. Depois dá para reproduzir a sequência ou copiar para o Arduino.</p>
      ) : (
        <ol className="teach-list">
          {points.map((p, i) => (
            <li key={i}>
              <span className="teach-n">P{i + 1}</span>
              <code>{p.join(', ')}</code>
              <button className="btn-small" onClick={() => go([p])} title="Mover o robô até este ponto">Ir</button>
              <button className="btn-small" aria-label={`Apagar ponto ${i + 1}`} onClick={() => save(points.filter((_, k) => k !== i))}>×</button>
            </li>
          ))}
        </ol>
      )}
      {points.length > 0 && (
        <div className="jog-actions">
          {mode === 'SIM' && <button className="btn" disabled={sys !== 'IDLE'} onClick={() => go(points)}>Reproduzir sequência</button>}
          <button className="btn" onClick={async () => setMsg((await copyText(code)) ? 'Código copiado' : 'Não foi possível copiar')}>Copiar para o Arduino</button>
          <button className="btn" onClick={() => save([])}>Limpar</button>
        </div>
      )}
      {msg && <p className="hint">{msg}</p>}
    </div>
  )
}

function Jog() {
  const sel = useTwin((s) => s.ui.selected) ?? 'R1'
  const sys = useTwin((s) => s.sys)
  const mode = useTwin((s) => s.mode)
  const r = useTwin((s) => s.robots[sel])
  const cfg = robotConfig(sel)
  const allowed = mode === 'REAL' || sys === 'IDLE' || sys === 'PAUSED' || sys === 'ERROR'
  const pick = (id: RobotId) => {
    const s = useTwin.getState()
    s.set({ ui: { ...s.ui, selected: id } })
  }
  const setJoint = (j: number, v: number) => {
    engine.source.jog(sel, j, v)
    // reflete na hora no painel, sem esperar o próximo sincronismo
    const s = useTwin.getState()
    const servos = [...s.robots[sel].servos]
    servos[j] = mode === 'SIM' ? Math.round(world.robots[sel].servos[j]) : v
    s.setRobot(sel, { servos })
  }
  return (
    <div className="tab-body">
      <div className="segmented full">
        {ROBOT_IDS.map((id) => (
          <button key={id} className={sel === id ? 'on' : ''} onClick={() => pick(id)}>{id}</button>
        ))}
      </div>
      {!allowed && <p className="notice">O jog manual funciona com a linha pronta, pausada ou em falha. Pause a produção para mover os eixos.</p>}
      <fieldset className="jog" disabled={!allowed}>
        <legend>{cfg.nome} · {cfg.funcao}</legend>
        {JOINT_NAMES.slice(0, cfg.ferramenta === 'garra' ? 6 : 5).map((name, j) => (
          <label key={name} className="jog-row">
            <span>{name}</span>
            <button type="button" aria-label={`${name} -5°`} onClick={() => setJoint(j, Math.max(0, r.servos[j] - 5))}>−</button>
            <input type="range" min={cfg.limites[j][0]} max={cfg.limites[j][1]} step={1} value={r.servos[j]} onChange={(e) => setJoint(j, Number(e.target.value))} />
            <button type="button" aria-label={`${name} +5°`} onClick={() => setJoint(j, Math.min(180, r.servos[j] + 5))}>+</button>
            <output>{r.servos[j]}°</output>
          </label>
        ))}
        <div className="jog-actions">
          {cfg.ferramenta === 'eletroima' && (
            <button type="button" className={`btn ${r.magnet ? 'btn-on' : ''}`} onClick={() => engine.source.setMagnet(sel, !r.magnet)}>
              {r.magnet ? 'Desligar eletroímã' : 'Ligar eletroímã'}
            </button>
          )}
          <button type="button" className="btn" disabled={sys !== 'IDLE' && mode === 'SIM'} onClick={() => engine.source.home(sel)}>Home {sel}</button>
          <button type="button" className="btn" disabled={sys !== 'IDLE' && mode === 'SIM'} onClick={() => engine.source.home('ALL')}>Home todos</button>
        </div>
      </fieldset>
      <TeachPoints id={sel} />
      <TipReadout id={sel} servos={r.servos} />
      <p className="hint">A peça é pega quando a ferramenta liga a menos de 3 cm do ponto de pega e encaixa no posto mais próximo ao soltar.</p>
    </div>
  )
}

function Faults() {
  const f = useTwin((s) => s.faults)
  const mode = useTwin((s) => s.mode)
  const set = useTwin((s) => s.set)
  const [robot, setRobot] = useState<RobotId>('R2')
  const [linkTarget, setLinkTarget] = useState<LinkId>('USB')
  if (mode !== 'SIM') return <div className="tab-body"><p className="notice">A injeção de falhas existe só no modo Simulação.</p></div>
  return (
    <div className="tab-body faults">
      <div className="fault">
        <div>
          <b>Pilha descarregada</b>
          <p>O próximo pack testado terá uma pilha abaixo do limite e vai para o descarte.</p>
        </div>
        <button className={`btn ${f.nextReject ? 'btn-on' : ''}`} onClick={() => set({ faults: { ...f, nextReject: !f.nextReject } })}>
          {f.nextReject ? 'Armada' : 'Armar'}
        </button>
      </div>
      <div className="fault">
        <div>
          <b>Taxa de packs com defeito</b>
          <p>Probabilidade de um pack novo vir com pilha fraca.</p>
        </div>
        <label className="range compact">
          <output>{Math.round(f.rejectRate * 100)}%</output>
          <input type="range" min={0} max={1} step={0.05} value={f.rejectRate} onChange={(e) => set({ faults: { ...f, rejectRate: Number(e.target.value) } })} />
        </label>
      </div>
      <div className="fault-target">
        <span>Robô para servo travado</span>
        <div className="segmented">
          {ROBOT_IDS.map((id) => (
            <button key={id} className={robot === id ? 'on' : ''} onClick={() => setRobot(id)}>{id}</button>
          ))}
        </div>
      </div>
      <div className="fault">
        <div>
          <b>Servo travado</b>
          <p>O próximo movimento do {robot} para no meio e estoura o tempo limite.</p>
        </div>
        <button className={`btn ${f.stall ? 'btn-on' : ''}`} onClick={() => { set({ faults: { ...f, stall: f.stall ? null : robot } }); useTwin.getState().log('FALHA', f.stall ? 'Falha de servo removida' : `Falha injetada: servo travado no ${robot}`) }}>
          {f.stall ? `Travado (${f.stall})` : 'Travar'}
        </button>
      </div>
      <div className="fault fault-col">
        <div>
          <b>Perda de comunicação</b>
          <p>Escolha onde a comunicação cai. O gêmeo aponta o elo com falha na aba Conexão e no topo.</p>
        </div>
        <div className="fault-row">
          <select className="select-input" value={linkTarget} onChange={(e) => setLinkTarget(e.target.value as LinkId)} disabled={!!f.comms}>
            {(['USB', 'MASTER', 'R1', 'R2', 'R3', 'DISP'] as LinkId[]).map((l) => (
              <option key={l} value={l}>{LINK_INFO[l].down}</option>
            ))}
          </select>
          <button className={`btn ${f.comms ? 'btn-on' : ''}`} disabled={!!f.comms} onClick={() => { set({ faults: { ...f, comms: linkTarget } }); useTwin.getState().log('FALHA', `Falha injetada: ${LINK_INFO[linkTarget].down}`) }}>
            {f.comms ? 'Cortada' : 'Cortar'}
          </button>
        </div>
        {f.comms && <p className="hint">Use Reset para restabelecer.</p>}
      </div>
      <p className="hint">Depois de uma falha, use Reset para limpar e reinicializar a bancada.</p>
    </div>
  )
}

function Connection() {
  const ws = useTwin((s) => s.ws)
  const mode = useTwin((s) => s.mode)
  const set = useTwin((s) => s.set)
  return (
    <div className="tab-body">
      <h3 className="first">Diagnóstico da comunicação</h3>
      <LinkChain />
      <h3>Backend</h3>
      <label className="field">
        <span>Endereço do backend (WebSocket)</span>
        <input value={ws.url} spellCheck={false} onChange={(e) => set({ ws: { ...ws, url: e.target.value } })} />
      </label>
      <div className="jog-actions">
        {mode === 'SIM' ? (
          <button className="btn" onClick={() => engine.setMode('REAL')}>Conectar à bancada real</button>
        ) : (
          <button className="btn" onClick={() => engine.setMode('SIM')}>Voltar para simulação</button>
        )}
      </div>
      <p className="hint">
        Estado: <b>{mode === 'SIM' ? 'simulação local' : ws.status}</b>
        {ws.lastMsg && mode === 'REAL' ? ` · última mensagem às ${new Date(ws.lastMsg).toLocaleTimeString('pt-BR')}` : ''}
      </p>
      <h3>O que o Uno central manda pelo USB</h3>
      <pre className="proto">{`R1;START        R1 começou (sinal do central)
DISP;CELLS;1.45,1.47,1.44,1.46,0.80,1.45
DISP;RESULT;OK  (ou NOK)
R1;DONE         R1 terminou
R2;START / R2;DONE
R3;START / R3;DONE

opcional:
R2;STATUS;OFFLINE   robô não respondeu
R1;JOINTS;90,45,120,30,90   ângulos reais
SYS;STATE;RUNNING   SYS;COUNT;12,14,2`}</pre>
      <h3>Comandos enviados</h3>
      <pre className="proto">{`CMD;START  CMD;PAUSE  CMD;STOP
CMD;RESET  CMD;EMERGENCY
CMD;JOG;R1;2;120   CMD;MAGNET;R3;1
CMD;HOME;ALL`}</pre>
    </div>
  )
}

const TABS = [
  ['robos', 'Robôs'],
  ['jog', 'Jog manual'],
  ['falhas', 'Falhas'],
  ['conexao', 'Conexão'],
] as const

export function RightPanel() {
  const tab = useTwin((s) => s.ui.tab)
  const setTab = (t: (typeof TABS)[number][0]) => {
    const s = useTwin.getState()
    s.set({ ui: { ...s.ui, tab: t } })
  }
  void BANCADA
  return (
    <aside className="side side-right">
      <div className="tabs" role="tablist">
        {TABS.map(([k, label]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {tab === 'robos' && (
        <div className="tab-body">
          {ROBOT_IDS.map((id) => <RobotCard key={id} id={id} />)}
        </div>
      )}
      {tab === 'jog' && <Jog />}
      {tab === 'falhas' && <Faults />}
      {tab === 'conexao' && <Connection />}
    </aside>
  )
}
