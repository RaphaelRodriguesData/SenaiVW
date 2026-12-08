import { useEffect } from 'react'
import { ExplodeLayer } from './scene/ExplodeView'
import { Scene } from './scene/Scene'
import { TopBar } from './hmi/TopBar'
import { CycleRail } from './hmi/CycleRail'
import { LeftPanel } from './hmi/LeftPanel'
import { RightPanel } from './hmi/RightPanel'
import { CameraBar } from './hmi/CameraBar'
import { StatusStrip } from './hmi/StatusStrip'
import { DataPage } from './hmi/DataPage'
import { pageFromHash, useTwin } from './store/useTwin'
import { LabelLayer } from './scene/Labels'

export default function App() {
  const sys = useTwin((s) => s.sys)
  const page = useTwin((s) => s.ui.page)
  // voltar/avançar do navegador troca de página (#dados)
  useEffect(() => {
    const on = () => {
      const s = useTwin.getState()
      s.set({ ui: { ...s.ui, page: pageFromHash() } })
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const ops = page === 'operacao'
  return (
    <div className={`app sys-${sys.toLowerCase()} page-${page}`}>
      <TopBar />
      {ops && <CycleRail />}
      {ops && <LeftPanel />}
      {/* a cena fica montada (só pausa o desenho) para não perder câmera e estado ao trocar de página */}
      <main className="viewport" hidden={!ops}>
        <Scene active={ops} />
        <LabelLayer />
        <ExplodeLayer />
        <CameraBar />
        {sys === 'EMERGENCY' && <div className="estop-banner" role="alert">Emergência acionada · movimentos bloqueados</div>}
      </main>
      {ops && <RightPanel />}
      {ops && <StatusStrip />}
      {!ops && <DataPage />}
    </div>
  )
}
