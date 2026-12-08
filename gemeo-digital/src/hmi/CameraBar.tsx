import { useTwin, type CameraPreset } from '../store/useTwin'

const VIEWS: [CameraPreset, string][] = [
  ['geral', 'Geral'],
  ['topo', 'Topo'],
  ['R1', 'R1'],
  ['R2', 'R2'],
  ['R3', 'R3'],
  ['dispositivo', 'Dispositivo'],
  ['casamento', 'Casamento'],
]

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function CameraBar() {
  const cam = useTwin((s) => s.ui.camera)
  const follow = useTwin((s) => s.ui.follow)
  const measure = useTwin((s) => s.ui.measure)
  const probe = useTwin((s) => s.ui.probe)
  const setCamera = useTwin((s) => s.setCamera)
  const setUi = (p: Partial<ReturnType<typeof useTwin.getState>['ui']>) => {
    const s = useTwin.getState()
    s.set({ ui: { ...s.ui, ...p } })
  }
  return (
    <>
      {measure && (
        <div className="probe" role="status">
          {probe ? (
            <>
              <span>Ponto clicado</span>
              <b>X {probe[0]} mm</b>
              <b>Z {probe[1]} mm</b>
              <button className="btn-small" onClick={() => copy(`[${probe[0]}, ${probe[1]}]`)}>Copiar</button>
            </>
          ) : (
            <span>Clique na placa para ler a posição. Origem no centro, X para a direita, Z para a frente, grade de 50 mm.</span>
          )}
        </div>
      )}
      <div className="camera-bar" role="group" aria-label="Câmera">
        {VIEWS.map(([k, label]) => (
          <button key={k} className={cam === k && !follow ? 'on' : ''} onClick={() => { setUi({ follow: false }); setCamera(k) }}>{label}</button>
        ))}
        <span className="sep" aria-hidden />
        <button className={follow ? 'on' : ''} aria-pressed={follow} onClick={() => setUi({ follow: !follow })} title="A câmera acompanha a etapa atual do ciclo">Seguir etapa</button>
        <button className={measure ? 'on' : ''} aria-pressed={measure} onClick={() => setUi({ measure: !measure, probe: null })} title="Grade e leitura de coordenadas para calibrar com a bancada">Medir</button>
      </div>
    </>
  )
}
