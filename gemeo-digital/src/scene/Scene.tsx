import { Suspense, useEffect, useRef } from 'react'
import { ExplodeDriver } from './ExplodeView'
import { Vector3 } from 'three'
import type { ExplodeTarget } from './explode'
import { Canvas } from '@react-three/fiber'
import { CameraControls, Environment, Lightformer } from '@react-three/drei'
import { ROBOT_IDS, robotConfig, BANCADA } from '../config/bancada.config'
import { useTwin, type CameraPreset } from '../store/useTwin'
import { Bench } from './Bench'
import { Fixtures, MovingParts } from './Fixtures'
import { Robot } from './Robot'
import { LabelProjector } from './Labels'

type V3 = [number, number, number]
function presetView(p: CameraPreset): { pos: V3; target: V3 } {
  const mm = (v: number) => v / 1000
  if (p === 'topo') return { pos: [0, 1.32, 0.02], target: [0, 0, 0] }
  if (p === 'dispositivo') {
    const [x, z] = BANCADA.postos.dispositivo.pos
    return { pos: [mm(x) + 0.02, 0.42, mm(z) + 0.5], target: [mm(x) + 0.04, 0.05, mm(z) - 0.02] }
  }
  if (p === 'casamento') {
    const [x, z] = BANCADA.postos.chassi.pos
    return { pos: [mm(x) + 0.02, 0.62, mm(z) + 0.66], target: [mm(x) + 0.08, 0.04, mm(z) + 0.08] }
  }
  if (p === 'R1' || p === 'R2' || p === 'R3') {
    const [x, z] = robotConfig(p).pos
    return { pos: [mm(x) + 0.12, 0.42, mm(z) + 0.55], target: [mm(x), 0.12, mm(z) + 0.1] }
  }
  return { pos: [0.12, 0.82, 1.12], target: [0, 0.02, -0.06] }
}

/** Enquadramento de cada vista explodida (metros). */
function explodeView(t: ExplodeTarget): { pos: [number, number, number]; target: [number, number, number] } {
  if (t === 'carro') {
    const [x, z] = BANCADA.postos.chassi.pos.map((n) => n / 1000)
    return { pos: [x - 0.04, 0.34, z + 0.62], target: [x, 0.08, z] }
  }
  if (t === 'central') return { pos: [-0.44, 1.05, 0.62], target: [-0.46, 0.02, 0.0] }
  const [x, z] = robotConfig(t).pos.map((n) => n / 1000)
  return { pos: [x + 0.1, 0.42, z + 0.86], target: [x, 0.16, z] }
}

function CameraRig() {
  const ref = useRef<CameraControls>(null)
  const nonce = useTwin((s) => s.ui.cameraNonce)
  const camera = useTwin((s) => s.ui.camera)
  const follow = useTwin((s) => s.ui.follow)
  const step = useTwin((s) => s.step)
  const variant = useTwin((s) => s.stepVariant)
  useEffect(() => {
    const v = presetView(camera)
    ref.current?.setLookAt(...v.pos, ...v.target, nonce > 0)
  }, [camera, nonce])
  // modo "Seguir etapa": a câmera vai até o posto que está trabalhando
  useEffect(() => {
    if (!follow) return
    const byStep: CameraPreset[] = ['R1', 'dispositivo', 'dispositivo', 'R2', variant === 'nok' ? 'R2' : 'casamento', 'R3', 'casamento', 'geral']
    const v = presetView(step < 0 ? 'geral' : byStep[step])
    ref.current?.setLookAt(...v.pos, ...v.target, true)
  }, [follow, step, variant])
  // vista explodida: enquadra a peça e, ao fechar, volta para onde a câmera estava
  const explodeT = useTwin((s) => s.ui.explode)
  const saved = useRef<{ pos: Vector3; tgt: Vector3 } | null>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    if (explodeT) {
      if (!saved.current) saved.current = { pos: c.getPosition(new Vector3()), tgt: c.getTarget(new Vector3()) }
      const v = explodeView(explodeT)
      c.setLookAt(...v.pos, ...v.target, true)
    } else if (saved.current) {
      const { pos, tgt } = saved.current
      c.setLookAt(pos.x, pos.y, pos.z, tgt.x, tgt.y, tgt.z, true)
      saved.current = null
    }
  }, [explodeT])
  // acesso pelo console (window.twin.cam) para conferir peças de perto
  useEffect(() => {
    const w = window as unknown as { twin?: Record<string, unknown> }
    if (w.twin) w.twin.cam = ref.current
  })
  return <CameraControls ref={ref} makeDefault minDistance={0.15} maxDistance={2.6} maxPolarAngle={Math.PI / 2.05} smoothTime={0.35} />
}


export function Scene({ active = true }: { active?: boolean }) {
  return (
    <Canvas
      frameloop={active ? 'always' : 'never'}
      shadows
      gl={{ stencil: true }}
      dpr={[1, 2]}
      camera={{ fov: 38, near: 0.01, far: 20, position: [0.12, 0.82, 1.12] }}
      onPointerMissed={() => {
        const s = useTwin.getState()
        if (s.ui.explode) s.toggleExplode(null)
        else if (s.ui.selected) s.set({ ui: { ...s.ui, selected: null } })
      }}
    >
      <color attach="background" args={['#1b2026']} />
      <fog attach="fog" args={['#1b2026', 2.2, 5]} />
      <hemisphereLight args={['#dfe8f2', '#2a2f36', 0.55]} />
      <directionalLight
        position={[0.9, 1.6, 0.8]}
        intensity={2.1}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-0.8}
        shadow-camera-right={0.8}
        shadow-camera-top={0.7}
        shadow-camera-bottom={-0.7}
        shadow-bias={-0.0004}
        shadow-normalBias={0.002}
      />
      <Environment resolution={256}>
        <Lightformer form="rect" intensity={2.2} position={[0, 3, 0]} rotation-x={Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[-3, 1, 1]} rotation-y={Math.PI / 2} scale={[4, 1, 1]} color="#cfe0ff" />
        <Lightformer form="rect" intensity={0.7} position={[3, 1, -1]} rotation-y={-Math.PI / 2} scale={[4, 1, 1]} />
      </Environment>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.75, 0]} receiveShadow>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#20262d" roughness={1} />
      </mesh>
      <Suspense fallback={null}>
        <Bench />
        <Fixtures />
        <MovingParts />
        {ROBOT_IDS.map((id) => (
          <Robot key={id} id={id} />
        ))}
      </Suspense>
      <CameraRig />
      <LabelProjector />
      <ExplodeDriver />
    </Canvas>
  )
}
