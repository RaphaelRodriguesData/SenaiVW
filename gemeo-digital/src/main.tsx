import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource/barlow/400.css'
import '@fontsource/barlow/500.css'
import '@fontsource/barlow/600.css'
import '@fontsource/barlow-semi-condensed/500.css'
import '@fontsource/barlow-semi-condensed/600.css'
import './index.css'
import App from './App'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)

// acesso pelo console do navegador: twin.useTwin.getState(), twin.engine.source.start() …
import { useTwin } from './store/useTwin'
import { engine } from './data/engine'
import { world } from './sim/world'
;(window as unknown as { twin: unknown }).twin = { useTwin, engine, world }
