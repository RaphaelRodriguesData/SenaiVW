import { useMemo, useRef, useSyncExternalStore } from 'react'
import { RoundedBox } from '@react-three/drei'
import { useFrame } from '@react-three/fiber'
import { AlwaysStencilFunc, ExtrudeGeometry, FrontSide, KeepStencilOp, NotEqualStencilFunc, ReplaceStencilOp, Group, MeshStandardMaterial, Shape, Vector3 } from 'three'
import { BANCADA } from '../config/bancada.config'
import { world, type WorldObject } from '../sim/world'
import { useTwin } from '../store/useTwin'
import { makeBodyMaterial, usePartGeometries } from './useModels'
import { anchor, explodeFor } from './explode'

const mm = (v: number) => v / 1000
const D2R = Math.PI / 180

/** Postos fixos: berço de teste, descarte, assoalho e berço da carroceria. */
export function Fixtures() {
  const g = usePartGeometries()
  const P = BANCADA.postos
  const testState = useTwin((s) => s.testState)
  const deviceLed = testState === 'TESTING' ? '#4aa8d8' : testState === 'OK' ? '#22d36b' : testState === 'NOK' ? '#ff2a1f' : '#2c3036'
  return (
    <group>
      {/* dispositivo de medição (cinza, como impresso) */}
      <group position={[mm(P.dispositivo.pos[0]), 0, mm(P.dispositivo.pos[1])]} rotation={[0, P.dispositivo.yaw * D2R, 0]} scale={0.001}>
        <mesh geometry={g.device} castShadow receiveShadow>
          <meshStandardMaterial color="#83878c" roughness={0.55} metalness={0.15} />
        </mesh>
        <mesh position={[0, 35.4, 66]} rotation={[-Math.PI / 2, 0, 0]}>
          <circleGeometry args={[5, 24]} />
          <meshStandardMaterial color={deviceLed} emissive={deviceLed} emissiveIntensity={testState === 'IDLE' ? 0 : 2.5} />
        </mesh>
      </group>

      {/* descarte: berço do case com faixa vermelha */}
      <group position={[mm(P.descarte.pos[0]), 0, mm(P.descarte.pos[1])]} rotation={[0, P.descarte.yaw * D2R, 0]} scale={0.001}>
        <mesh geometry={g.cradle} castShadow receiveShadow>
          <meshStandardMaterial color="#7a2a2c" roughness={0.6} />
        </mesh>
        <mesh position={[0, 0.6, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[118, 112]} />
          <meshStandardMaterial color="#c9a227" transparent opacity={0.35} />
        </mesh>
      </group>

      <Chassis />

      {/* apoios da carroceria */}
      <group position={[mm(P.berçoCarroceria.pos[0]), 0, mm(P.berçoCarroceria.pos[1])]} rotation={[0, P.berçoCarroceria.yaw * D2R, 0]}>
        {[-0.095, 0.095].map((z) => (
          <mesh key={z} position={[0, 0.005, z]} castShadow receiveShadow>
            <boxGeometry args={[0.1, 0.01, 0.03]} />
            <meshStandardMaterial color="#2d3137" />
          </mesh>
        ))}
      </group>
    </group>
  )
}

/**
 * Assoalho (base plate 65 %) com cremalheira, rodas e o Arduino Nano.
 * Lado retangular (traseira) para a canaleta; a frente arredondada aponta para o operador.
 * Quando o carro fica pronto ele sai andando (world.car).
 */
/** Altura do 2º andar do carrinho (topo da capa, mm): pinos de 43 mm + chapa de 3 mm. */
const ANDAR2 = 46

function Chassis() {
  const g = usePartGeometries()
  const P = BANCADA.postos.chassi
  const ref = useRef<Group>(null)
  const wheels = useRef<Group[]>([])
  const wheelOuter = useRef<Group[]>([])
  const floor2 = useRef<Group>(null)
  const yaw = P.yaw * D2R
  const base = useMemo(() => new Vector3(mm(P.pos[0]), mm(P.elevacao), mm(P.pos[1])), [P.pos, P.elevacao])
  const dir = useMemo(() => new Vector3(-Math.sin(yaw), 0, -Math.cos(yaw)), [yaw])
  const mats = useMemo(
    () => ({
      plate: new MeshStandardMaterial({ color: '#596069', roughness: 0.5, metalness: 0.25, transparent: true }),
      dark: new MeshStandardMaterial({ color: '#2d3137', roughness: 0.5, transparent: true }),
      tire: new MeshStandardMaterial({ color: '#141518', roughness: 0.9, transparent: true }),
      wheel: new MeshStandardMaterial({ color: '#1f2023', roughness: 0.8, transparent: true }),
      wheelDark: new MeshStandardMaterial({ color: '#08090a', roughness: 0.95, transparent: true }),
      nano: new MeshStandardMaterial({ color: '#1e5fa6', roughness: 0.6, transparent: true }),
      shield: new MeshStandardMaterial({ color: '#1f8a4c', roughness: 0.6, transparent: true }),
      l298: new MeshStandardMaterial({ color: '#b3202a', roughness: 0.6, transparent: true }),
      motor: new MeshStandardMaterial({ color: '#f2c21b', roughness: 0.55, transparent: true }),
      servo: new MeshStandardMaterial({ color: '#2a2440', roughness: 0.5, transparent: true }),
    }),
    [],
  )
  useFrame(() => {
    if (!ref.current) return
    ref.current.position.copy(base).addScaledVector(dir, world.car.offset)
    const o = world.car.chassisOpacity
    for (const m of Object.values(mats)) { m.opacity = o; m.depthWrite = o > 0.98 }
    for (const w of wheels.current) if (w) w.rotation.x = -world.car.wheelAngle
    // vista explodida do carro: 2º andar sobe, rodas abrem para os lados
    const e = explodeFor('carro')
    if (floor2.current) floor2.current.position.y = 45 * e
    wheelOuter.current.forEach((w, i) => { if (w) w.position.x = wheelPos[i][0] + Math.sign(wheelPos[i][0]) * 26 * e })
  })
  // posições das rodas tiradas das caixas de roda da carroceria (frente = -Z local)
  // centros das caixas de roda da carroceria (frente z≈-102, trás z≈+104); rodas encostam no chão
  const wheelPos: [number, number][] = [[-54, -102], [54, -102], [-54, 104], [54, 104]]
  const wy = R_WHEEL - P.elevacao
  return (
    <group ref={ref} rotation={[0, yaw, 0]} onClick={(ev) => { ev.stopPropagation(); useTwin.getState().toggleExplode('carro') }}>
      <group scale={0.001}>
        <mesh geometry={g.baseplate} material={mats.plate} castShadow receiveShadow />
        <mesh geometry={g.rack} material={mats.dark} position={[0, 2, -95]} castShadow />
        {wheelPos.map(([x, z], i) => (
          <group key={i} position={[x, wy, z]} ref={(el) => { if (el) wheelOuter.current[i] = el }}>
            {i === 1 && <group ref={anchor('carro:roda', { target: 'carro', title: 'Rodas', sub: 'tração traseira · direção dianteira' })} position={[12, 0, 0]} />}
            <group ref={(el) => { if (el) wheels.current[i] = el }}>
              <Wheel tire={mats.tire} face={mats.wheel} hub={mats.wheelDark} />
            </group>
          </group>
        ))}
        {/* ===== 1º andar: componentes (como nas fotos do carrinho) ===== */}
        {/* eixo dianteiro com mancais; a direção é feita pelo servo */}
        <mesh position={[0, wy, -102]} rotation={[0, 0, Math.PI / 2]} material={mats.dark} castShadow>
          <cylinderGeometry args={[2.5, 2.5, 106, 12]} />
        </mesh>
        {[-24, 24].map((x) => (
          <mesh key={x} position={[x, (3 + wy) / 2, -102]} material={mats.dark} castShadow>
            <boxGeometry args={[8, wy, 5]} />
          </mesh>
        ))}
        {/* servo MG90S da direção, na frente */}
        <mesh position={[0, 15, -122]} material={mats.servo} castShadow>
          <boxGeometry args={[23, 24, 12]} />
        </mesh>
        <group ref={anchor('carro:servo', { target: 'carro', title: 'Servo MG90S', sub: 'direção' })} position={[0, 28, -122]} />
        <group ref={anchor('carro:nano', { target: 'carro', title: 'Arduino Nano + shield', sub: 'controle do carro' })} position={[0, 12, -58]} />
        <group ref={anchor('carro:hc06', { target: 'carro', title: 'HC-06', sub: 'recebe o GO do R3' })} position={[-42, 8, -20]} />
        <group ref={anchor('carro:l298', { target: 'carro', title: 'Ponte H L298N', sub: 'motores' })} position={[-14, 28, 10]} />
        <group ref={anchor('carro:motor', { target: 'carro', title: '2× motor TT', sub: 'eixo traseiro' })} position={[30, 22, 92]} />
        {/* Arduino Nano no shield de bornes verdes */}
        <mesh position={[0, 6, -58]} material={mats.shield} castShadow>
          <boxGeometry args={[52, 6, 44]} />
        </mesh>
        <mesh position={[0, 10, -58]} material={mats.nano} castShadow>
          <boxGeometry args={[18, 2, 43]} />
        </mesh>
        {/* módulo HC-06 (recebe o GO do R3) */}
        <mesh position={[-42, 5, -20]} rotation={[0, 0.25, 0]} material={mats.nano} castShadow>
          <boxGeometry args={[16, 3, 37]} />
        </mesh>
        {/* ponte H L298N com dissipador */}
        <mesh position={[0, 5, 8]} material={mats.l298} castShadow>
          <boxGeometry args={[43, 4, 43]} />
        </mesh>
        <mesh position={[0, 17, 10]} material={mats.dark} castShadow>
          <boxGeometry args={[23, 20, 16]} />
        </mesh>
        {/* 2 motores amarelos (TT) no eixo traseiro */}
        {[-17, 17].map((x) => (
          <mesh key={x} position={[x, 12, 92]} material={mats.motor} castShadow>
            <boxGeometry args={[22, 19, 64]} />
          </mesh>
        ))}
        <mesh position={[0, wy, 104]} rotation={[0, 0, Math.PI / 2]} material={mats.dark} castShadow>
          <cylinderGeometry args={[2.5, 2.5, 106, 12]} />
        </mesh>
        {/* ===== 2º andar: capa sobre os 4 pinos, com o berço do case de pilhas ===== */}
        <group ref={floor2}>
          <group position={[0, ANDAR2, 2.7]} rotation={[0, 0, Math.PI]}>
            <mesh geometry={g.capa} material={mats.plate} rotation={[0, -Math.PI / 2, 0]} castShadow receiveShadow />
          </group>
          <mesh geometry={g.cradle} material={mats.dark} position={[0, ANDAR2, 2.7]} castShadow receiveShadow />
          <group ref={anchor('carro:capa', { target: 'carro', title: '2º andar (capa)', sub: 'berço do case de pilhas' })} position={[-45, ANDAR2, -70]} />
        </group>
      </group>
    </group>
  )
}


/**
 * Roda impressa do ID. Buzz: disco preto com 5 raios curvos (estilo turbina) e vãos vazados.
 * Geometria em mm; eixo da roda = X local.
 */
const R_WHEEL = 25 // roda preenche a caixa de roda, como no carrinho real
const W_WHEEL = 16
function useWheelGeometry() {
  return useMemo(() => {
    const ro = 18.5, ri = 15.6, rh = 4.2, sweep = 0.95
    const ring = new Shape()
    ring.absarc(0, 0, ro, 0, Math.PI * 2, false)
    const hole = new Shape()
    hole.absarc(0, 0, ri, 0, Math.PI * 2, true)
    ring.holes.push(hole)
    const shapes: Shape[] = [ring]
    const hubS = new Shape()
    hubS.absarc(0, 0, rh + 1.2, 0, Math.PI * 2, false)
    shapes.push(hubS)
    for (let k = 0; k < 5; k++) {
      const a0 = (k * 2 * Math.PI) / 5
      const N = 14
      const left: [number, number][] = []
      const right: [number, number][] = []
      for (let i = 0; i <= N; i++) {
        const t = i / N
        const r = rh + (ri + 0.8 - rh) * t
        const a = a0 + sweep * t * t
        const half = (1.6 + 4.2 * t) / r
        left.push([r * Math.cos(a - half), r * Math.sin(a - half)])
        right.push([r * Math.cos(a + half), r * Math.sin(a + half)])
      }
      const sp = new Shape()
      sp.moveTo(...left[0])
      for (const p of left.slice(1)) sp.lineTo(...p)
      for (const p of right.reverse()) sp.lineTo(...p)
      sp.closePath()
      shapes.push(sp)
    }
    const face = new ExtrudeGeometry(shapes, { depth: 2.2, bevelEnabled: true, bevelSize: 0.35, bevelThickness: 0.35, bevelSegments: 1, curveSegments: 40 })
    face.computeVertexNormals()
    return face
  }, [])
}
function Wheel({ tire, face, hub }: { tire: MeshStandardMaterial; face: MeshStandardMaterial; hub: MeshStandardMaterial }) {
  const geo = useWheelGeometry()
  return (
    <group>
      {/* pneu / aro externo */}
      <mesh rotation={[0, 0, Math.PI / 2]} material={tire} castShadow>
        <cylinderGeometry args={[R_WHEEL, R_WHEEL, W_WHEEL, 48, 1, true]} />
      </mesh>
      {/* fundo escuro que aparece pelos vãos */}
      <mesh rotation={[0, 0, Math.PI / 2]} material={hub}>
        <cylinderGeometry args={[R_WHEEL - 0.4, R_WHEEL - 0.4, W_WHEEL - 6, 48]} />
      </mesh>
      {/* face com os 5 raios curvos, dos dois lados */}
      {[1, -1].map((s) => (
        <mesh key={s} geometry={geo} material={face} position={[s * (W_WHEEL / 2 - 2.4), 0, 0]} rotation={[0, s > 0 ? Math.PI / 2 : -Math.PI / 2, 0]} scale={[R_WHEEL / 20, R_WHEEL / 20, 1]} castShadow />
      ))}
    </group>
  )
}

/** Peças móveis (baterias e carrocerias), redesenhadas a cada quadro a partir do estado vivo. */
export function MovingParts() {
  const ids = useSyncExternalStore(
    (cb) => world.subscribe(cb),
    () => objectKey(),
  )
  return (
    <group>
      {ids.split('|').filter(Boolean).map((id) => (
        <Part key={id} id={id} />
      ))}
    </group>
  )
}
function objectKey() {
  return [...world.objects.keys()].join('|')
}

function Part({ id }: { id: string }) {
  const g = usePartGeometries()
  const ref = useRef<Group>(null)
  const obj = world.objects.get(id) as WorldObject | undefined
  const kind = obj?.kind ?? 'battery'
  // Carroceria em 2 passadas: o lado de fora marca o stencil (número próprio desta carroceria)
  // e os "vidros" (paredes pretas) só aparecem onde a lataria de fora NÃO está, ou seja, nas janelas.
  const stencilRef = useMemo(() => 1 + ([...id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 250), [id])
  const mat = useMemo(() => {
    if (kind !== 'body') return new MeshStandardMaterial({ color: '#17181a', roughness: 0.55, transparent: true })
    // face de fora: só o lado da frente, senão o verso da parede oposta também marcaria o stencil
    const m = makeBodyMaterial(g.body.boundingBox?.max.y ?? 111, FrontSide)
    Object.assign(m, { stencilWrite: true, stencilRef, stencilFunc: AlwaysStencilFunc, stencilZPass: ReplaceStencilOp })
    return m
  }, [kind, g.body, stencilRef])
  const matIn = useMemo(() => (kind === 'body' ? makeBodyMaterial(g.body.boundingBox?.max.y ?? 111) : mat), [kind, g.body, mat])
  // pilhas verdes com pontas metálicas, como as do case real
  const cellMat = useMemo(() => new MeshStandardMaterial({ color: '#6cc04a', roughness: 0.35, metalness: 0.1, transparent: true }), [])
  const capMat = useMemo(() => new MeshStandardMaterial({ color: '#c9ccd1', roughness: 0.25, metalness: 0.85, transparent: true }), [])
  const lidMat = useMemo(() => new MeshStandardMaterial({ color: '#1c1f24', roughness: 0.55, metalness: 0.1, transparent: true }), [])
  const logoMat = useMemo(() => new MeshStandardMaterial({ color: '#e9edf1', roughness: 0.3, metalness: 0.35, transparent: true }), [])
  // vidros = parede preta fosca rente às janelas (como no carrinho real)
  const glassMat = useMemo(() => {
    const m = new MeshStandardMaterial({ color: '#0b0c0e', roughness: 0.85, metalness: 0, transparent: true })
    Object.assign(m, { stencilWrite: true, stencilRef, stencilFunc: NotEqualStencilFunc, stencilZPass: KeepStencilOp, stencilFail: KeepStencilOp, stencilZFail: KeepStencilOp })
    return m
  }, [stencilRef])
  const wellMat = useMemo(() => new MeshStandardMaterial({ color: '#0b0c0d', roughness: 0.9, transparent: true }), [])
  const bodyYaw = BANCADA.carroceriaYawOffset * D2R
  useFrame(() => {
    const o = world.objects.get(id)
    if (!o || !ref.current) return
    ref.current.position.copy(o.pos)
    ref.current.rotation.y = o.yaw
    // vista explodida do carro: case de pilhas sobe com o 2º andar, carroceria sobe mais
    const e = explodeFor('carro')
    if (o.slot === 'chassisBattery') ref.current.position.y += 0.09 * e
    if (o.slot === 'chassisBody') ref.current.position.y += 0.17 * e
    mat.opacity = o.opacity
    matIn.opacity = o.opacity
    cellMat.opacity = o.opacity
    capMat.opacity = o.opacity
    lidMat.opacity = o.opacity
    logoMat.opacity = o.opacity
    glassMat.opacity = o.opacity
    wellMat.opacity = o.opacity
    mat.depthWrite = o.opacity > 0.98
    matIn.depthWrite = mat.depthWrite
  })
  if (!obj) return null
  const onChassis = () => { const s = world.objects.get(id)?.slot; return s === 'chassisBattery' || s === 'chassisBody' }
  return (
    <group
      ref={ref}
      onClick={(ev) => { if (!onChassis()) return; ev.stopPropagation(); useTwin.getState().toggleExplode('carro') }}
    >
      {kind === 'body'
        ? <group ref={anchor(`carro:corpo:${id}`, { target: 'carro', title: 'Carroceria bicolor (PLA)', sub: 'branco / amarelo-limão', show: onChassis })} position={[0.06, 0.1, 0]} />
        : <group ref={anchor(`carro:pack:${id}`, { target: 'carro', title: 'Pack 6× AAA', sub: '9,00 V nominais', show: onChassis })} position={[0.04, 0.024, 0]} />}
      {kind === 'body' ? (
        <group scale={0.001} rotation={[0, bodyYaw, 0]}>
          <mesh geometry={g.bodyInner} material={matIn} renderOrder={1} receiveShadow />
          <mesh geometry={g.bodyOuter} material={mat} renderOrder={1} castShadow receiveShadow />
          {/* vidros fechados (desenhados depois da lataria por causa do stencil) */}
          <mesh geometry={g.bodyGlass} material={glassMat} renderOrder={2} />
          {/* caixas de roda pretas: escondem o assoalho e os componentes atrás da roda */}
          {[-102, 104].map((z) =>
            [-1, 1].map((sx) => (
              <mesh key={`${z}${sx}`} position={[sx * 44, 22, z]} material={wellMat}>
                <boxGeometry args={[2, 44, 60]} />
              </mesh>
            )),
          )}
          {[-102, 104].map((z) => (
            <mesh key={z} position={[0, 42, z]} material={wellMat}>
              <boxGeometry args={[90, 2, 60]} />
            </mesh>
          ))}
        </group>
      ) : (
        <group scale={0.001}>
          <mesh geometry={g.battery} material={mat} castShadow receiveShadow />
          {/* 6 pilhas deitadas dentro do case */}
          {Array.from({ length: 6 }, (_, i) => (
            <group key={i} position={[-28 + i * 11.2, 9.6, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <mesh material={cellMat} castShadow>
                <cylinderGeometry args={[5.2, 5.2, 58, 20]} />
              </mesh>
              {[-1, 1].map((s) => (
                <mesh key={s} position={[0, s * 30, 0]} material={capMat}>
                  <cylinderGeometry args={[s > 0 ? 2.2 : 5.0, 5.0, 2, 16]} />
                </mesh>
              ))}
            </group>
          ))}
          {/* tampa do case com o emblema VW (relevo recortado do CAD do dispositivo) */}
          <RoundedBox args={[74.7, 2.6, 79.5]} radius={1.2} smoothness={3} position={[0, 23.3, 0]} material={lidMat} castShadow receiveShadow />
          {g.vwlogo && <mesh geometry={g.vwlogo} material={logoMat} position={[0, 24.5, 0]} scale={[1.7, 0.6, 1.7]} castShadow />}
          {/* bornes das pilhas */}
          {[-1, 1].map((s) =>
            Array.from({ length: 6 }, (_, i) => (
              <mesh key={`${s}${i}`} position={[-28 + i * 11.2, 22.4, s * 33]} material={capMat}>
                <cylinderGeometry args={[2.2, 2.2, 1, 12]} />
              </mesh>
            )),
          )}
        </group>
      )}
    </group>
  )
}
