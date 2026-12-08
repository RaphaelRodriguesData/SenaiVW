import { useLayoutEffect, useMemo, useRef } from 'react'
import { anchor } from './explode'
import { useFrame } from '@react-three/fiber'
import { Line } from '@react-three/drei'
import { Color, InstancedMesh, Matrix4, MeshStandardMaterial } from 'three'
import { BANCADA } from '../config/bancada.config'
import { useTwin } from '../store/useTwin'
import { engine } from '../data/engine'
import { effective, type LinkId } from '../data/links'

const mm = (v: number) => v / 1000
const W = mm(BANCADA.mesa.largura)
const D = mm(BANCADA.mesa.profundidade)

/** Mesa azul do laboratório + placa branca da bancada + marcações a lápis. */
function Table() {
  const marks = useMemo(() => {
    const circle = (cx: number, cz: number, r: number) =>
      Array.from({ length: 65 }, (_, i) => {
        const a = (i / 64) * Math.PI * 2
        return [mm(cx) + Math.cos(a) * r, 0.0008, mm(cz) + Math.sin(a) * r] as [number, number, number]
      })
    const rect = (cx: number, cz: number, w: number, d: number, yawDeg = 0) => {
      const x = mm(cx), z = mm(cz), hw = mm(w) / 2, hd = mm(d) / 2
      const a = (yawDeg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a)
      return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd], [-hw, -hd]] as const).map(
        ([lx, lz]) => [x + lx * c + lz * s, 0.0008, z - lx * s + lz * c] as [number, number, number],
      )
    }
    const P = BANCADA.postos
    return [
      ...BANCADA.robos.map((r) => circle(r.pos[0], r.pos[1], 0.112)),
      rect(P.dispositivo.pos[0], P.dispositivo.pos[1], 135, 190, P.dispositivo.yaw),
      rect(P.chassi.pos[0], P.chassi.pos[1], 130, 305),
      rect(P.berçoCarroceria.pos[0], P.berçoCarroceria.pos[1], 330, 150),
    ]
  }, [])
  return (
    <group>
      {/* mesa do laboratório */}
      <mesh position={[0, -0.006 - 0.02, -0.02]} receiveShadow>
        <boxGeometry args={[W + 0.34, 0.04, D + 0.36]} />
        <meshStandardMaterial color="#2a4d8f" roughness={0.85} />
      </mesh>
      {/* placa branca — no modo Medir, o clique mostra a coordenada em mm */}
      <mesh
        position={[0, -0.003, 0]}
        receiveShadow
        onClick={(e) => {
          const s = useTwin.getState()
          if (!s.ui.measure) return
          e.stopPropagation()
          s.set({ ui: { ...s.ui, probe: [Math.round(e.point.x * 1000), Math.round(e.point.z * 1000)] } })
        }}
      >
        <boxGeometry args={[W, 0.006, D]} />
        <meshStandardMaterial color="#e6e5df" roughness={0.9} />
      </mesh>
      {marks.map((pts, i) => (
        <Line key={i} points={pts} color="#55595e" lineWidth={1} transparent opacity={0.45} />
      ))}
      {/* mureta / parede do fundo com fita de LED */}
      <mesh position={[0, 0.06, -D / 2 - 0.2]} receiveShadow>
        <boxGeometry args={[W + 0.34, 0.16, 0.06]} />
        <meshStandardMaterial color="#c9cdd1" roughness={0.8} />
      </mesh>
      <mesh position={[0, 0.142, -D / 2 - 0.17]}>
        <boxGeometry args={[W + 0.3, 0.004, 0.004]} />
        <meshStandardMaterial color="#ffffff" emissive="#ffffff" emissiveIntensity={1.4} />
      </mesh>
    </group>
  )
}

/** Canaleta cinza ao longo do fundo da bancada. */
function Duct() {
  const ref = useRef<InstancedMesh>(null)
  const n = 70
  const len = W - 0.06
  useLayoutEffect(() => {
    const m = new Matrix4()
    for (let i = 0; i < n; i++) {
      m.makeTranslation(-len / 2 + (i + 0.5) * (len / n), 0.03, 0.0236)
      ref.current!.setMatrixAt(i, m)
    }
    ref.current!.instanceMatrix.needsUpdate = true
  }, [len])
  return (
    <group position={[0, 0, mm(BANCADA.cenario.canaletaZ)]}>
      <mesh position={[0, 0.025, 0]} castShadow receiveShadow>
        <boxGeometry args={[len, 0.05, 0.045]} />
        <meshStandardMaterial color="#9ea3a8" roughness={0.7} />
      </mesh>
      <instancedMesh ref={ref} args={[undefined, undefined, n]}>
        <boxGeometry args={[0.005, 0.034, 0.002]} />
        <meshStandardMaterial color="#3d4146" />
      </instancedMesh>
      <mesh position={[0, 0.0505, 0]}>
        <boxGeometry args={[len, 0.002, 0.047]} />
        <meshStandardMaterial color="#b4b9be" roughness={0.6} />
      </mesh>
    </group>
  )
}

function PowerSupply() {
  const [x, z] = BANCADA.cenario.fonte
  return (
    <group position={[mm(x), 0, mm(z)]}>
      <mesh position={[0, 0.043, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.15, 0.086, 0.14]} />
        <meshStandardMaterial color="#b9bdc2" metalness={0.6} roughness={0.35} />
      </mesh>
      <mesh position={[-0.03, 0.0865, 0.01]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.042, 40]} />
        <meshStandardMaterial color="#2b2e33" />
      </mesh>
      {[0.016, 0.028, 0.038].map((r) => (
        <mesh key={r} position={[-0.03, 0.0868, 0.01]} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[r, r + 0.0015, 40]} />
          <meshStandardMaterial color="#9aa0a6" metalness={0.6} />
        </mesh>
      ))}
      <mesh position={[0.045, 0.0866, 0.02]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[0.05, 0.06]} />
        <meshStandardMaterial color="#e9ecef" />
      </mesh>
    </group>
  )
}

function Arduino({ x, z, rot = 0, link, mega = false }: { x: number; z: number; rot?: number; link: LinkId; mega?: boolean }) {
  const L = mega ? 0.1016 : 0.0686 // Mega 2560 é bem mais comprido que o Uno
  // LED de comunicação: verde = ok, vermelho = este elo falhou, apagado = sem dados
  const st = useTwin((s) => effective(s.links, link))
  const led = st === 'ok' ? '#22d36b' : st === 'down' ? '#ff2a1f' : '#3a3f45'
  const central = link === 'MASTER'
  return (
    <group
      position={[mm(x), 0.006, mm(z)]}
      rotation={[0, rot, 0]}
      onClick={central ? (e) => { e.stopPropagation(); useTwin.getState().toggleExplode('central') } : undefined}
    >
      {central && <group ref={anchor('central:uno', { target: 'central', title: 'Arduino Uno Central (AC)', sub: 'supervisório · USB para o PC' })} position={[0, 0.01, 0]} />}
      <mesh position={[0.026 + (L - 0.0686) / 2, 0.004, 0.012]}>
        <sphereGeometry args={[0.0035, 12, 8]} />
        <meshStandardMaterial color={led} emissive={led} emissiveIntensity={st === 'blocked' || st === 'unknown' ? 0 : 2.6} />
      </mesh>
      <mesh castShadow receiveShadow>
        <boxGeometry args={[L, 0.0016, 0.0534]} />
        <meshStandardMaterial color="#1e5fa6" roughness={0.6} />
      </mesh>
      <mesh position={[0.002 + (L - 0.0686) / 2, 0.005, -0.024]}>
        <boxGeometry args={[L - 0.019, 0.008, 0.0025]} />
        <meshStandardMaterial color="#141517" />
      </mesh>
      <mesh position={[0.008 + (L - 0.0686) / 2, 0.005, 0.024]}>
        <boxGeometry args={[L - 0.027, 0.008, 0.0025]} />
        <meshStandardMaterial color="#141517" />
      </mesh>
      <mesh position={[0.012, 0.003, 0.006]}>
        <boxGeometry args={[0.035, 0.004, 0.009]} />
        <meshStandardMaterial color="#1b1c1f" />
      </mesh>
      <mesh position={[-L / 2 + 0.002, 0.0055, -0.012]}>
        <boxGeometry args={[0.016, 0.011, 0.012]} />
        <meshStandardMaterial color="#c8ccd0" metalness={0.8} roughness={0.3} />
      </mesh>
      {/* espaçadores */}
      <mesh position={[0, -0.0035, 0]}>
        <boxGeometry args={[L - 0.008, 0.005, 0.045]} />
        <meshStandardMaterial color="#d9d9d6" />
      </mesh>
    </group>
  )
}

/** Botoeira: START (verde), emergência (cogumelo vermelho) e seletora. Clicáveis. */
function Panel() {
  const [x, z] = BANCADA.cenario.botoeira
  const sys = useTwin((s) => s.sys)
  const pressed = sys === 'EMERGENCY'
  return (
    <group position={[mm(x), 0, mm(z)]}>
      <mesh position={[0, 0.03, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.21, 0.06, 0.085]} />
        <meshStandardMaterial color="#45484d" roughness={0.6} />
      </mesh>
      <group position={[-0.065, 0.06, 0]}>
        <mesh position={[0, 0.004, 0]} rotation={[0, Math.PI / 2, 0]}>
          <cylinderGeometry args={[0.017, 0.017, 0.008, 32]} />
          <meshStandardMaterial color="#111" />
        </mesh>
        <mesh position={[0, 0.012, 0]} rotation={[0, 0, 0]}>
          <boxGeometry args={[0.022, 0.008, 0.005]} />
          <meshStandardMaterial color="#1a1a1a" />
        </mesh>
        <mesh position={[0, 0.0165, 0]}>
          <boxGeometry args={[0.016, 0.001, 0.0015]} />
          <meshStandardMaterial color="#fff" />
        </mesh>
      </group>
      <group position={[0.005, 0.06, 0]} onClick={(e) => { e.stopPropagation(); engine.source.emergency() }}>
        <mesh position={[0, 0.001, 0]}>
          <cylinderGeometry args={[0.03, 0.03, 0.002, 48]} />
          <meshStandardMaterial color="#f2c400" />
        </mesh>
        <mesh position={[0, pressed ? 0.008 : 0.014, 0]} castShadow>
          <cylinderGeometry args={[0.019, 0.017, 0.012, 40]} />
          <meshStandardMaterial color="#c8141c" roughness={0.35} />
        </mesh>
        <mesh position={[0, pressed ? 0.0005 : 0.006, 0]}>
          <cylinderGeometry args={[0.008, 0.008, 0.012, 24]} />
          <meshStandardMaterial color="#8a0d12" />
        </mesh>
      </group>
      <group position={[0.07, 0.06, 0]} onClick={(e) => { e.stopPropagation(); engine.source.start() }}>
        <mesh position={[0, 0.004, 0]}>
          <cylinderGeometry args={[0.017, 0.017, 0.008, 32]} />
          <meshStandardMaterial color="#1d1e20" />
        </mesh>
        <mesh position={[0, 0.0095, 0]}>
          <cylinderGeometry args={[0.012, 0.012, 0.004, 32]} />
          <meshStandardMaterial color="#14a046" emissive="#14a046" emissiveIntensity={sys === 'RUNNING' ? 0.7 : 0.05} roughness={0.3} />
        </mesh>
      </group>
    </group>
  )
}

/** Torre Andon: verde = produzindo, amarelo = atenção, vermelho = falha (pisca em emergência). */
function Andon() {
  const [x, z] = BANCADA.cenario.andon
  const red = useRef<MeshStandardMaterial>(null)
  const yellow = useRef<MeshStandardMaterial>(null)
  const green = useRef<MeshStandardMaterial>(null)
  useFrame(({ clock }) => {
    const s = useTwin.getState()
    const blink = Math.sin(clock.elapsedTime * 9) > 0
    const slow = Math.sin(clock.elapsedTime * 4) > 0
    const warn = s.alarms.some((a) => a.active && !a.acked && a.level === 'WARNING')
    const on = {
      r: s.sys === 'ERROR' ? 1 : s.sys === 'EMERGENCY' ? (blink ? 1 : 0) : 0,
      y: s.sys === 'PAUSED' || s.sys === 'INITIALIZING' ? (slow ? 1 : 0) : s.sys === 'IDLE' || warn || s.stepVariant === 'nok' ? 1 : 0,
      g: s.sys === 'RUNNING' || s.sys === 'COMPLETED' ? 1 : 0,
    }
    const apply = (m: MeshStandardMaterial | null, v: number) => {
      if (!m) return
      m.emissiveIntensity += ((v ? 3.2 : 0.02) - m.emissiveIntensity) * 0.35
      m.opacity = v ? 0.95 : 0.55
    }
    apply(red.current, on.r)
    apply(yellow.current, on.y)
    apply(green.current, on.g)
  })
  const seg = (y: number, color: string, ref: React.RefObject<MeshStandardMaterial | null>) => (
    <mesh position={[0, y, 0]}>
      <cylinderGeometry args={[0.019, 0.019, 0.034, 32]} />
      <meshStandardMaterial ref={ref} color={new Color(color).multiplyScalar(0.55)} emissive={color} emissiveIntensity={0} transparent roughness={0.25} />
    </mesh>
  )
  return (
    <group position={[mm(x), 0, mm(z)]}>
      <mesh position={[0, 0.005, 0]} castShadow>
        <cylinderGeometry args={[0.03, 0.034, 0.01, 32]} />
        <meshStandardMaterial color="#2a2c30" />
      </mesh>
      <mesh position={[0, 0.07, 0]} castShadow>
        <cylinderGeometry args={[0.006, 0.006, 0.12, 16]} />
        <meshStandardMaterial color="#8c9196" metalness={0.7} roughness={0.3} />
      </mesh>
      <group position={[0, 0.13, 0]}>
        {seg(0.017, '#22d36b', green)}
        {seg(0.053, '#ffc21a', yellow)}
        {seg(0.089, '#ff2a1f', red)}
        <mesh position={[0, 0.112, 0]}>
          <cylinderGeometry args={[0.017, 0.019, 0.012, 32]} />
          <meshStandardMaterial color="#2a2c30" />
        </mesh>
      </group>
    </group>
  )
}

function Relay() {
  const [x, z] = BANCADA.cenario.rele
  return (
    <group position={[mm(x), 0, mm(z)]}>
      <mesh position={[0, 0.003, 0]}>
        <boxGeometry args={[0.05, 0.002, 0.026]} />
        <meshStandardMaterial color="#1e5fa6" />
      </mesh>
      <mesh position={[0.005, 0.012, 0]} castShadow>
        <boxGeometry args={[0.019, 0.016, 0.015]} />
        <meshStandardMaterial color="#e8b52e" roughness={0.4} />
      </mesh>
    </group>
  )
}

/** Grade de 50 mm + marcador do ponto medido (modo Medir). */
function MeasureOverlay() {
  const measure = useTwin((s) => s.ui.measure)
  const probe = useTwin((s) => s.ui.probe)
  const lines = useMemo(() => {
    const out: [number, number, number][][] = []
    for (let x = -500; x <= 500; x += 50) out.push([[mm(x), 0.0006, -D / 2], [mm(x), 0.0006, D / 2]])
    for (let z = -350; z <= 350; z += 50) out.push([[-W / 2, 0.0006, mm(z)], [W / 2, 0.0006, mm(z)]])
    return out
  }, [])
  if (!measure) return null
  return (
    <group>
      {lines.map((pts, i) => (
        <Line key={i} points={pts} color={pts[0][0] === 0 || pts[0][2] === 0 ? '#2f7fd0' : '#8aa4c0'} lineWidth={pts[0][0] === 0 || pts[0][2] === 0 ? 1.6 : 0.6} transparent opacity={0.55} />
      ))}
      {probe && (
        <group position={[mm(probe[0]), 0.001, mm(probe[1])]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[0.006, 0.009, 32]} />
            <meshBasicMaterial color="#ff3b30" />
          </mesh>
          <mesh position={[0, 0.03, 0]}>
            <cylinderGeometry args={[0.0008, 0.0008, 0.06, 8]} />
            <meshBasicMaterial color="#ff3b30" />
          </mesh>
        </group>
      )}
    </group>
  )
}

export function Bench() {
  const ard = BANCADA.cenario.arduinos
  return (
    <group>
      <Table />
      <MeasureOverlay />
      <Duct />
      <PowerSupply />
      <Panel />
      <Andon />
      <Relay />
      {/* etiquetas da vista explodida do painel / central */}
      <group ref={anchor('central:botoeira', { target: 'central', title: 'Botoeira industrial', sub: 'emergência NF · start/rearme · auto/manual' })} position={[mm(BANCADA.cenario.botoeira[0]), 0.09, mm(BANCADA.cenario.botoeira[1])]} />
      <group ref={anchor('central:fonte', { target: 'central', title: 'Fonte chaveada', sub: '5 V / 12 V dos servos' })} position={[mm(BANCADA.cenario.fonte[0]), 0.07, mm(BANCADA.cenario.fonte[1])]} />
      <group ref={anchor('central:canaleta', { target: 'central', title: 'Canaleta + bornes DIN', sub: 'fiação da bancada' })} position={[-0.3, 0.05, mm(BANCADA.cenario.canaletaZ)]} />
      {ard.map((a) => (
        <Arduino key={a.nome} x={a.pos[0]} z={a.pos[1]} rot={a.placa === 'mega' ? Math.PI / 2 : 0} link={a.link} mega={a.placa === 'mega'} />
      ))}
    </group>
  )
}
