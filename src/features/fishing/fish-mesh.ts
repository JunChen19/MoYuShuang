import * as THREE from 'three'
import { fishOutlines } from './fish-outlines'
import type { Fish } from './model'

type Outline = (typeof fishOutlines)[string]
type Resources = {
  geometry: THREE.BufferGeometry
  material: THREE.MeshStandardMaterial
  texture: THREE.Texture
  members: Set<Instance>
  ready: boolean
}
type Instance = {
  key: string
  shared: Resources
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>
  invalidate?: () => void
}
const cache = new Map<string, Resources>()
const instances = new WeakMap<THREE.Group, Instance>()
const around = 40
const stride = around + 1
const angle = Array.from({ length: stride }, (_, step) => {
  const turn = 2 * Math.PI * (step % around) / around
  return { vertical: Math.cos(turn), side: Math.sin(turn) }
})

function mergeNormals(geometry: THREE.BufferGeometry, columns: number) {
  const normals = geometry.attributes.normal
  const left = new THREE.Vector3()
  const right = new THREE.Vector3()
  for (let index = 0; index < columns; index++) {
    const begin = index * stride
    const end = begin + around
    left.fromBufferAttribute(normals, begin).add(right.fromBufferAttribute(normals, end)).normalize()
    normals.setXYZ(begin, left.x, left.y, left.z)
    normals.setXYZ(end, left.x, left.y, left.z)
  }
}

function makeGeometry(outline: Outline) {
  const length = outline.sections.length
  const height = 1 / outline.aspect
  const geometry = new THREE.BufferGeometry()
  const positions: number[] = []
  const uv: number[] = []
  const index: number[] = []
  const shiftSin: number[] = []
  const shiftCos: number[] = []

  outline.sections.forEach(([top, bottom, centerLine, halfDepth, halfBodyHeight], column) => {
    const x = column / (length - 1)
    const center = THREE.MathUtils.clamp(centerLine, top, bottom)
    const bodyHeight = Math.max(halfBodyHeight, .005)
    const thinFin = Math.min(.0025, halfDepth * .25)
    const tail = THREE.MathUtils.smoothstep(.78 - x, 0, .78)
    const amplitude = .13 * tail * tail
    const lag = (1 - x) * 2.95
    const swaySin = amplitude * Math.cos(lag)
    const swayCos = amplitude * Math.sin(lag)
    for (const { vertical, side } of angle) {
      const y = center - vertical * (vertical >= 0 ? center - top : bottom - center)
      const body = Math.sqrt(Math.max(0, 1 - ((y - center) / bodyHeight) ** 2))
      const depth = side * (thinFin + (halfDepth - thinFin) * body)

      positions.push(x - .55, (.5 - y) * height, depth)
      uv.push(x, 1 - y)
      shiftSin.push(0, 0, swaySin)
      shiftCos.push(0, 0, swayCos)
    }

    if (column > 0) {
      for (let step = 0; step < around; step++) {
        const previous = (column - 1) * stride + step
        const current = column * stride + step
        index.push(previous, previous + 1, current, current, previous + 1, current + 1)
      }
    }
  })

  // Close the head and tail cross-sections, leaving the cutout to remove any fork gaps.
  for (const column of [0, length - 1]) {
    const x = column / (length - 1)
    const ring = column * stride
    const center = outline.sections[column][2]
    const cap = positions.length / 3
    positions.push(x - .55, (.5 - center) * height, 0)
    uv.push(x, 1 - center)
    shiftSin.push(0, 0, shiftSin[ring * 3 + 2])
    shiftCos.push(0, 0, shiftCos[ring * 3 + 2])
    for (let step = 0; step < around; step++) {
      const edge = ring + step
      if (column === 0) index.push(cap, edge + 1, edge)
      else index.push(cap, edge, edge + 1)
    }
  }

  geometry.setIndex(index)
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  geometry.computeVertexNormals()
  mergeNormals(geometry, length)
  const restNormals = geometry.attributes.normal
  geometry.morphTargetsRelative = true
  geometry.morphAttributes.position = [shiftSin, shiftCos].map(delta => new THREE.Float32BufferAttribute(delta, 3))
  geometry.morphAttributes.normal = [shiftSin, shiftCos].map(delta => {
    const bent = new THREE.BufferGeometry()
    bent.setAttribute('position', new THREE.Float32BufferAttribute(positions.map((value, i) => value + delta[i]), 3))
    bent.setIndex(geometry.index)
    bent.computeVertexNormals()
    mergeNormals(bent, length)
    const normal = bent.attributes.normal.array.map((value, i) => value - restNormals.array[i])
    return new THREE.Float32BufferAttribute(normal, 3)
  })
  return geometry
}

function load(fish: Fish, outline: Outline): Resources {
  const members = new Set<Instance>()
  const material = new THREE.MeshStandardMaterial({
    color: new THREE.Color(fish.color),
    alphaTest: .38,
    alphaToCoverage: true,
    roughness: .91,
    metalness: 0,
  })
  const url = `${import.meta.env.BASE_URL}fishing/species/${fish.id}.webp`
  const texture = new THREE.TextureLoader().load(url, () => {
    if (!members.size) return
    material.color.set(0xffffff)
    material.map = texture
    material.needsUpdate = true
    updateMembers()
  }, undefined, () => {
    // The shaped mesh remains usable when an individual photo fails to load.
    if (members.size) updateMembers()
  })

  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 2
  const resource = { geometry: makeGeometry(outline), material, texture, members, ready: false }
  function updateMembers() {
    resource.ready = true
    for (const { mesh, invalidate } of members) {
      mesh.visible = true
      invalidate?.()
    }
  }
  return resource
}

/** Fish faces +X, with the matching side photograph projected onto each of its curved flanks. */
export function createFishModel(fish: Fish, invalidate?: () => void): THREE.Group {
  const group = new THREE.Group()
  group.name = fish.id
  const outline = fishOutlines[fish.id]
  if (!outline) return group
  let shared = cache.get(fish.id)
  if (!shared) {
    shared = load(fish, outline)
    cache.set(fish.id, shared)
  }
  const mesh = new THREE.Mesh(shared.geometry, shared.material)
  mesh.visible = shared.ready
  group.add(mesh)
  const instance = { key: fish.id, shared, mesh, invalidate }
  instances.set(group, instance)
  shared.members.add(instance)
  return group
}

/** Phase in radians. One instance can swim independently of others sharing the same geometry. */
export function animateFishModel(group: THREE.Group, phase: number) {
  const weights = instances.get(group)?.mesh.morphTargetInfluences
  if (!weights) return
  weights[0] = Math.sin(phase)
  weights[1] = Math.cos(phase)
}

export function disposeFishModel(group: THREE.Group) {
  group.removeFromParent()
  const instance = instances.get(group)
  if (!instance) return
  group.clear()
  instances.delete(group)
  const { shared } = instance
  shared.members.delete(instance)
  if (shared.members.size) return
  cache.delete(instance.key)
  shared.geometry.dispose()
  shared.material.dispose()
  shared.texture.dispose()
}
