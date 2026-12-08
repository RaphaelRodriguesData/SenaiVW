/**
 * Gráficos da página Dados, desenhados no tamanho real em pixels (sem distorcer o texto).
 * Uma série por gráfico: a cor neutra-azulada é a marca; vermelho só para "não conforme" (estado).
 */
import { useLayoutEffect, useRef, useState } from 'react'
import type { CycleRecord, TestRecord } from '../store/useTwin'
import { hhmmss } from './csv'

const MARK = '#6f93b8'
const MARK_HOVER = '#a9cbeb'
const BAD = '#e5484d'

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

const niceMax = (v: number) => {
  const step = v > 40 ? 10 : 5
  return Math.ceil(v / step) * step
}

interface TipState { x: number; y: number; lines: string[]; title: string }

function Tip({ tip }: { tip: TipState | null }) {
  if (!tip) return null
  return (
    <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
      <b>{tip.title}</b>
      {tip.lines.map((l) => <span key={l}>{l}</span>)}
    </div>
  )
}

export function CycleChart({ data }: { data: CycleRecord[] }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 40, r: 12, t: 14, b: 24 }
  const iw = Math.max(0, w - pad.l - pad.r)
  const ih = Math.max(0, h - pad.t - pad.b)
  const max = niceMax(Math.max(20, ...data.map((d) => d.cycle)) * 1.08)
  const avg = data.length ? data.reduce((a, b) => a + b.cycle, 0) / data.length : 0
  const slots = Math.max(data.length, 10)
  const bw = iw / slots
  const y = (v: number) => pad.t + ih * (1 - v / max)
  const ticks = [0, max / 2, max]
  const every = Math.ceil(data.length / Math.max(1, Math.floor(iw / 34)))
  const tip: TipState | null =
    hover != null && data[hover]
      ? {
          x: pad.l + (hover + 0.5) * bw,
          y: y(data[hover].cycle) - 8,
          title: `ID. Buzz nº ${data[hover].n}`,
          lines: [
            `${data[hover].cycle.toFixed(1).replace('.', ',')} s · ${hhmmss(data[hover].ts)}`,
            ...(data[hover].rejectedBefore ? [`${data[hover].rejectedBefore} pack(s) descartado(s) antes`] : []),
          ],
        }
      : null
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="Tempo de ciclo por veículo, em segundos">
          {ticks.map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="tick">{t} s</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = pad.l + i * bw
            const top = y(d.cycle)
            const gap = Math.min(4, bw * 0.2)
            const bwi = Math.max(2, bw - gap)
            const r = Math.min(4, bwi / 2)
            return (
              <g key={d.n} onMouseEnter={() => setHover(i)}>
                <rect x={x} y={pad.t} width={bw} height={ih} fill="transparent" />
                <path
                  d={`M${x + gap / 2},${y(0)} V${top + r} q0,${-r} ${r},${-r} H${x + gap / 2 + bwi - r} q${r},0 ${r},${r} V${y(0)} Z`}
                  fill={hover === i ? MARK_HOVER : MARK}
                />
                {d.rejectedBefore > 0 && <circle cx={x + bw / 2} cy={top - 7} r={3.5} fill="var(--warn)" />}
                {i % every === 0 && (
                  <text x={x + bw / 2} y={h - 6} textAnchor="middle" className="tick">{d.n}</text>
                )}
              </g>
            )
          })}
          {data.length > 1 && (
            <g>
              <line x1={pad.l} x2={w - pad.r} y1={y(avg)} y2={y(avg)} className="avg" />
              <text x={w - pad.r} y={y(avg) - 6} textAnchor="end" className="tick strong">média {avg.toFixed(1).replace('.', ',')} s</text>
            </g>
          )}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  )
}

export function PackChart({ data, limit }: { data: TestRecord[]; limit: number }) {
  const [ref, { w, h }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const pad = { l: 46, r: 12, t: 14, b: 24 }
  const iw = Math.max(0, w - pad.l - pad.r)
  const ih = Math.max(0, h - pad.t - pad.b)
  const max = 1.7
  const slots = Math.max(data.length, 10)
  const step = iw / slots
  const x = (i: number) => pad.l + (i + 0.5) * step
  const y = (v: number) => pad.t + ih * (1 - Math.max(0, Math.min(max, v)) / max)
  const every = Math.ceil(data.length / Math.max(1, Math.floor(iw / 34)))
  const tip: TipState | null =
    hover != null && data[hover]
      ? {
          x: x(hover),
          y: y(data[hover].min) - 10,
          title: `Pack ${data[hover].n} · ${data[hover].ok ? 'conforme' : 'não conforme'}`,
          lines: [data[hover].cells.map((v, k) => `P${k + 1} ${v.toFixed(2).replace('.', ',')}`).join('  '), hhmmss(data[hover].ts)],
        }
      : null
  return (
    <div className="chart" ref={ref} onMouseLeave={() => setHover(null)}>
      {w > 0 && (
        <svg width={w} height={h} role="img" aria-label="Menor tensão de cada pack testado, em volts">
          {[0, 0.5, 1, 1.5].map((t) => (
            <g key={t}>
              <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} className="grid" />
              <text x={pad.l - 8} y={y(t) + 4} textAnchor="end" className="tick">{t.toFixed(1).replace('.', ',')} V</text>
            </g>
          ))}
          <line x1={pad.l} x2={w - pad.r} y1={y(limit)} y2={y(limit)} className="limit" />
          <text x={w - pad.r} y={y(limit) - 6} textAnchor="end" className="tick warn">limite {limit.toFixed(2).replace('.', ',')} V</text>
          {data.length > 1 && (
            <polyline points={data.map((d, i) => `${x(i)},${y(d.min)}`).join(' ')} fill="none" stroke={MARK} strokeOpacity={0.35} strokeWidth={1.5} />
          )}
          {data.map((d, i) => (
            <g key={d.n} onMouseEnter={() => setHover(i)}>
              <rect x={x(i) - step / 2} y={pad.t} width={step} height={ih} fill="transparent" />
              <circle cx={x(i)} cy={y(d.min)} r={hover === i ? 6 : 4.5} fill={d.ok ? (hover === i ? MARK_HOVER : MARK) : BAD} stroke="var(--panel)" strokeWidth={2} />
              {i % every === 0 && <text x={x(i)} y={h - 6} textAnchor="middle" className="tick">{d.n}</text>}
            </g>
          ))}
        </svg>
      )}
      <Tip tip={tip} />
    </div>
  )
}
