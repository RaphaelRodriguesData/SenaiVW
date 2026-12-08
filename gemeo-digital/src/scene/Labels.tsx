/** Etiquetas dos robôs: uma camada HTML sobre o canvas, posicionada a cada quadro pela câmera. */
import { useFrame, useThree } from '@react-three/fiber'
import { Vector3 } from 'three'
import { ROBOT_IDS, robotConfig, type RobotId } from '../config/bancada.config'
import { useTwin } from '../store/useTwin'
import { ROBOT_STATE_LABEL, STATE_COLORS } from '../hmi/labels'

const nodes: Partial<Record<RobotId, HTMLElement | null>> = {}
const v = new Vector3()

export function LabelProjector() {
  const { camera, size } = useThree()
  useFrame(() => {
    for (const id of ROBOT_IDS) {
      const el = nodes[id]
      if (!el) continue
      const [x, z] = robotConfig(id).pos
      v.set(x / 1000, 0.37, z / 1000).project(camera)
      const behind = v.z > 1
      el.style.transform = `translate(-50%, -50%) translate(${((v.x + 1) / 2) * size.width}px, ${((1 - v.y) / 2) * size.height}px)`
      el.style.visibility = behind ? 'hidden' : 'visible'
    }
  })
  return null
}

function Tag({ id }: { id: RobotId }) {
  const state = useTwin((s) => s.robots[id].state)
  const task = useTwin((s) => s.robots[id].task)
  const selected = useTwin((s) => s.ui.selected === id)
  return (
    <button
      ref={(el) => { nodes[id] = el }}
      className={`robot-tag ${selected ? 'is-selected' : ''}`}
      onClick={() => {
        const s = useTwin.getState()
        s.set({ ui: { ...s.ui, selected: s.ui.selected === id ? null : id } })
      }}
    >
      <i style={{ background: STATE_COLORS[state] }} />
      <b>{id}</b>
      <span>{state === 'IDLE' || state === 'WORKING' || state === 'MOVING' ? task : ROBOT_STATE_LABEL[state]}</span>
    </button>
  )
}

export function LabelLayer() {
  return (
    <div className="label-layer" aria-hidden={false}>
      {ROBOT_IDS.map((id) => <Tag key={id} id={id} />)}
    </div>
  )
}
