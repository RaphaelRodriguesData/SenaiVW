/**
 * Gêmeo digital para óculos VR Box (celular dentro do óculos).
 * - Tela dividida para os dois olhos (StereoEffect) e cabeça pelo giroscópio do celular.
 * - Sem controle: tudo pelo OLHAR. Mire o ponto no centro num robô, no ID. Buzz, no Uno central
 *   ou num botão do menu e espere o anel completar. Tocar na tela (botão do VR Box) confirma na hora.
 * - Roda a mesma simulação da versão de mesa, com a vista explodida e as etiquetas em 3D.
 */
import { Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Environment, Lightformer, PerspectiveCamera } from '@react-three/drei'
import {
  BoxGeometry, CanvasTexture, Euler, Group, Mesh, MeshBasicMaterial, PerspectiveCamera as PCam, Quaternion,
  Raycaster, RingGeometry, Sprite, SpriteMaterial, Vector3,
} from 'three'
import { StereoEffect } from 'three/examples/jsm/effects/StereoEffect.js'
import { BANCADA, ROBOT_IDS, robotConfig } from '../config/bancada.config'
import { useTwin } from '../store/useTwin'
import { engine } from '../data/engine'
import { world } from '../sim/world'
import { Bench } from '../scene/Bench'
import { Fixtures, MovingParts } from '../scene/Fixtures'
import { Robot } from '../scene/Robot'
import { ExplodeDriver } from '../scene/ExplodeView'
import { anchors, explode, EXPLODE_INFO, type ExplodeTarget } from '../scene/explode'

/* ------------------------------------------------------------------ giroscópio */

const ori = { alpha: 0, beta: 0, gamma: 0, has: false }
function onOrientation(e: DeviceOrientationEvent) {
  if (e.alpha == null) return
  ori.alpha = e.alpha; ori.beta = e.beta ?? 0; ori.gamma = e.gamma ?? 0; ori.has = true
}
const ZEE = new Vector3(0, 0, 1)
const Q1 = new Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5)) // câmera olha pela traseira do celular
const _e = new Euler()
const _q0 = new Quaternion()
function deviceQuat(out: Quaternion) {
  const d2r = Math.PI / 180
  const screenAngle = (screen.orientation?.angle ?? (window as unknown as { orientation?: number }).orientation ?? 0) * d2r
  _e.set(ori.beta * d2r, ori.alpha * d2r, -ori.gamma * d2r, 'YXZ')
  out.setFromEuler(_e).multiply(Q1).multiply(_q0.setFromAxisAngle(ZEE, -screenAngle))
  return out
}
/** Para testar sem celular: arrastar com o dedo/mouse gira a cabeça. */
const drag = { yaw: 0, pitch: -0.35 }

/* ------------------------------------------------------------------ pontos de vista */

interface View { key: string; label: string; pos: [number, number, number]; yaw: number }
export type Variant = 'linha' | 'explodida'

/** Ponto de vista de perto para cada peça na página da vista explodida. */
function closeView(t: ExplodeTarget): View {
  if (t === 'carro') { const [x, z] = BANCADA.postos.chassi.pos; return { key: 'carro', label: 'ID. Buzz', pos: [x / 1000, 0.3, z / 1000 + 0.42], yaw: 0 } }
  if (t === 'central') return { key: 'central', label: 'Central', pos: [0.3, 0.42, 0.25], yaw: 0 }
  const [x, z] = robotConfig(t).pos
  return { key: t, label: t, pos: [x / 1000 + 0.03, 0.34, z / 1000 + 0.46], yaw: 0 }
}
const PICKS: { id: ExplodeTarget; label: string }[] = [
  { id: 'R1', label: 'Robô 1' }, { id: 'R2', label: 'Robô 2' }, { id: 'R3', label: 'Robô 3' }, { id: 'carro', label: 'ID. Buzz' }, { id: 'central', label: 'Central' },
]

const VIEWS: View[] = [
  { key: 'frente', label: 'Frente', pos: [0, 0.55, 0.82], yaw: 0 },
  { key: 'r1', label: 'Lado do R1', pos: [0.98, 0.5, 0.02], yaw: Math.PI / 2 },
  { key: 'r3', label: 'Lado do R3', pos: [-0.98, 0.5, 0.02], yaw: -Math.PI / 2 },
  { key: 'cima', label: 'De cima', pos: [0, 1.2, 0.3], yaw: 0 },
]

/* ------------------------------------------------------------------ textos em textura */

function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number) {
  const words = text.split(' ')
  const lines: string[] = []
  let line = ''
  for (const w of words) {
    const t = line ? `${line} ${w}` : w
    if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w } else line = t
  }
  if (line) lines.push(line)
  return lines
}
function buttonTexture(label: string, hot: boolean) {
  const c = document.createElement('canvas')
  c.width = 384; c.height = 128
  const g = c.getContext('2d')!
  g.fillStyle = hot ? '#d4ef1f' : 'rgba(31,37,44,0.94)'
  g.strokeStyle = hot ? '#d4ef1f' : '#5b6876'
  g.lineWidth = 6
  g.beginPath(); g.roundRect(6, 6, 372, 116, 22); g.fill(); g.stroke()
  g.fillStyle = hot ? '#15181b' : '#e6ebf0'
  g.font = '600 46px system-ui, sans-serif'
  g.textAlign = 'center'; g.textBaseline = 'middle'
  g.fillText(label, 192, 66)
  const t = new CanvasTexture(c)
  t.anisotropy = 4
  return t
}
function tagTexture(title: string, sub?: string) {
  const c = document.createElement('canvas')
  c.width = 640; c.height = 170
  const g = c.getContext('2d')!
  g.fillStyle = 'rgba(24,29,35,0.94)'
  g.beginPath(); g.roundRect(4, 4, 632, 162, 18); g.fill()
  g.fillStyle = '#d4ef1f'; g.fillRect(4, 4, 10, 162)
  g.fillStyle = '#eef2f5'; g.font = '600 52px system-ui, sans-serif'; g.textBaseline = 'top'
  g.fillText(title, 34, 22, 590)
  if (sub) { g.fillStyle = '#9fabb7'; g.font = '400 40px system-ui, sans-serif'; g.fillText(sub, 34, 98, 590) }
  return new CanvasTexture(c)
}
function cardTexture(t: ExplodeTarget) {
  const info = EXPLODE_INFO[t]
  const c = document.createElement('canvas')
  c.width = 900; c.height = 760
  const g = c.getContext('2d')!
  g.fillStyle = 'rgba(24,29,35,0.95)'
  g.beginPath(); g.roundRect(4, 4, 892, 752, 26); g.fill()
  g.fillStyle = '#9fabb7'; g.font = '400 36px system-ui, sans-serif'; g.textBaseline = 'top'
  g.fillText(info.station, 40, 36)
  g.fillStyle = '#eef2f5'; g.font = '650 60px system-ui, sans-serif'
  g.fillText(info.title, 40, 82)
  let y = 180
  for (const [k, v] of info.items) {
    g.fillStyle = '#d4ef1f'; g.font = '600 34px system-ui, sans-serif'
    g.fillText(k, 40, y)
    g.fillStyle = '#e6ebf0'; g.font = '400 36px system-ui, sans-serif'
    for (const line of wrap(g, v, 810)) { y += 44; g.fillText(line, 40, y) }
    y += 64
    if (y > 700) break
  }
  return new CanvasTexture(c)
}

/* ------------------------------------------------------------------ cena VR */

type GazeHit = { kind: 'target'; id: ExplodeTarget } | { kind: 'button'; id: string }

function VrRig({ variant, stereo, active, view, setView, recenterNonce }: { variant: Variant; stereo: boolean; active: boolean; view: View; setView: (v: View) => void; recenterNonce: number }) {
  const { gl, scene, size } = useThree()
  const cam = useRef<PCam>(null)
  const viewGroup = useRef<Group>(null)
  const effect = useMemo(() => { const e = new StereoEffect(gl); e.setEyeSeparation(0.064); return e }, [gl])
  useEffect(() => { effect.setSize(size.width, size.height) }, [effect, size])

  // referencial: ao recentrar, a direção para onde a pessoa olha vira a "frente" do ponto de vista
  const yawOffset = useRef(0)
  const qDev = useMemo(() => new Quaternion(), [])
  // 3 s sem disparar nada depois de entrar/trocar de lugar (para não abrir o robô que está bem na frente)
  const graceUntil = useRef(0)
  const recenter = () => {
    graceUntil.current = performance.now() + 3000
    if (!ori.has) { drag.yaw = 0; yawOffset.current = view.yaw; return }
    const f = new Vector3(0, 0, -1).applyQuaternion(deviceQuat(qDev))
    yawOffset.current = view.yaw - Math.atan2(-f.x, -f.z)
  }
  useEffect(recenter, [view, recenterNonce]) // eslint-disable-line react-hooks/exhaustive-deps

  // alvos do olhar: volumes invisíveis simples (rápido no celular)
  const proxies = useMemo(() => {
    const out: { mesh: Mesh; hit: GazeHit }[] = []
    if (variant === 'linha') return out // na linha, olhar para as peças não abre nada
    for (const id of ROBOT_IDS) {
      const [x, z] = robotConfig(id).pos
      out.push({ mesh: makeBox(0.2, 0.44, 0.2, x / 1000, 0.22, z / 1000, 0), hit: { kind: 'target', id } })
    }
    const ch = BANCADA.postos.chassi
    out.push({ mesh: makeBox(0.14, 0.16, 0.32, ch.pos[0] / 1000, 0.08, ch.pos[1] / 1000, (ch.yaw * Math.PI) / 180), hit: { kind: 'target', id: 'carro' } })
    const uno = BANCADA.cenario.arduinos.find((a) => a.link === 'MASTER')
    if (uno) out.push({ mesh: makeBox(0.12, 0.06, 0.1, uno.pos[0] / 1000, 0.03, uno.pos[1] / 1000, 0), hit: { kind: 'target', id: 'central' } })
    for (const p of out) scene.add(p.mesh)
    return out
  }, [scene, variant])
  useEffect(() => () => { for (const p of proxies) scene.remove(p.mesh) }, [proxies, scene])

  // menu de botões (preso ao ponto de vista, um pouco abaixo da linha dos olhos)
  const sys = useTwin((s) => s.sys)
  // começar a linha só quando a bancada virtual estiver pronta (IDLE/PAUSED); antes disso fica na fila
  const pendingStart = useRef(false)
  const exploded = useTwin((s) => s.ui.explode)
  const buttons = useMemo(() => {
    if (variant === 'explodida') {
      return exploded
        ? [{ id: 'back', label: 'Voltar à linha' }, { id: 'recenter', label: 'Recentrar' }]
        : [...PICKS.map((p) => ({ id: `pick:${p.id}`, label: p.label })), { id: 'recenter', label: 'Recentrar' }]
    }
    const lineLabel = sys === 'RUNNING' ? 'Pausar' : sys === 'PAUSED' ? 'Continuar' : pendingStart.current ? 'Iniciando…' : 'Começar linha'
    // "Começar linha" no meio do menu, onde é mais fácil mirar
    const views = VIEWS.map((v) => ({ id: `view:${v.key}`, label: v.label }))
    return [views[0], views[1], { id: 'line', label: lineLabel }, views[2], views[3], { id: 'recenter', label: 'Recentrar' }]
  }, [variant, sys, exploded])
  const buttonMeshes = useRef<Map<string, Mesh>>(new Map())
  const hotId = useRef<string | null>(null)

  // anel de mira
  const progress = useMemo(() => new RingGeometry(0.011, 0.016, 48, 1), [])
  const progressMesh = useRef<Mesh>(null)

  const ray = useMemo(() => new Raycaster(), [])
  const gaze = useRef<{ key: string | null; t: number; fired: boolean }>({ key: null, t: 0, fired: false })
  const open = (t: ExplodeTarget) => {
    const s = useTwin.getState()
    if (s.ui.explode !== t) s.toggleExplode(t)
    setView(closeView(t))
  }
  const fire = (h: GazeHit) => {
    if (h.kind === 'target') { if (!useTwin.getState().ui.explode) open(h.id); return }
    if (h.id.startsWith('pick:')) { open(h.id.slice(5) as ExplodeTarget); return }
    if (h.id === 'back') { useTwin.getState().toggleExplode(null); setView(VIEWS[0]); return }
    if (h.id.startsWith('view:')) { const v = VIEWS.find((x) => `view:${x.key}` === h.id); if (v) setView(v); return }
    if (h.id === 'line') {
      const cur = useTwin.getState().sys
      if (cur === 'RUNNING') { engine.source.pause(); return }
      if (cur === 'PAUSED') { engine.source.start(); return }
      // parada, concluída ou com erro: rearma e começa assim que estiver pronta
      if (cur === 'COMPLETED' || cur === 'ERROR' || cur === 'EMERGENCY') engine.source.reset()
      pendingStart.current = true
      return
    }
    if (h.id === 'recenter') recenter()
  }
  const currentHit = useRef<GazeHit | null>(null)
  // toque na tela (botão do VR Box) = confirmar já o que está na mira
  useEffect(() => {
    const onTap = () => { if (currentHit.current) { fire(currentHit.current); gaze.current.fired = true } else recenter() }
    gl.domElement.addEventListener('click', onTap)
    return () => gl.domElement.removeEventListener('click', onTap)
  })

  const fwd = useMemo(() => new Vector3(), [])
  const qYaw = useMemo(() => new Quaternion(), [])
  useFrame((_, dt) => {
    const c = cam.current
    if (!c) return
    // posição e orientação da cabeça
    c.position.set(...view.pos)
    if (ori.has) {
      qYaw.setFromAxisAngle(new Vector3(0, 1, 0), yawOffset.current)
      c.quaternion.copy(qYaw).multiply(deviceQuat(qDev))
    } else {
      c.quaternion.setFromEuler(new Euler(drag.pitch, view.yaw + drag.yaw, 0, 'YXZ'))
    }
    c.updateMatrixWorld()
    if (pendingStart.current) {
      const cur = useTwin.getState().sys
      if (cur === 'IDLE' || cur === 'PAUSED') { engine.source.start(); pendingStart.current = false }
      else if (cur === 'RUNNING') pendingStart.current = false
    }
    if (viewGroup.current) { viewGroup.current.position.set(...view.pos); viewGroup.current.rotation.set(0, view.yaw, 0) }

    // mira
    c.getWorldDirection(fwd)
    ray.set(c.position, fwd)
    const targets: { mesh: Mesh; hit: GazeHit }[] = [
      ...[...buttonMeshes.current.entries()].map(([id, mesh]) => ({ mesh, hit: { kind: 'button', id } as GazeHit })),
      ...proxies,
    ]
    let best: { d: number; hit: GazeHit } | null = null
    for (const t of targets) {
      const r = ray.intersectObject(t.mesh, false)[0]
      if (r && (!best || r.distance < best.d)) best = { d: r.distance, hit: t.hit }
    }
    if (!active || performance.now() < graceUntil.current) best = null
    currentHit.current = best?.hit ?? null
    const key = best ? `${best.hit.kind}:${best.hit.id}` : null
    const g = gaze.current
    if (key !== g.key) { g.key = key; g.t = 0; g.fired = false }
    else if (key && !g.fired) {
      g.t += dt
      const need = best!.hit.kind === 'button' ? 1.0 : 2.0
      if (g.t >= need) { g.fired = true; fire(best!.hit) }
    }
    const need = best?.hit.kind === 'button' ? 1.0 : 2.0
    const p = key && !g.fired ? Math.min(1, g.t / need) : 0
    const idx = progress.index!
    progress.setDrawRange(0, Math.floor((idx.count * p) / 6) * 6)
    if (progressMesh.current) progressMesh.current.visible = p > 0
    const hot = best?.hit.kind === 'button' ? best.hit.id : null
    if (hot !== hotId.current) {
      hotId.current = hot
      for (const [id, mesh] of buttonMeshes.current) {
        const label = buttons.find((b) => b.id === id)?.label ?? id
        const m = mesh.material as MeshBasicMaterial
        m.map?.dispose(); m.map = buttonTexture(label, id === hot); m.needsUpdate = true
      }
    }

    // desenha: dois olhos (VR Box) ou tela normal
    if (stereo) effect.render(scene, c)
    else gl.render(scene, c)
  }, 1)

  return (
    <>
      <PerspectiveCamera ref={cam} makeDefault fov={stereo ? 80 : 65} near={0.01} far={20}>
        {/* ponto de mira + anel de progresso, sempre por cima */}
        <mesh position={[0, 0, -0.5]} renderOrder={1000}>
          <circleGeometry args={[0.0035, 20]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} transparent opacity={0.95} />
        </mesh>
        <mesh position={[0, 0, -0.5]} renderOrder={1000}>
          <ringGeometry args={[0.011, 0.0125, 48]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} transparent opacity={0.45} />
        </mesh>
        <mesh ref={progressMesh} geometry={progress} position={[0, 0, -0.5]} rotation={[0, 0, Math.PI / 2]} scale={[-1, 1, 1]} renderOrder={1001}>
          <meshBasicMaterial color="#d4ef1f" depthTest={false} transparent />
        </mesh>
      </PerspectiveCamera>
      <group ref={viewGroup}>
        {/* menu: olhe para baixo */}
        {buttons.map((b, i) => {
          const n = buttons.length
          const a = (i - (n - 1) / 2) * 0.36 // ~0,16 m entre botões, sem sobrepor
          return (
            <mesh
              key={b.id}
              ref={(m) => { if (m) buttonMeshes.current.set(b.id, m); else buttonMeshes.current.delete(b.id) }}
              position={[Math.sin(a) * 0.45, -0.55, -Math.cos(a) * 0.45]}
              rotation={[-0.85, -a, 0, 'YXZ']}
            >
              <planeGeometry args={[0.15, 0.05]} />
              <meshBasicMaterial map={buttonTexture(b.label, false)} transparent depthTest={false} />
            </mesh>
          )
        })}
        {variant === 'explodida' && <VrCard />}
      </group>
      {variant === 'explodida' && <VrTags />}
    </>
  )
}

function makeBox(sx: number, sy: number, sz: number, x: number, y: number, z: number, yaw: number) {
  const m = new Mesh(new BoxGeometry(sx, sy, sz), new MeshBasicMaterial({ visible: false }))
  m.position.set(x, y, z)
  m.rotation.y = yaw
  m.updateMatrixWorld()
  return m
}

/** Cartão com a lista de componentes, à direita de quem olha. */
function VrCard() {
  const target = useTwin((s) => s.ui.explode)
  const tex = useMemo(() => (target ? cardTexture(target) : null), [target])
  if (!target || !tex) return null
  return (
    <mesh position={[0.46, 0.02, -0.5]} rotation={[0, -0.75, 0]} renderOrder={900}>
      <planeGeometry args={[0.3, 0.253]} />
      <meshBasicMaterial map={tex} transparent depthTest={false} />
    </mesh>
  )
}

/** Etiquetas 3D presas às peças durante a vista explodida. */
function VrTags() {
  const target = useTwin((s) => s.ui.explode)
  const { scene } = useThree()
  const sprites = useRef<{ key: string; sprite: Sprite }[]>([])
  useEffect(() => {
    const list: { key: string; sprite: Sprite }[] = []
    if (target) {
      for (const [key, a] of anchors) {
        if (a.target !== target) continue
        const sp = new Sprite(new SpriteMaterial({ map: tagTexture(a.title, a.sub), depthTest: false, transparent: true }))
        sp.scale.set(0.13, 0.0345, 1)
        sp.center.set(0, 0.5)
        sp.renderOrder = 800
        scene.add(sp)
        list.push({ key, sprite: sp })
      }
    }
    sprites.current = list
    return () => { for (const s of list) { scene.remove(s.sprite); s.sprite.material.map?.dispose(); s.sprite.material.dispose() } }
  }, [target, scene])
  const p = useMemo(() => new Vector3(), [])
  useFrame(() => {
    for (const { key, sprite } of sprites.current) {
      const a = anchors.get(key)
      const show = !!a && explode.amt > 0.55 && (!a.show || a.show())
      sprite.visible = show
      if (!show || !a) continue
      a.obj.getWorldPosition(p)
      sprite.position.set(p.x + 0.012, p.y + 0.006, p.z)
      sprite.material.opacity = Math.min(1, (explode.amt - 0.55) * 4)
    }
  })
  return null
}

function VrScene({ variant, stereo, active, view, setView, recenterNonce }: { variant: Variant; stereo: boolean; active: boolean; view: View; setView: (v: View) => void; recenterNonce: number }) {
  return (
    <Canvas className="vr-canvas" gl={{ stencil: true, antialias: true }} dpr={Math.min(window.devicePixelRatio, 1.6)}>
      <color attach="background" args={['#1b2026']} />
      <fog attach="fog" args={['#1b2026', 2.4, 6]} />
      <hemisphereLight args={['#dfe8f2', '#2a2f36', 0.7]} />
      <directionalLight position={[0.9, 1.6, 0.8]} intensity={2.2} />
      <Environment resolution={128}>
        <Lightformer form="rect" intensity={2.2} position={[0, 3, 0]} rotation-x={Math.PI / 2} scale={[6, 2, 1]} />
        <Lightformer form="rect" intensity={0.9} position={[-3, 1, 1]} rotation-y={Math.PI / 2} scale={[4, 1, 1]} color="#cfe0ff" />
      </Environment>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.75, 0]}>
        <planeGeometry args={[20, 20]} />
        <meshStandardMaterial color="#20262d" roughness={1} />
      </mesh>
      <Suspense fallback={null}>
        <Bench />
        <Fixtures />
        <MovingParts />
        {ROBOT_IDS.map((id) => <Robot key={id} id={id} />)}
      </Suspense>
      <ExplodeDriver />
      <VrRig variant={variant} stereo={stereo} active={active} view={view} setView={setView} recenterNonce={recenterNonce} />
    </Canvas>
  )
}

/* ------------------------------------------------------------------ tela inicial */

export function VrApp({ variant = 'linha' }: { variant?: Variant }) {
  const [mode, setMode] = useState<'start' | 'vr' | 'mono'>('start')
  const [view, setView] = useState<View>(VIEWS[0])
  const [nonce, setNonce] = useState(0)
  const [warn, setWarn] = useState<string | null>(null)

  // simulação rodando sozinha, ciclo contínuo
  useEffect(() => {
    const s = useTwin.getState()
    s.set({ continuous: true, autoRefill: true, speed: 1 })
    // linha: produção rodando. Vista explodida: linha parada, com o ID. Buzz já montado no assoalho
    const t = setTimeout(() => {
      if (variant === 'linha') return // a linha começa pelo botão "Começar linha" do menu
      for (const o of world.inSlot('bodyCradle')) world.remove(o.id)
      if (world.inSlot('chassisBattery').length === 0) world.spawn('battery', 'chassisBattery')
      if (world.inSlot('chassisBody').length === 0) world.spawn('body', 'chassisBody')
    }, 2500)
    window.addEventListener('deviceorientation', onOrientation)
    return () => { clearTimeout(t); window.removeEventListener('deviceorientation', onOrientation) }
  }, [])

  // arrastar para olhar (modo sem óculos ou sem giroscópio)
  useEffect(() => {
    let last: [number, number] | null = null
    const down = (e: PointerEvent) => { last = [e.clientX, e.clientY] }
    const move = (e: PointerEvent) => {
      if (!last || ori.has) return
      drag.yaw -= (e.clientX - last[0]) * 0.005
      drag.pitch = Math.max(-1.4, Math.min(1.2, drag.pitch - (e.clientY - last[1]) * 0.005))
      last = [e.clientX, e.clientY]
    }
    const up = () => { last = null }
    window.addEventListener('pointerdown', down); window.addEventListener('pointermove', move); window.addEventListener('pointerup', up)
    return () => { window.removeEventListener('pointerdown', down); window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
  }, [])

  const enter = async (stereo: boolean) => {
    setWarn(null)
    const DOE = DeviceOrientationEvent as unknown as { requestPermission?: () => Promise<string> }
    try { if (DOE.requestPermission) await DOE.requestPermission() } catch { /* iOS negou: segue com o dedo */ }
    if (stereo) {
      // sem esperar: em alguns celulares a tela cheia nunca responde
      document.documentElement.requestFullscreen?.()
        .then(() => (screen.orientation as unknown as { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
        .catch(() => { /* alguns celulares não deixam: segue assim mesmo */ })
    }
    setMode(stereo ? 'vr' : 'mono')
    setTimeout(() => {
      if (!ori.has) setWarn('O giroscópio não respondeu. Abra pelo link https no Chrome ou Safari do celular; enquanto isso, arraste o dedo para olhar.')
      setNonce((n) => n + 1)
    }, 1200)
  }

  return (
    <>
      <VrScene variant={variant} stereo={mode === 'vr'} active={mode !== 'start'} view={view} setView={setView} recenterNonce={nonce} />
      {mode === 'vr' && <div className="vr-divider" />}
      {mode !== 'start' && (
        <button type="button" className="vr-exit" onClick={(e) => { e.stopPropagation(); setMode('start'); document.exitFullscreen?.().catch(() => {}) }}>
          Sair
        </button>
      )}
      {mode === 'start' && (
        <div className="vr-start">
          <div className="vr-start-box">
            <h1>{variant === 'linha' ? 'Bancada ID. Buzz em VR' : 'Vista explodida em VR'}</h1>
            <p>{variant === 'linha' ? 'Gêmeo digital da linha funcionando, para óculos VR Box com o celular.' : 'Os robôs, o ID. Buzz e a central abertos peça por peça, para óculos VR Box.'}</p>
            <ol>
              <li>Toque em <b>Entrar no VR</b> e coloque o celular deitado no óculos.</li>
              <li>Olhe para a frente e toque na tela uma vez para centralizar.</li>
              {variant === 'linha'
                ? <li>Olhe para baixo para o menu e mire o ponto branco em <b>Começar linha</b> até o anel verde fechar. No mesmo menu: trocar de lugar, pausar e recentrar.</li>
                : <li>Mire o ponto branco num robô, no ID. Buzz ou no Uno central (ou num botão do menu, olhando para baixo) e espere o anel verde fechar: você vai até a peça e ela se abre. <b>Voltar à linha</b> fica no menu.</li>}
            </ol>
            {warn && <p className="vr-warn">{warn}</p>}
            <button type="button" onClick={() => enter(true)}>Entrar no VR</button>
            <button type="button" className="secondary" onClick={() => enter(false)}>Ver sem óculos</button>
          </div>
        </div>
      )}
      {mode === 'mono' && warn && <div className="vr-start" style={{ background: 'transparent', placeItems: 'end center', pointerEvents: 'none' }}><p className="vr-warn">{warn}</p></div>}
    </>
  )
}

// acesso pelo console para testes
;(window as unknown as { twin: unknown }).twin = { useTwin, engine, world }
