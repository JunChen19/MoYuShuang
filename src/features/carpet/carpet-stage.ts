import * as THREE from 'three'
import { GRID_HEIGHT, GRID_WIDTH, TOOL_RADIUS, type CarpetState, type Tool } from './model'
import { drawPattern } from './patterns'

export type SurfacePoint = { x: number; y: number }
export function onCarpet(point: SurfacePoint | null): point is SurfacePoint {
  return point !== null && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1
}
const rugWidth = 3.65
const rugLength = 4.4
const pileHeight = .127
const textureWidth = 512
const textureHeight = 624

const toolPalette: Record<Tool, number> = {
  vacuum: 0xb13c23, foam: 0xf4bf58, brush: 0xba7a36, extract: 0x22796e, dry: 0x2b4e62,
}

function canvas(width: number, height: number) {
  const element = document.createElement('canvas')
  element.width = width
  element.height = height
  return element
}

function context(element: HTMLCanvasElement) {
  const result = element.getContext('2d')
  if (!result) throw new Error('Canvas 2D is unavailable')
  return result
}

function grain(seed: number) {
  return ((Math.imul(seed ^ (seed >>> 13), 1597334677) >>> 0) % 65521) / 65521
}

type Rectangle = { left: number; top: number; right: number; bottom: number }
const cellWidth = textureWidth / GRID_WIDTH
const cellHeight = textureHeight / GRID_HEIGHT
// A changed grid cell can affect adjacent pixels through texture smoothing or bubble halos.
const paintMargin = 10
const cellArtwork = Array.from({ length: GRID_WIDTH * GRID_HEIGHT }, (_, i) => ({
  variation: grain(i * 397),
  noise: grain(i * 73 + 11),
  x: (i % GRID_WIDTH + grain(i * 11 + 1)) * cellWidth,
  y: (Math.floor(i / GRID_WIDTH) + grain(i * 173 + 3)) * cellHeight,
}))

export function createCarpetTexture() {
  const pattern = canvas(textureWidth, textureHeight)
  const surface = canvas(textureWidth, textureHeight)
  const wash = canvas(GRID_WIDTH, GRID_HEIGHT)
  const bubbles = canvas(GRID_WIDTH, GRID_HEIGHT)
  const paint = context(surface)
  const washLayer = context(wash)
  const bubbleLayer = context(bubbles)
  const washPixels = washLayer.createImageData(GRID_WIDTH, GRID_HEIGHT)
  const bubblePixels = bubbleLayer.createImageData(GRID_WIDTH, GRID_HEIGHT)
  let previous: CarpetState | undefined
  let pending: Rectangle | undefined

  function paintState(value: CarpetState) {
    if (value === previous) return
    const newPattern = value.patternId !== previous?.patternId
    if (newPattern) drawPattern(pattern, value.patternId)

    let minX = GRID_WIDTH
    let minY = GRID_HEIGHT
    let maxX = -1
    let maxY = -1
    for (let index = 0; index < value.dirt.length; index++) {
      const dust = value.dirt[index]
      const moisture = value.wet[index]
      const coverage = value.foam[index]
      const sameWash = !newPattern && dust === previous?.dirt[index] && moisture === previous?.wet[index]
      const sameFoam = !newPattern && coverage === previous?.foam[index]
      if (sameWash && sameFoam && value.debris[index] === previous?.debris[index]) continue
      const offset = index * 4
      if (!sameWash) {
        const { variation } = cellArtwork[index]
        const data = washPixels.data
        data[offset] = 36 + variation * 27 - moisture * 12
        data[offset + 1] = 26 + variation * 18 - moisture * 2
        data[offset + 2] = 21 + variation * 13 + moisture * 17
        data[offset + 3] = Math.min(246, (1 - Math.exp(-dust * 5.3)) * 258 + moisture * 74)
      }
      if (!sameFoam) {
        const data = bubblePixels.data
        data[offset] = 245
        data[offset + 1] = 239
        data[offset + 2] = 220
        data[offset + 3] = coverage * 161
      }
      const x = index % GRID_WIDTH
      const y = Math.floor(index / GRID_WIDTH)
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
    previous = value
    if (maxX < 0) return

    const changedWidth = maxX - minX + 1
    const changedHeight = maxY - minY + 1
    washLayer.putImageData(washPixels, 0, 0, minX, minY, changedWidth, changedHeight)
    bubbleLayer.putImageData(bubblePixels, 0, 0, minX, minY, changedWidth, changedHeight)
    const dirty = {
      left: Math.max(0, Math.floor(minX * cellWidth) - paintMargin),
      top: Math.max(0, Math.floor(minY * cellHeight) - paintMargin),
      right: Math.min(textureWidth, Math.ceil((maxX + 1) * cellWidth) + paintMargin),
      bottom: Math.min(textureHeight, Math.ceil((maxY + 1) * cellHeight) + paintMargin),
    }
    paint.save()
    paint.beginPath()
    paint.rect(dirty.left, dirty.top, dirty.right - dirty.left, dirty.bottom - dirty.top)
    paint.clip()
    paint.drawImage(pattern, 0, 0)
    paint.drawImage(wash, 0, 0, textureWidth, textureHeight)
    paint.drawImage(bubbles, 0, 0, textureWidth, textureHeight)

    const startX = Math.max(0, Math.floor((dirty.left - paintMargin) / cellWidth))
    const endX = Math.min(GRID_WIDTH, Math.ceil((dirty.right + paintMargin) / cellWidth))
    const startY = Math.max(0, Math.floor((dirty.top - paintMargin) / cellHeight))
    const endY = Math.min(GRID_HEIGHT, Math.ceil((dirty.bottom + paintMargin) / cellHeight))
    for (let row = startY; row < endY; row++) {
      for (let column = startX; column < endX; column++) {
        const index = row * GRID_WIDTH + column
        const coverage = value.foam[index]
        const debris = value.debris[index]
        const wetness = value.wet[index]
        const { x, y, noise } = cellArtwork[index]
        if (debris > .08) {
          const width = .85 + debris * 3.6
          paint.fillStyle = `rgba(50, 31, 18, ${debris * .88})`
          paint.fillRect(x - width / 2, y, width + noise * 3, width)
          paint.fillStyle = `rgba(223, 177, 122, ${debris * .78})`
          paint.fillRect(x - width / 2, y, width, .85)
        }
        if (wetness > .12 && noise > .72) {
          paint.fillStyle = `rgba(196, 234, 226, ${wetness * .28})`
          paint.fillRect(x, y, wetness * 3 + 1, 1)
        }
        if (coverage > .025) {
          const radius = (1.7 + noise * 4.5) * Math.sqrt(coverage)
          paint.beginPath()
          paint.ellipse(x, y, radius * 1.13, radius * .79, noise * Math.PI, 0, Math.PI * 2)
          paint.fillStyle = `rgba(255, 253, 235, ${Math.min(.93, coverage * 1.72)})`
          paint.fill()
          paint.fillStyle = `rgba(255, 255, 250, ${coverage * .95})`
          paint.fillRect(x - radius * .42, y - radius * .45, 1.3, 1)
        }
      }
    }
    paint.restore()
    pending = pending ? {
      left: Math.min(pending.left, dirty.left), top: Math.min(pending.top, dirty.top),
      right: Math.max(pending.right, dirty.right), bottom: Math.max(pending.bottom, dirty.bottom),
    } : dirty
  }

  function takeDirty() {
    const dirty = pending
    pending = undefined
    return dirty
  }

  return { surface, paintState, takeDirty }
}

function fiberTexture() {
  const material = canvas(512, 512)
  const paint = context(material)
  const image = paint.createImageData(512, 512)
  for (let y = 0; y < 512; y++) {
    for (let x = 0; x < 512; x++) {
      const index = y * 512 + x
      const thread = Math.sin(x * Math.PI / 2 + Math.sin(y * .8) * .74)
      const cross = Math.sin(y * Math.PI / 3)
      const tone = 123 + thread * 33 + cross * 16 + grain(index) * 76
      const offset = index * 4
      image.data[offset] = tone
      image.data[offset + 1] = tone
      image.data[offset + 2] = tone
      image.data[offset + 3] = 255
    }
  }
  paint.putImageData(image, 0, 0)
  const texture = new THREE.CanvasTexture(material)
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(2, 2.4)
  return texture
}

function floorTexture() {
  const element = canvas(1024, 1024)
  const paint = context(element)
  for (let board = 0; board < 26; board++) {
    const top = board * 40
    const strength = grain(board * 47 + 3)
    paint.fillStyle = `hsl(33 28% ${61 + strength * 19}%)`
    paint.fillRect(0, top, element.width, 40)
    paint.fillStyle = 'rgba(61, 41, 24, .22)'
    paint.fillRect(0, top, element.width, 1)
    for (let line = 0; line < 24; line++) {
      const y = top + line * 1.54 + 2
      const twist = grain(board * 50 + line * 7 + 5)
      paint.strokeStyle = `rgba(82, 58, 38, ${twist * .11})`
      paint.beginPath()
      paint.moveTo(0, y)
      paint.bezierCurveTo(240, y - twist * 6, 700, y + twist * 10, 1024, y - twist * 2)
      paint.stroke()
    }
    const seam = (board * 349) % 1024
    paint.fillStyle = 'rgba(63, 45, 28, .17)'
    paint.fillRect(seam, top, 2, 40)
  }
  const texture = new THREE.CanvasTexture(element)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

const material = (color: number, roughness = .8, metalness = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness })

function mesh<M extends THREE.Material>(parent: THREE.Object3D, geometry: THREE.BufferGeometry, surface: M, x = 0, y = 0, z = 0) {
  const object = new THREE.Mesh(geometry, surface)
  object.position.set(x, y, z)
  object.castShadow = true
  object.receiveShadow = true
  parent.add(object)
  return object
}

function block(parent: THREE.Object3D, surface: THREE.Material, size: [number, number, number], x: number, y: number, z: number) {
  return mesh(parent, new THREE.BoxGeometry(...size), surface, x, y, z)
}

function fitCylinder(parent: THREE.Object3D, surface: THREE.Material, radius: number,
  start: THREE.Vector3, end: THREE.Vector3, taper = radius) {
  const direction = end.clone().sub(start)
  const center = start.clone().addScaledVector(direction, .5)
  const item = mesh(parent, new THREE.CylinderGeometry(taper, radius, direction.length(), 12), surface, center.x, center.y, center.z)
  item.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
  return item
}

function buildRoom(scene: THREE.Scene) {
  const floorMap = floorTexture()
  const floor = mesh(scene, new THREE.PlaneGeometry(12, 12), new THREE.MeshStandardMaterial({ map: floorMap, roughness: .87 }), 0, -.014)
  floor.rotation.x = -Math.PI / 2
  floor.castShadow = false

  const wall = material(0xc0b39b)
  const baseboard = material(0x746451)
  block(scene, wall, [11.2, 1.4, .12], 0, .68, -4.1)
  block(scene, baseboard, [11.2, .09, .16], 0, .04, -4.03)
  const maple = material(0xa36a42)
  const iron = material(0x35443d)
  block(scene, maple, [1.92, .11, .64], -2.74, .63, -3.33)
  block(scene, maple, [1.8, .07, .55], -2.74, .2, -3.33)
  for (const x of [-3.53, -1.95]) {
    for (const z of [-3.55, -3.08]) block(scene, iron, [.075, .63, .075], x, .318, z)
  }

  const ceramic = material(0x486e5e)
  mesh(scene, new THREE.CylinderGeometry(.23, .17, .3, 20), ceramic, -3.34, .83, -3.31)
  const foliage = material(0x496747)
  for (let stem = 0; stem < 9; stem++) {
    const leaf = mesh(scene, new THREE.SphereGeometry(.142, 12, 8), foliage,
      -3.34 + Math.cos(stem * 2.4) * .17, 1.05 + grain(stem) * .21, -3.31 + Math.sin(stem * 2.4) * .13)
    leaf.scale.set(.55, 1.55, .78)
    leaf.rotation.z = Math.cos(stem * 2.4) * .72
  }
  const linen = [material(0xb1bd9b), material(0xc0986b), material(0xa79d83)]
  linen.forEach((fabric, index) => {
    const roll = mesh(scene, new THREE.CylinderGeometry(.09, .09, .43, 20), fabric, -2.58 + index * .2, .775, -3.31)
    roll.rotation.x = Math.PI / 2
  })
  const bucket = mesh(scene, new THREE.CylinderGeometry(.235, .165, .36, 22, 1, true), material(0x91a599, .44, .2), 2.88, .19, -2.9)
  bucket.material.side = THREE.DoubleSide
  mesh(scene, new THREE.CylinderGeometry(.169, .169, .025, 22), material(0x789187), 2.88, .03, -2.9)
  const lip = mesh(scene, new THREE.TorusGeometry(.229, .017, 7, 24), material(0x6c8379, .55, .35), 2.88, .37, -2.9)
  lip.rotation.x = Math.PI / 2
}

function roundedFoot(w: number, d: number, radius: number, thickness: number) {
  const shape = new THREE.Shape()
  const x = w / 2
  const y = d / 2
  shape.moveTo(-x + radius, -y)
  shape.lineTo(x - radius, -y)
  shape.quadraticCurveTo(x, -y, x, -y + radius)
  shape.lineTo(x, y - radius)
  shape.quadraticCurveTo(x, y, x - radius, y)
  shape.lineTo(-x + radius, y)
  shape.quadraticCurveTo(-x, y, -x, y - radius)
  shape.lineTo(-x, -y + radius)
  shape.quadraticCurveTo(-x, -y, -x + radius, -y)
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 5 })
}

function buildTool(tool: Tool) {
  const group = new THREE.Group()
  const shell = material(toolPalette[tool], .46, .12)
  const dark = material(0x202b2d, .62)
  const metal = material(0x93a39d, .33, .55)
  const footWidth = tool === 'foam' ? .3 : tool === 'brush' ? .58 : .64
  const toolLength = tool === 'foam' ? .35 : .29

  const foot = mesh(group, roundedFoot(footWidth, toolLength, .065, .065), dark, 0, .015)
  foot.rotation.x = -Math.PI / 2
  const upper = mesh(group, roundedFoot(footWidth - .028, toolLength - .03, .05, .065), shell, 0, .075)
  upper.rotation.x = -Math.PI / 2
  const start = new THREE.Vector3(0, .115, .058)
  const joint = new THREE.Vector3(0, .255, .32)
  const end = new THREE.Vector3(0, .43, .83)
  if (tool === 'foam') {
    const can = mesh(group, new THREE.CylinderGeometry(.107, .113, .245, 20), shell, 0, .22)
    can.rotation.x = .18
    mesh(group, new THREE.CylinderGeometry(.058, .06, .067, 16), dark, 0, .385)
    block(group, dark, [.11, .06, .13], 0, .42, -.055)
    block(group, metal, [.09, .031, .1], 0, .404, -.119)
  } else {
    fitCylinder(group, dark, .066, start, joint, .056)
    fitCylinder(group, metal, .043, joint, end, .039)
    fitCylinder(group, shell, .055, end, new THREE.Vector3(0, .47, 1.02), .06)
    if (tool === 'brush') {
      const bristle = material(0x8d652e)
      for (let x = -3; x <= 3; x++) {
        for (const z of [-.09, .06]) {
          mesh(group, new THREE.CylinderGeometry(.022, .019, .052, 6), bristle, x * .067, .012, z)
        }
      }
    } else {
      for (let line = -2; line <= 2; line++) {
        block(group, metal, [.025, .012, .091], line * .09, .135, -.045)
      }
    }
  }
  return group
}

function buildCarpet(scene: THREE.Scene, map: THREE.CanvasTexture, wool: THREE.CanvasTexture) {
  const edge = material(0x81715b)
  const binding = material(0xac8d66)
  const pad = mesh(scene, roundedFoot(rugWidth + .075, rugLength + .075, .055, .081), edge, 0, .024)
  pad.rotation.x = -Math.PI / 2
  const rim = mesh(scene, roundedFoot(rugWidth + .036, rugLength + .036, .041, .015), binding, 0, .102)
  rim.rotation.x = -Math.PI / 2
  const woolSurface = new THREE.MeshPhysicalMaterial({
    map, bumpMap: wool, bumpScale: .018, roughness: .94, sheen: .34,
    sheenColor: new THREE.Color(0xe2c7a3), sheenRoughness: .86,
  })
  const surface = mesh(scene, new THREE.PlaneGeometry(rugWidth, rugLength), woolSurface, 0, pileHeight)
  surface.rotation.x = -Math.PI / 2

  const thread = new THREE.InstancedMesh(new THREE.CylinderGeometry(.009, .012, 1, 5), material(0xcdb895, .98), 144)
  const pose = new THREE.Object3D()
  for (let i = 0; i < 144; i++) {
    const end = i < 72 ? -1 : 1
    const length = .13 + grain(i * 77 + 1) * .12
    const start = new THREE.Vector3((i % 72 - 35.5) * .05, .048, end * rugLength / 2)
    const tip = new THREE.Vector3(start.x + (grain(i * 43 + 3) - .5) * .045, .013, start.z + end * length)
    const vector = tip.clone().sub(start)
    pose.position.copy(start).addScaledVector(vector, .5)
    pose.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vector.clone().normalize())
    pose.scale.set(1, vector.length(), 1)
    pose.updateMatrix()
    thread.setMatrixAt(i, pose.matrix)
  }
  thread.castShadow = true
  thread.receiveShadow = true
  scene.add(thread)
  return surface
}

function disposeScene(scene: THREE.Scene) {
  const textures = new Set<THREE.Texture>()
  const materials = new Set<THREE.Material>()
  const geometries = new Set<THREE.BufferGeometry>()
  scene.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return
    if (object instanceof THREE.InstancedMesh) object.dispose()
    geometries.add(object.geometry)
    for (const item of Array.isArray(object.material) ? object.material : [object.material]) {
      materials.add(item)
      for (const property of ['map', 'bumpMap']) {
        const texture = (item as THREE.MeshStandardMaterial)[property as 'map' | 'bumpMap']
        if (texture) textures.add(texture)
      }
    }
  })
  textures.forEach(texture => texture.dispose())
  materials.forEach(item => item.dispose())
  geometries.forEach(geometry => geometry.dispose())
}

export function createCarpetStage(element: HTMLCanvasElement, artwork: ReturnType<typeof createCarpetTexture>) {
  const renderer = new THREE.WebGLRenderer({ canvas: element, alpha: false, antialias: true, powerPreference: 'low-power' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.04
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0xbaa88e)
  const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, .03, 45)
  camera.position.set(2.95, 6.8, 7.2)
  camera.lookAt(0, .05, -.1)
  camera.updateMatrixWorld()
  const key = new THREE.DirectionalLight(0xffecd5, 3.25)
  key.position.set(-3.9, 6.2, -2.1)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = key.shadow.camera.bottom = -5
  key.shadow.camera.right = key.shadow.camera.top = 5
  key.shadow.normalBias = .014
  key.shadow.bias = -.00025
  scene.add(key, new THREE.HemisphereLight(0xfff7e9, 0xa9987d, 1.55))

  buildRoom(scene)
  const texture = new THREE.CanvasTexture(artwork.surface)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy())
  const patch = canvas(1, 1)
  const patchContext = context(patch)
  const patchTexture = new THREE.CanvasTexture(patch)
  const patchOffset = new THREE.Vector2()
  let uploaded = false

  function uploadCarpet() {
    const dirty = artwork.takeDirty()
    if (!dirty) return
    const width = dirty.right - dirty.left
    const height = dirty.bottom - dirty.top
    if (!uploaded || width * height >= textureWidth * textureHeight / 2) {
      texture.needsUpdate = true
      return
    }
    if (patch.width !== width) patch.width = width
    if (patch.height !== height) patch.height = height
    patchContext.drawImage(artwork.surface, dirty.left, dirty.top, width, height, 0, 0, width, height)
    // The 2D canvas is top-down; Three uploads it with flipY into bottom-up texture coordinates.
    patchOffset.set(dirty.left, textureHeight - dirty.bottom)
    renderer.copyTextureToTexture(patchTexture, texture, null, patchOffset)
  }

  const fibers = fiberTexture()
  fibers.anisotropy = texture.anisotropy
  buildCarpet(scene, texture, fibers)
  const tools = new THREE.Group()
  const models = Object.fromEntries((Object.keys(toolPalette) as Tool[]).map(tool => [tool, buildTool(tool)])) as Record<Tool, THREE.Group>
  for (const model of Object.values(models)) tools.add(model)
  scene.add(tools)

  const aim = mesh(scene, new THREE.RingGeometry(.946, 1, 43),
    new THREE.MeshBasicMaterial({ color: 0xfff8db, transparent: true, opacity: .78, depthWrite: false }), 0, pileHeight + .017)
  aim.rotation.x = -Math.PI / 2
  aim.castShadow = aim.receiveShadow = false
  aim.visible = false

  let selected: Tool = 'vacuum'
  const parked = new THREE.Vector3(-2.04, .035, 1.65)
  tools.position.copy(parked)
  const destination = parked.clone()
  const ray = new THREE.Raycaster()
  const aimPoint = new THREE.Vector2()
  const workPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -pileHeight)
  const intersection = new THREE.Vector3()
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let active = false
  let angle = 0
  let targetAngle = 0
  let renderFrame = 0
  let stopped = false
  let viewWidth = 0
  let viewHeight = 0
  let pixelRatio = 1
  let lastActiveFrame = 0
  let slowFrames = 0

  function render(time: number) {
    renderFrame = 0
    if (stopped) return
    // Back off only during sustained slow dragging. Idle gaps and single hitches do not change quality.
    const interval = time - lastActiveFrame
    slowFrames = active && lastActiveFrame > 0 && interval > 25 && interval < 95 ? slowFrames + 1 : 0
    lastActiveFrame = active ? time : 0
    if (slowFrames >= 8 && pixelRatio > .9) {
      pixelRatio = Math.max(.9, pixelRatio * .8)
      renderer.setDrawingBufferSize(viewWidth, viewHeight, pixelRatio)
      slowFrames = 0
    }
    const damping = reduceMotion.matches ? 1 : .36
    tools.position.lerp(destination, damping)
    angle = THREE.MathUtils.lerp(angle, targetAngle, damping)
    tools.rotation.set(active ? -.065 : 0, angle, 0)
    uploadCarpet()
    renderer.render(scene, camera)
    uploaded = true
    if (tools.position.distanceToSquared(destination) > .00005 || Math.abs(angle - targetAngle) > .003) invalidate()
  }

  function invalidate() {
    if (!renderFrame && !stopped) renderFrame = requestAnimationFrame(render)
  }

  function measure() {
    const bounds = element.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return
    const aspect = bounds.width / bounds.height
    const compact = bounds.width < 660
    const vertical = Math.max(compact ? 2.56 : 2.69, 2.78 / aspect)
    camera.left = -vertical * aspect
    camera.right = vertical * aspect
    camera.bottom = -vertical
    camera.top = vertical
    camera.updateProjectionMatrix()
    if (viewWidth !== bounds.width || viewHeight !== bounds.height) {
      viewWidth = bounds.width
      viewHeight = bounds.height
      pixelRatio = Math.min(2, window.devicePixelRatio || 1, Math.sqrt(1_400_000 / (viewWidth * viewHeight)))
      renderer.setDrawingBufferSize(viewWidth, viewHeight, pixelRatio)
      lastActiveFrame = 0
      slowFrames = 0
    }
    invalidate()
  }

  function hit(clientX: number, clientY: number): SurfacePoint | null {
    const bounds = element.getBoundingClientRect()
    if (!bounds.width || !bounds.height || clientX < bounds.left || clientX > bounds.right
      || clientY < bounds.top || clientY > bounds.bottom) return null
    aimPoint.set(2 * (clientX - bounds.left) / bounds.width - 1, -2 * (clientY - bounds.top) / bounds.height + 1)
    ray.setFromCamera(aimPoint, camera)
    if (!ray.ray.intersectPlane(workPlane, intersection)) return null
    return { x: intersection.x / rugWidth + .5, y: intersection.z / rugLength + .5 }
  }

  function place(point: SurfacePoint | null, pressed: boolean) {
    active = pressed
    aim.visible = onCarpet(point)
    if (point) {
      const x = (point.x - .5) * rugWidth
      const z = (point.y - .5) * rugLength
      targetAngle = THREE.MathUtils.clamp((x - destination.x) * 1.5, -.33, .33)
      destination.set(x, (aim.visible ? pileHeight : 0) + (pressed ? .005 : .052), z)
      aim.position.set(x, pileHeight + .014, z)
      aim.material.color.setHex(pressed ? toolPalette[selected] : 0xfff8db)
    }
    invalidate()
  }

  function chooseTool(tool: Tool) {
    selected = tool
    Object.entries(models).forEach(([name, model]) => { model.visible = name === tool })
    const radius = TOOL_RADIUS[tool]
    aim.scale.set(rugWidth * radius, rugLength * radius * GRID_WIDTH / GRID_HEIGHT, 1)
    invalidate()
  }

  chooseTool(selected)
  scene.updateMatrixWorld(true)
  const observer = new ResizeObserver(measure)
  observer.observe(element)
  measure()

  return {
    hit, place, chooseTool,
    refresh: invalidate,
    stop() {
      stopped = true
      cancelAnimationFrame(renderFrame)
      observer.disconnect()
    },
    dispose() {
      this.stop()
      key.shadow.dispose()
      patchTexture.dispose()
      disposeScene(scene)
      renderer.dispose()
    },
  }
}
