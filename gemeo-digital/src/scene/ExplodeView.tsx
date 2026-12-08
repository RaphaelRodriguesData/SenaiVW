/** Vista explodida: animação (dentro do Canvas) + etiquetas e cartão (camada HTML por cima). */
import { useEffect, useMemo } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { useTwin } from '../store/useTwin'
import { anchors, explode, EXPLODE_INFO } from './explode'

const tagEls = new Map<string, HTMLElement>()
const REDUCED = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
const p = new Vector3()

/** Dentro do Canvas: suaviza a abertura e posiciona as etiquetas a cada quadro. */
export function ExplodeDriver() {
  const { camera, size } = useThree()
  useFrame((_, dt) => {
    const t = useTwin.getState().ui.explode
    if (t) explode.target = t
    const goal = t ? 1 : 0
    explode.amt = REDUCED ? goal : explode.amt + (goal - explode.amt) * Math.min(1, dt * 5)
    if (!t && explode.amt < 0.002) { explode.amt = 0; explode.target = null }
    for (const [key, el] of tagEls) {
      const a = anchors.get(key)
      if (!a || explode.amt < 0.55 || (a.show && !a.show())) { el.style.opacity = '0'; continue }
      a.obj.getWorldPosition(p)
      p.y += a.dy ?? 0
      p.project(camera)
      el.style.opacity = p.z > 1 ? '0' : String(Math.min(1, (explode.amt - 0.55) * 4))
      el.style.transform = `translate(${((p.x + 1) / 2) * size.width}px, ${((1 - p.y) / 2) * size.height}px)`
    }
  })
  return null
}

/** Fora do Canvas: etiquetas presas às peças e o cartão com a lista de componentes. */
export function ExplodeLayer() {
  const target = useTwin((s) => s.ui.explode)
  const toggle = useTwin((s) => s.toggleExplode)
  const keys = useMemo(() => (target ? [...anchors.entries()].filter(([, a]) => a.target === target).map(([k]) => k) : []), [target])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') toggle(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [toggle])
  if (!target) return null
  const info = EXPLODE_INFO[target]
  return (
    <>
      <div className="explode-layer" aria-hidden>
        {keys.map((k) => {
          const a = anchors.get(k)!
          return (
            <div key={k} className="explode-tag" ref={(el) => { if (el) tagEls.set(k, el); else tagEls.delete(k) }}>
              <span className="explode-dot" />
              <span className="explode-text"><b>{a.title}</b>{a.sub && <em>{a.sub}</em>}</span>
            </div>
          )
        })}
      </div>
      <aside className="explode-card" aria-label={`Vista explodida: ${info.title}`}>
        <header>
          <div>
            <p className="explode-station">{info.station}</p>
            <h3>{info.title}</h3>
          </div>
          <button type="button" onClick={() => toggle(null)} aria-label="Fechar vista explodida">Fechar</button>
        </header>
        <dl>
          {info.items.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
        <p className="explode-hint">Clique de novo na peça, em um espaço vazio ou aperte Esc para montar.</p>
      </aside>
    </>
  )
}
