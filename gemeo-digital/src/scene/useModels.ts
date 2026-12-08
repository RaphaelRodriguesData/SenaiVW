import { use, useMemo } from 'react'
import { BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, type Side } from 'three'
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import { Float32BufferAttribute, Vector3 } from 'three'

const base = import.meta.env.BASE_URL
export const ARM_URL = `${base}models/arm.glb.txt`
export const PARTS_URL = `${base}models/parts.glb.txt`

/**
 * Os modelos vão como GLB em base64 (.txt): funciona em qualquer hospedagem estática,
 * inclusive as que bloqueiam .glb ou requisições a data: URIs.
 */
const cache = new Map<string, Promise<GLTF>>()

/** Versão offline (um único .html): os modelos vão embutidos no próprio arquivo, sem fetch. */
async function readModel(url: string): Promise<string> {
  if (import.meta.env.MODE === 'single' || import.meta.env.MODE === 'vr' || import.meta.env.MODE === 'vrexp') {
    const m = url.includes('arm')
      ? await import('../../public/models/arm.glb.txt?raw')
      : await import('../../public/models/parts.glb.txt?raw')
    return m.default
  }
  const r = await fetch(url)
  if (!r.ok) throw new Error(`Modelo não encontrado: ${url} (HTTP ${r.status})`)
  return r.text()
}

function loadModel(url: string) {
  let p = cache.get(url)
  if (!p) {
    p = readModel(url)
      .then((txt) => {
        const bin = atob(txt.trim())
        const bytes = new Uint8Array(bin.length)
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
        return new GLTFLoader().parseAsync(bytes.buffer, '')
      })
    cache.set(url, p)
  }
  return p
}
loadModel(ARM_URL)
loadModel(PARTS_URL)
const useGLTF = (url: string) => use(loadModel(url))

/** Geometrias do braço por grupo/cor: { base: [{geo, color}], ... } */
export function useArmGeometries() {
  const { scene } = useGLTF(ARM_URL)
  return useMemo(() => {
    const groups: Record<string, { geo: BufferGeometry; color: number }[]> = {}
    scene.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      const [gid, ci] = m.name.split('_')
      let geo = m.geometry.clone()
      geo.applyMatrix4(m.matrixWorld)
      geo.deleteAttribute('normal')
      geo = toCreasedNormals(geo, Math.PI / 6)
      ;(groups[gid] ??= []).push({ geo, color: Number(ci) })
    })
    return groups
  }, [scene])
}

/** Ângulo de vinco por peça: faces planas ficam planas e curvas ficam lisas (sem "serrilhado"). */
const CREASE: Record<string, number> = { body: 38, device: 30, cradle: 30, battery: 30, baseplate: 30, rack: 30, magazine: 30 }

/** Peças da bancada (mm, Y para cima, base em Y=0). */
export function usePartGeometries() {
  const { scene } = useGLTF(PARTS_URL)
  return useMemo(() => {
    const out: Record<string, BufferGeometry> = {}
    scene.traverse((o) => {
      const m = o as Mesh
      if (!m.isMesh) return
      let geo = m.geometry.clone()
      geo.applyMatrix4(m.matrixWorld)
      geo.deleteAttribute('normal')
      geo = toCreasedNormals(geo, (CREASE[m.name] ?? 30) * Math.PI / 180)
      geo.computeBoundingBox()
      out[m.name] = geo
    })
    if (out.body) {
      out.bodyGlass = cabinGlass(out.body)
      const [outer, inner] = splitShell(out.body)
      out.bodyOuter = outer
      out.bodyInner = inner
    }
    return out
  }, [scene])
}

/**
 * A carroceria é uma casca com espessura: separa a face de FORA (normal apontando para longe do
 * centro do carro) da face de DENTRO. Só a de fora marca o stencil dos vidros.
 */
function splitShell(body: BufferGeometry): [BufferGeometry, BufferGeometry] {
  const pos = body.getAttribute('position')
  const nor = body.getAttribute('normal')
  const bb = body.boundingBox!
  const c = new Vector3((bb.min.x + bb.max.x) / 2, bb.max.y * 0.45, (bb.min.z + bb.max.z) / 2)
  const sz = new Vector3(bb.max.x - bb.min.x, bb.max.y, bb.max.z - bb.min.z)
  const o: number[] = [], on: number[] = [], i: number[] = [], inn: number[] = []
  for (let t = 0; t < pos.count; t += 3) {
    // cosseno entre a normal e a direção "para fora" (elipsoide do carro); bordas de janela ficam de fora
    let dot = 0
    for (let k = 0; k < 3; k++) {
      const v = t + k
      const dx = (pos.getX(v) - c.x) / sz.x, dy = (pos.getY(v) - c.y) / sz.y, dz = (pos.getZ(v) - c.z) / sz.z
      const len = Math.hypot(dx, dy, dz) || 1
      dot += (nor.getX(v) * dx + nor.getY(v) * dy + nor.getZ(v) * dz) / len
    }
    const [P, N] = dot / 3 > 0.35 ? [o, on] : [i, inn]
    for (let k = 0; k < 3; k++) {
      const v = t + k
      P.push(pos.getX(v), pos.getY(v), pos.getZ(v))
      N.push(nor.getX(v), nor.getY(v), nor.getZ(v))
    }
  }
  const mk = (p: number[], n: number[]) => {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(p, 3))
    g.setAttribute('normal', new Float32BufferAttribute(n, 3))
    g.computeBoundingBox()
    return g
  }
  return [mk(o, on), mk(i, inn)]
}

/**
 * "Vidros fechados": casca convexa da cabine (acima da linha de cintura), um pouco menor que a
 * carroceria. Pelas janelas abertas do CAD aparece esse volume escuro e brilhante, como vidro fumê.
 */
function cabinGlass(body: BufferGeometry) {
  // Fatias de 8 mm ao longo do comprimento: cada fatia vira um sólido convexo um pouco menor que a
  // seção da carroceria. Assim o "vidro" acompanha o afinamento da frente e não vaza pela lataria.
  const pos = body.getAttribute('position')
  const bb = body.boundingBox!
  const H = bb.max.y
  const cx = (bb.min.x + bb.max.x) / 2
  const SL = 8
  const n = Math.ceil((bb.max.z - bb.min.z) / SL)
  const slabs: Vector3[][] = Array.from({ length: n }, () => [])
  for (let i = 0; i < pos.count; i += 2) {
    const y = pos.getY(i)
    if (y < 0.58 * H) continue // abaixo disso é lataria (logo, faróis), não vidro
    const zr = pos.getZ(i)
    const cz = (bb.min.z + bb.max.z) / 2
    const z = zr - Math.sign(zr - cz) * 3 // recua 3 mm do para-brisa e do vidro traseiro
    const k = Math.min(n - 1, Math.floor((z - bb.min.z) / SL))
    const dx = pos.getX(i) - cx
    const p = new Vector3(cx + Math.sign(dx) * Math.max(Math.abs(dx) - 3.5, 0), Math.min(y, H - 3), z)
    slabs[k].push(p)
    // a fatia vizinha também recebe o ponto, para as fatias se sobreporem sem frestas
    if (k + 1 < n && (z - bb.min.z) / SL - k > 0.85) slabs[k + 1].push(p)
  }
  const parts: BufferGeometry[] = []
  for (let k = 1; k < n - 1; k++) {
    if (slabs[k].length < 12) continue
    try {
      const g = new ConvexGeometry(slabs[k])
      g.deleteAttribute('uv')
      parts.push(g)
    } catch { /* fatia degenerada */ }
  }
  const g = mergeGeometries(parts.map((p) => p.toNonIndexed()), false)!
  g.computeVertexNormals()
  return g
}

/**
 * Pintura bicolor do ID. Buzz calculada por pixel (não por vértice), então a linha entre o
 * verde-limão e o branco fica reta e nítida. Vidros escuros pelas normais da cabine.
 */
export function makeBodyMaterial(height: number, side: Side = DoubleSide) {
  const mat = new MeshStandardMaterial({ roughness: 0.38, metalness: 0.05, transparent: true, side })
  const lime = new Color('#d4ef1f').convertSRGBToLinear()
  const white = new Color('#f3f3ef').convertSRGBToLinear()
  const belt = new Color('#1d1f22').convertSRGBToLinear()
  const glass = new Color('#22282e').convertSRGBToLinear()
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, {
      uH: { value: height }, uLime: { value: lime }, uWhite: { value: white }, uBelt: { value: belt }, uGlass: { value: glass },
    })
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocP;\nvarying vec3 vLocN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocP = position;\nvLocN = normal;')
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLocP;\nvarying vec3 vLocN;\nuniform float uH;\nuniform vec3 uLime, uWhite, uBelt, uGlass;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float yy = vLocP.y / uH;
        float aa = fwidth(yy) * 1.2;
        vec3 paint = mix(uLime, uBelt, smoothstep(0.455 - aa, 0.455 + aa, yy));
        paint = mix(paint, uWhite, smoothstep(0.47 - aa, 0.47 + aa, yy));
        diffuseColor.rgb = paint;`)
  }
  return mat
}
