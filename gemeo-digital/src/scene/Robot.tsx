import { useMemo, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { Group, MeshStandardMaterial, Mesh, MathUtils } from 'three'
import { robotConfig, type RobotId } from '../config/bancada.config'
import { ARM, mountYaw, servoToDelta } from '../sim/kinematics'
import { world } from '../sim/world'
import { useTwin } from '../store/useTwin'
import { useArmGeometries } from './useModels'
import { STATE_COLORS } from '../hmi/labels'
import { anchor, explodeFor } from './explode'

/** Furos de medição do dispositivo (mm, em volta do LED): (±7,6; ±5,7) e (±15,3; 0) → cm no cabeçote. */
const PROBE_PINS: [number, number][] = [[-0.57, -0.765], [-0.57, 0.765], [0.57, -0.765], [0.57, 0.765], [0, -1.53], [0, 1.53]]

const ORANGE = '#f0661c'
const mats = {
  orange: new MeshStandardMaterial({ color: ORANGE, roughness: 0.55, metalness: 0.05, flatShading: true }),
  black: new MeshStandardMaterial({ color: '#1c1d20', roughness: 0.7, flatShading: true }),
  servo: new MeshStandardMaterial({ color: '#1f2c4a', roughness: 0.5, flatShading: true }),
  grey: new MeshStandardMaterial({ color: '#4a4f57', roughness: 0.5, metalness: 0.3, flatShading: true }),
  brass: new MeshStandardMaterial({ color: '#b98a2e', roughness: 0.35, metalness: 0.7, flatShading: true }),
}
function matFor(group: string, ci: number) {
  // cores do CAD -> cores da peça impressa: base preta, corpo laranja, servos escuros
  if (group === 'fixed') return mats.black
  if (ci === 0 || ci === 2 || ci === 5) return mats.orange
  if (ci === 1) return mats.black
  if (ci === 4) return mats.brass
  return mats.servo
}

function Parts({ geos, group }: { geos: ReturnType<typeof useArmGeometries>; group: string }) {
  return (
    <>
      {(geos[group] ?? []).map((g, i) => (
        <mesh key={i} geometry={g.geo} material={matFor(group, g.color)} castShadow receiveShadow />
      ))}
    </>
  )
}

const v = (p: { x: number; y: number; z: number }) => [p.x, p.y, p.z] as [number, number, number]
const sub = (a: typeof ARM.base, b: typeof ARM.base) => v(a.clone().sub(b))
const neg = (a: typeof ARM.base) => v(a.clone().multiplyScalar(-1))

export function Robot({ id }: { id: RobotId }) {
  const geos = useArmGeometries()
  const cfg = robotConfig(id)
  const base = useRef<Group>(null)
  const shoulder = useRef<Group>(null)
  const elbow = useRef<Group>(null)
  const pitch = useRef<Group>(null)
  const roll = useRef<Group>(null)
  const fingerA = useRef<Group>(null)
  const fingerB = useRef<Group>(null)
  const glow = useRef<Mesh>(null)
  const yaw = useMemo(() => mountYaw(id), [id])
  const robotState = useTwin((s) => s.robots[id].state)
  const selected = useTwin((s) => s.ui.selected === id)

  useFrame(() => {
    const r = world.robots[id]
    const d = servoToDelta(id, r.servos)
    base.current!.rotation.y = d[0]
    shoulder.current!.rotation.z = -d[1]
    elbow.current!.rotation.z = -d[2]
    pitch.current!.rotation.z = -d[3]
    roll.current!.rotation.x = d[4]
    // vista explodida: cada eixo se afasta do anterior (cm do CAD), sem mudar os ângulos ao vivo
    const e = explodeFor(id)
    base.current!.position.set(ARM.base.x, ARM.base.y + 2.2 * e, ARM.base.z)
    shoulder.current!.position.set(ARM.shoulder.x - ARM.base.x, ARM.shoulder.y - ARM.base.y + 3 * e, ARM.shoulder.z - ARM.base.z)
    elbow.current!.position.set(ARM.elbow.x - ARM.shoulder.x, ARM.elbow.y - ARM.shoulder.y + 3 * e, ARM.elbow.z - ARM.shoulder.z)
    pitch.current!.position.set(ARM.wrist.x - ARM.elbow.x, ARM.wrist.y - ARM.elbow.y + 3 * e, ARM.wrist.z - ARM.elbow.z)
    roll.current!.position.set(-3.5 * e, 0, 0)
    if (fingerA.current && fingerB.current) {
      const k = MathUtils.clamp((r.servos[5] - 40) / (125 - 40), 0, 1)
      const half = MathUtils.lerp(4.9, 3.99, k) // fechada: dedos encostam nas laterais do case (74,7 mm)
      fingerA.current.position.z = half
      fingerB.current.position.z = -half
    }
    if (glow.current) {
      const m = glow.current.material as MeshStandardMaterial
      m.emissiveIntensity = MathUtils.lerp(m.emissiveIntensity, r.magnet ? 2.4 : 0, 0.25)
    }
  })

  const tipLocal = sub(ARM.tip, ARM.wrist)
  const onClick = (e: { stopPropagation: () => void }) => {
    e.stopPropagation()
    useTwin.getState().toggleExplode(id)
  }
  const n = id.slice(1)
  const tool = cfg.ferramenta === 'sensores' ? 'Pente de contatos (6 pontas)' : cfg.ferramenta === 'garra' ? 'Garra paralela (PLA)' : 'Eletroímã + módulo relé'

  return (
    <group position={[cfg.pos[0] / 1000, 0, cfg.pos[1] / 1000]} rotation={[0, yaw, 0]} onClick={onClick} userData={{ vrTarget: id }}>
      {/* anel de seleção / estado na mesa */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.0012, 0]}>
        <ringGeometry args={[0.094, selected ? 0.104 : 0.099, 64]} />
        <meshBasicMaterial color={selected ? '#7fb2e5' : STATE_COLORS[robotState]} transparent opacity={selected ? 0.95 : 0.6} />
      </mesh>
      {/* etiqueta do controlador, ao pé do robô */}
      <group ref={anchor(`${id}:ctrl`, { target: id, title: `Arduino Uno R3 (A${n})`, sub: 'controlador do robô' })} position={[0.075, 0.01, 0.04]} />
      <group scale={ARM.scale}>
        <group position={[-ARM.base.x, -ARM.bottomY, -ARM.base.z]}>
          <Parts geos={geos} group="fixed" />
          <group ref={base} position={v(ARM.base)}>
            <group ref={anchor(`${id}:base`, { target: id, title: 'Servo MG995', sub: 'eixo 1 · base' })} />
            <group position={neg(ARM.base)}>
              <Parts geos={geos} group="base" />
            </group>
            <group ref={shoulder} position={sub(ARM.shoulder, ARM.base)}>
              <group ref={anchor(`${id}:shoulder`, { target: id, title: 'Servo MG995', sub: 'eixo 2 · ombro' })} />
              <group position={neg(ARM.shoulder)}>
                <Parts geos={geos} group="shoulder" />
              </group>
              <group ref={elbow} position={sub(ARM.elbow, ARM.shoulder)}>
                <group ref={anchor(`${id}:elbow`, { target: id, title: 'Servo MG995', sub: 'eixo 3 · cotovelo' })} />
                <group position={neg(ARM.elbow)}>
                  <Parts geos={geos} group="elbow" />
                </group>
                <group ref={pitch} position={sub(ARM.wrist, ARM.elbow)}>
                  <group ref={anchor(`${id}:pitch`, { target: id, title: 'Micro-servo MG90S', sub: 'eixo 4 · punho' })} />
                  {/* o suporte do punho fica no plano do braço; só a ferramenta gira (servo de giro na ponta) */}
                  <group position={neg(ARM.wrist)}>
                    <Parts geos={geos} group="wrist" />
                  </group>
                  <group ref={roll}>
                    <group ref={anchor(`${id}:tool`, { target: id, title: tool, sub: cfg.ferramenta === 'garra' ? 'eixo 5 · MG90S na garra' : 'ponta do robô' })} position={tipLocal} />
                    {cfg.ferramenta === 'sensores' ? (
                      /* cabeçote com as 6 pontas de prova (divisores de tensão) */
                      <group position={tipLocal}>
                        <mesh position={[0.2, 0, 0]} material={mats.black}>
                          <boxGeometry args={[0.6, 2.0, 4.0]} />
                        </mesh>
                        {/* 6 pontas no mesmo desenho dos 6 furos em volta do LED do dispositivo (cm) */}
                        {PROBE_PINS.map(([y, z], k) => (
                          <mesh key={k} position={[-0.75, y, z]} rotation={[0, 0, Math.PI / 2]}>
                            <cylinderGeometry args={[0.13, 0.13, 1.3, 8]} />
                            <meshStandardMaterial color="#c9a227" metalness={0.8} roughness={0.25} />
                          </mesh>
                        ))}
                        <mesh ref={glow} position={[0.55, 0, 0]}>
                          <sphereGeometry args={[0.35, 12, 8]} />
                          <meshStandardMaterial color="#1b3b4d" emissive="#4ad1ff" emissiveIntensity={0} />
                        </mesh>
                      </group>
                    ) : (
                      /* face do eletroímã */
                      <mesh ref={glow} position={tipLocal} rotation={[0, 0, Math.PI / 2]}>
                        <cylinderGeometry args={[1.05, 1.05, 0.25, 24]} />
                        <meshStandardMaterial color="#5a4a3a" emissive="#ff6a2a" emissiveIntensity={0} roughness={0.4} metalness={0.6} />
                      </mesh>
                    )}
                    {cfg.ferramenta === 'garra' && (
                      <group position={tipLocal}>
                        <group ref={fingerA}>
                          <mesh position={[-1.4, 0, 0]} castShadow material={mats.orange}>
                            <boxGeometry args={[3.4, 2.2, 0.5]} />
                          </mesh>
                        </group>
                        <group ref={fingerB}>
                          <mesh position={[-1.4, 0, 0]} castShadow material={mats.orange}>
                            <boxGeometry args={[3.4, 2.2, 0.5]} />
                          </mesh>
                        </group>
                        <mesh position={[0.4, 0, 0]} material={mats.black}>
                          <boxGeometry args={[0.8, 2.4, 10.4]} />
                        </mesh>
                        {/* servo de giro do punho: liga o suporte à garra no eixo da ferramenta */}
                        <mesh position={[1.45, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={mats.black} castShadow>
                          <cylinderGeometry args={[1.25, 1.25, 1.3, 28]} />
                        </mesh>
                        <mesh position={[2.6, 0, 0]} material={mats.black} castShadow>
                          <boxGeometry args={[1.2, 2.3, 4.0]} />
                        </mesh>
                      </group>
                    )}
                  </group>
                </group>
              </group>
            </group>
          </group>
        </group>
      </group>
    </group>
  )
}
