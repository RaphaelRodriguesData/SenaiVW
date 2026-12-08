import { STEPS, useTwin } from '../store/useTwin'

/** Régua do ciclo: as 8 etapas da linha, na ordem em que acontecem na bancada. */
export function CycleRail() {
  const step = useTwin((s) => s.step)
  const variant = useTwin((s) => s.stepVariant)
  const sys = useTwin((s) => s.sys)
  const testState = useTwin((s) => s.testState)
  const halted = sys === 'ERROR' || sys === 'EMERGENCY'
  return (
    <nav className="rail" aria-label="Etapas do ciclo">
      <ol>
        {STEPS.map((s, i) => {
          const state = step < 0 ? 'idle' : i < step ? 'done' : i === step ? (halted ? 'halt' : 'now') : 'next'
          let title: string = s.title
          if (i === 4 && variant === 'nok') title = 'Leva ao descarte'
          if (i === 4 && variant === 'ok') title = 'Instala no chassi'
          if (i === 2 && step >= 2 && (testState === 'OK' || testState === 'NOK')) title = testState === 'OK' ? 'Pack conforme' : 'Pack não conforme'
          const skipped = variant === 'nok' && i > 4
          return (
            <li key={i} className={`rail-step is-${state} ${skipped ? 'is-skipped' : ''} ${i === 2 && testState === 'NOK' && step >= 2 ? 'is-nok' : ''}`}>
              <span className="rail-num">{i + 1}</span>
              <span className="rail-text">
                <small>{s.robot}</small>
                <b>{title}</b>
              </span>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
