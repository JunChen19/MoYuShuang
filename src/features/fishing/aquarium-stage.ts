import * as THREE from 'three'
import { animateFishModel, createFishModel, disposeFishModel } from './fish-mesh'
import { FISH, type FishSpecimen } from './model'

const species = new Map(FISH.map(fish => [fish.id, fish]))
const bottom = -1.66
const motionPreference = '(prefers-reduced-motion: reduce)'
const mix = (seed: number) => ((Math.imul(seed + 117, 0x45d9f3b) ^ Math.imul(seed, 0x27d4eb2d)) >>> 0) / 0x1_0000_0000
const standard = (color: number, roughness = .85) => new THREE.MeshStandardMaterial({ color, roughness })

function stone(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material,
  x: number, y: number, z: number, width: number, height: number, depth: number, spin: number) {
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.set(x, y, z)
  mesh.scale.set(width, height, depth)
  mesh.rotation.y = spin
  parent.add(mesh)
  return mesh
}

function batchStaticMeshes(group: THREE.Group) {
  const batches = new Map<string, THREE.Mesh<THREE.BufferGeometry, THREE.Material>[]>()
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || child instanceof THREE.InstancedMesh || Array.isArray(child.material)) continue
    const key = `${child.geometry.id}:${child.material.id}`
    const batch = batches.get(key) ?? []
    batch.push(child)
    batches.set(key, batch)
  }
  for (const batch of batches.values()) {
    if (batch.length < 3) continue
    const { geometry, material } = batch[0]
    const merged = new THREE.InstancedMesh(geometry, material, batch.length)
    batch.forEach((child, index) => {
      child.updateMatrix()
      merged.setMatrixAt(index, child.matrix)
      group.remove(child)
    })
    group.add(merged)
  }
}

const vertex = `
  varying vec2 point;
  void main() {
    point = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`
const lightPattern = `
  float lace(vec2 p, float t) {
    float a = sin(p.x * 1.28 + sin(p.y * 1.64 + t * .51));
    float b = sin(p.y * 1.33 + sin(p.x * 1.52 - t * .63));
    float c = sin((p.x + p.y) * .91 - t * .25);
    return 1.0 - smoothstep(.02, .24, abs(a + b * .84 + c * .48));
  }
`

function makeWater(scene: THREE.Scene, clock: { value: number }) {
  const rays = new THREE.Mesh(new THREE.PlaneGeometry(26, 8.8), new THREE.ShaderMaterial({
    uniforms: { time: clock },
    vertexShader: vertex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    fragmentShader: `
      varying vec2 point;
      uniform float time;
      void main() {
        vec2 p = point;
        float slope = (p.x - .37) / (.34 + (1. - p.y) * .54);
        float rays = pow(max(0., sin(slope * 97. + time * .19) * .64
          + sin(slope * 48. - time * .27) * .36), 4.);
        float edge = exp(-abs(p.x - .35) * 3.8);
        float mask = smoothstep(.17, .88, p.y) * edge;
        gl_FragColor = vec4(.32, .86, .78, (rays * .14 + .05) * mask);
      }
    `,
  }))
  rays.position.set(0, .35, -2.8)
  scene.add(rays)
}

function makeSand(scene: THREE.Scene, clock: { value: number }) {
  const geometry = new THREE.PlaneGeometry(17, 5)
  geometry.rotateX(-Math.PI / 2)
  const sand = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { time: clock },
    vertexShader: `
      varying vec3 location;
      void main() {
        location = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }
    `,
    fragmentShader: `
      varying vec3 location;
      uniform float time;
      ${lightPattern}
      void main() {
        vec2 p = location.xz;
        float caustic = lace(p * 3.3, time);
        float vignette = exp(-length((p + vec2(1.7, .4)) * vec2(.13, .26)));
        gl_FragColor = vec4(.57,.85,.73, caustic * vignette * .16);
      }
    `,
  })
  const floor = new THREE.Mesh(geometry, sand)
  floor.position.set(0, bottom + .04, -.35)
  scene.add(floor)
}

function bladeGeometry() {
  const positions: number[] = []
  const faces: number[] = []
  for (let index = 0; index <= 10; index++) {
    const t = index / 10
    const halfWidth = .075 * Math.pow(Math.sin(Math.PI * t), .62) + .005
    const bend = t * t * .37
    const curve = Math.sin(t * Math.PI * .81) * .15
    positions.push(bend - halfWidth, t, curve, bend + halfWidth, t, curve + .031 * Math.sin(t * Math.PI))
    if (index) {
      const a = (index - 1) * 2
      faces.push(a, a + 1, a + 2, a + 1, a + 3, a + 2)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geometry.setIndex(faces)
  geometry.computeVertexNormals()
  return geometry
}

function makeReef(scene: THREE.Scene, clock: { value: number }) {
  const reef = new THREE.Group()
  scene.add(reef)
  const plantMaterial = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: .83, side: THREE.DoubleSide })
  plantMaterial.onBeforeCompile = shader => {
    shader.uniforms.sway = clock
    shader.vertexShader = `uniform float sway;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      transformed.x += sin(sway * 1.15 + instanceMatrix[3].x * 1.2) * position.y * position.y * .07;
    `)
  }
  const plants = new THREE.InstancedMesh(bladeGeometry(), plantMaterial, 26)
  const leaves = [0x368675, 0x548772, 0x1d6f5f, 0x486f48, 0x2c7366]
  const pose = new THREE.Object3D()
  const clusters = [[-5.82, 1.2, .8], [5.5, .5, .7], [-2.94, .15, .42], [2.92, .3, .47]]
  for (let i = 0; i < plants.count; i++) {
    const [x, z, height] = clusters[i % clusters.length]
    const spread = mix(i * 43 + 4) - .5
    pose.position.set(x + spread * 1.22, bottom + .02, z + (mix(i * 59) - .5) * .66)
    pose.rotation.set((mix(i * 24 + 9) - .5) * .61, mix(i * 12 + 1) * 7, spread * .56)
    pose.scale.set(.33 + mix(i * 8 + 9) * .48, height * (.30 + mix(i * 35 + 15) * .70), 1.2)
    pose.updateMatrix()
    plants.setMatrixAt(i, pose.matrix)
    plants.setColorAt(i, new THREE.Color(leaves[i % leaves.length]))
  }
  reef.add(plants)

  const quartz = new THREE.CylinderGeometry(.14, .27, .74, 5)
  const glass = new THREE.MeshStandardMaterial({
    color: 0x54bcb2, roughness: .26, metalness: .28, emissive: 0x193d4e, emissiveIntensity: .25,
  })
  for (const x of [-5.28, 5.31]) {
    for (let i = 0; i < 5; i++) {
      const crystal = stone(reef, quartz, glass, x + (i - 2) * .18, bottom + .16, .23,
        .38 + mix(i + 19) * .32, .23 + mix(i * 8) * .72, .64, i * 2.2)
      crystal.rotation.z = (i - 2) * .20
    }
  }
  batchStaticMeshes(reef)
}

function castleStone() {
  const material = standard(0xd1c09e)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 128
  const context = canvas.getContext('2d')
  if (!context) return material
  const pixels = context.createImageData(128, 128)
  for (let y = 0; y < 128; y++) {
    const row = Math.floor(y / 16)
    for (let x = 0; x < 128; x++) {
      const shifted = (x + (row % 2) * 12) % 128
      const grout = y % 16 < 2 || shifted % 25 < 2
      const index = y * 128 + x
      const value = (grout ? 121 : 165 + mix(row * 18 + Math.floor(shifted / 25)) * 52) + mix(index * 31) * 27
      pixels.data[index * 4] = value
      pixels.data[index * 4 + 1] = value * .96
      pixels.data[index * 4 + 2] = value * .87
      pixels.data[index * 4 + 3] = 255
    }
  }
  context.putImageData(pixels, 0, 0)
  material.map = new THREE.CanvasTexture(canvas)
  material.map.colorSpace = THREE.SRGBColorSpace
  return material
}

function makeDecorations(scene: THREE.Scene) {
  const decorations = new Map<string, THREE.Group>()
  const coral = new THREE.Group()
  const branches = new THREE.CylinderGeometry(.52, .91, 1, 7)
  const coralMaterial = standard(0xf98681)
  const tips = new THREE.SphereGeometry(1, 6, 5)
  function arm(from: THREE.Vector3, to: THREE.Vector3, radius: number, detail: number) {
    const direction = to.clone().sub(from)
    const middle = from.clone().lerp(to, .5)
    const part = stone(coral, branches, coralMaterial, middle.x, middle.y, middle.z, radius, direction.length(), radius, 0)
    part.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
    stone(coral, tips, coralMaterial, to.x, to.y, to.z, radius * .54, radius * .59, radius * .54, 0)
    if (detail <= 0) return
    const turn = Math.cos(to.y * 29 + to.x * 10)
    arm(to, to.clone().add(new THREE.Vector3(radius * (-2 + turn * 1.7), radius * (4.9 + turn), .07)), radius * .64, detail - 1)
    arm(to, to.clone().add(new THREE.Vector3(radius * (2.6 + turn * 2.0), radius * (4.6 - turn), -.08)), radius * .58, detail - 1)
  }
  arm(new THREE.Vector3(), new THREE.Vector3(.01, .48, 0), .105, 3)
  arm(new THREE.Vector3(-.07, .19, 0), new THREE.Vector3(-.36, .51, .16), .09, 2)
  arm(new THREE.Vector3(.09, .15, .01), new THREE.Vector3(.27, .40, -.09), .073, 2)
  coral.position.set(-2.8, bottom + .06, .05)
  coral.scale.setScalar(.75)
  decorations.set('coral', coral)

  const castle = new THREE.Group()
  const sandstone = castleStone()
  const capital = new THREE.CylinderGeometry(.21, .3, .74, 8)
  const brick = new THREE.BoxGeometry(1, 1, 1)
  for (const x of [-.39, .39]) {
    stone(castle, capital, sandstone, x, .38, .04, 1, 1, 1, .39)
    stone(castle, brick, sandstone, x, .75, .03, .45, .14, .43, 0)
    for (const offset of [-.14, .14]) stone(castle, brick, sandstone, x + offset, .88, .1, .12, .16, .22, 0)
  }
  const arch = new THREE.Mesh(new THREE.TorusGeometry(.30, .095, 6, 12, Math.PI), sandstone)
  arch.position.set(0, .24, .09)
  castle.add(arch)
  stone(castle, brick, sandstone, 0, .66, -.01, .64, .21, .36, 0)
  castle.position.set(.4, bottom + .04, -.64)
  castle.scale.setScalar(.64)
  decorations.set('castle', castle)

  const jelly = new THREE.Group()
  const glow = new THREE.MeshStandardMaterial({
    color: 0xe0b3fa, emissive: 0x9867ee, emissiveIntensity: .65, roughness: .26,
    side: THREE.DoubleSide,
  })
  const shade = new THREE.SphereGeometry(.29, 18, 9, 0, Math.PI * 2, 0, Math.PI * .56)
  stone(jelly, shade, glow, 0, .64, 0, 1, .66, 1, 0)
  const stem = new THREE.CylinderGeometry(.021, .04, .63, 8)
  stone(jelly, stem, standard(0xa17fb7), 0, .32, 0, 1, 1, 1, 0)
  const ribbon = new THREE.CylinderGeometry(.012, .004, .27, 4)
  for (let i = 0; i < 7; i++) {
    const a = i * 6.283 / 7
    const line = stone(jelly, ribbon, glow, Math.cos(a) * .21, .51, Math.sin(a) * .21, 1, 1, 1, a)
    line.rotation.z = Math.cos(a) * .25
  }
  jelly.position.set(2.72, bottom + .10, .03)
  decorations.set('jelly-lamp', jelly)

  for (const decoration of decorations.values()) {
    batchStaticMeshes(decoration)
    scene.add(decoration)
  }
  return decorations
}

function makeParticles(scene: THREE.Scene, clock: { value: number }) {
  const positions = new Float32Array(93 * 3)
  for (let i = 0; i < 93; i++) {
    positions[i * 3] = (mix(i * 93 + 15) - .5) * 18
    positions[i * 3 + 1] = (mix(i * 88 + 19) - .5) * 4.8
    positions[i * 3 + 2] = (mix(i * 47 + 17) - .65) * 10
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  const dust = new THREE.Points(geometry, new THREE.ShaderMaterial({
    uniforms: { time: clock },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      uniform float time;
      varying float visibility;
      void main() {
        vec3 p = position;
        p.y = mod(p.y + time * (.065 + fract(p.x * 7.) * .075) + 2.4, 4.8) - 2.4;
        p.x += sin(time * .41 + p.z * 5.) * .14;
        visibility = smoothstep(-2.4, -1.5, p.y) * (1. - smoothstep(1.5, 2.4, p.y));
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
        gl_PointSize = 2. + fract(position.x * 19.) * 3.;
      }
    `,
    fragmentShader: `
      varying float visibility;
      void main() {
        float r = length(gl_PointCoord - .5);
        float edge = 1.0 - smoothstep(.37, .5, r);
        gl_FragColor = vec4(.62,.91,.82, edge * visibility * (.15 + smoothstep(.23, .41, r) * .22));
      }
    `,
  }))
  scene.add(dust)
}

type Swimmer = { model: THREE.Group; specimen: FishSpecimen; slot: number; offset: number; lane: number; tempo: number }

// Compress the biological range so tiny fish remain visible on a phone.
export function aquariumFishScale(lengthCm: number) {
  return THREE.MathUtils.clamp(.36 + Math.sqrt(Math.max(1, lengthCm)) * .17, .52, 2.05)
}

export function createAquariumStage(canvas: HTMLCanvasElement) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' })
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  const scene = new THREE.Scene()
  renderer.setClearColor(0x000000, 0)
  scene.fog = new THREE.FogExp2(0x244a5e, .027)
  const camera = new THREE.OrthographicCamera(-7, 7, 2.7, -2.7, .1, 52)
  camera.position.set(0, 1.65, 14)
  camera.lookAt(0, .23, -.8)
  const light = new THREE.DirectionalLight(0xf3fff4, 3.0)
  light.position.set(-4.3, 6.2, 3.5)
  const fill = new THREE.DirectionalLight(0x72aef4, .85)
  fill.position.set(4, 2.6, -4)
  scene.add(light, fill, new THREE.HemisphereLight(0xdbece6, 0x707e8a, 1.84))
  const clock = { value: 0 }
  makeWater(scene, clock)
  makeSand(scene, clock)
  makeReef(scene, clock)
  const decorations = makeDecorations(scene)
  makeParticles(scene, clock)
  const motion = window.matchMedia(motionPreference)
  const swimmers = new Map<number, Swimmer>()
  let frame = 0
  let last = 0
  let visible = true
  let stopped = false
  let width = 6
  let level = 0
  let dirty = true
  let viewWidth = 0
  let viewHeight = 0
  let pixelRatio = 1
  let slowFrames = 0

  function draw() {
    const maximumX = width * (.77 + Math.min(2, level) * .035)
    for (const { model, offset, lane, tempo } of swimmers.values()) {
      const phase = clock.value * tempo + offset
      const radius = maximumX * (.71 + lane * .25)
      const depth = 1.06 + lane * .83
      const x = Math.sin(phase) * radius
      const y = -.73 + lane * 2.53 + Math.sin(phase * 1.23) * (.16 + lane * .13)
      const z = Math.cos(phase) * depth - (lane - .4) * .65
      model.position.set(x, y, z)
      model.rotation.set(0, -Math.atan2(-Math.sin(phase) * depth, Math.cos(phase) * radius),
        Math.cos(phase * 1.23) * .10)
      animateFishModel(model, clock.value * (4.2 + tempo * 3) + offset)
    }
    renderer.render(scene, camera)
  }

  function render(now: number) {
    frame = 0
    if (stopped || !visible || document.hidden) return
    if (dirty || !last || now - last >= 15) {
      const interval = now - last
      slowFrames = last && interval > 26 && interval < 110 ? slowFrames + 1 : 0
      if (slowFrames >= 12 && pixelRatio > .85 && viewWidth && viewHeight) {
        pixelRatio = Math.max(.85, pixelRatio * .8)
        renderer.setDrawingBufferSize(viewWidth, viewHeight, pixelRatio)
        slowFrames = 0
      }
      if (last && !motion.matches) clock.value += Math.min((now - last) / 1000, .08)
      last = now
      dirty = false
      draw()
    }
    if (!motion.matches) frame = requestAnimationFrame(render)
  }

  function invalidate() {
    dirty = true
    if (!frame && !stopped && visible && !document.hidden) frame = requestAnimationFrame(render)
  }

  function suspend() {
    if (frame) cancelAnimationFrame(frame)
    frame = 0
    last = 0
  }

  function visibility() {
    suspend()
    invalidate()
  }

  function resize() {
    const { width: pixels, height } = canvas.getBoundingClientRect()
    if (!pixels || !height) return
    const aspect = pixels / height
    const vertical = aspect < 1.3 ? 2.50 : 2.31
    width = vertical * aspect
    camera.left = -width
    camera.right = width
    camera.top = vertical
    camera.bottom = -vertical
    camera.updateProjectionMatrix()
    decorations.get('coral')!.position.x = -Math.min(2.95, width * .62)
    decorations.get('jelly-lamp')!.position.x = Math.min(2.94, width * .64)
    if (viewWidth !== pixels || viewHeight !== height) {
      viewWidth = pixels
      viewHeight = height
      pixelRatio = Math.min(window.devicePixelRatio || 1, 1.65, Math.sqrt(1_350_000 / (pixels * height)))
      renderer.setDrawingBufferSize(pixels, height, pixelRatio)
      slowFrames = 0
    }
    invalidate()
  }

  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  const intersection = new IntersectionObserver(entries => {
    visible = entries.some(entry => entry.isIntersecting)
    visibility()
  })
  intersection.observe(canvas)
  document.addEventListener('visibilitychange', visibility)
  motion.addEventListener('change', visibility)
  resize()

  function update(stock: FishSpecimen[], items: string[], tankLevel: number) {
    const next = new Map(stock.map(fish => [fish.token, fish]))
    for (const [token, swimmer] of swimmers) {
      const replacement = next.get(token)
      if (replacement?.id === swimmer.specimen.id && replacement.lengthCm === swimmer.specimen.lengthCm) continue
      disposeFishModel(swimmer.model)
      swimmers.delete(token)
    }
    const occupied = new Set(Array.from(swimmers.values(), swimmer => swimmer.slot))
    for (const specimen of stock) {
      const fish = species.get(specimen.id)
      if (!fish || swimmers.has(specimen.token)) continue
      const model = createFishModel(fish, invalidate)
      model.scale.setScalar(aquariumFishScale(specimen.lengthCm))
      scene.add(model)
      // Spread arrivals across the tank, even when many saved fish load at once.
      let slot = 0
      while (occupied.has(slot)) slot++
      occupied.add(slot)
      const row = slot % 4
      const column = (Math.floor(slot / 4) + row) % 4
      const x = -.75 + column * .5
      const entry = (row + column) % 2 ? Math.PI - Math.asin(x) : Math.asin(x)
      const jitter = mix(specimen.token * 371 + 779)
      swimmers.set(specimen.token, {
        model, specimen, slot, offset: entry + (jitter - .5) * .14,
        lane: .07 + ((row + 1) % 4) * .26 + jitter * .05, tempo: .16 + jitter * .09,
      })
    }
    for (const [id, item] of decorations) item.visible = items.includes(id)
    level = tankLevel
    invalidate()
  }

  function dispose() {
    stopped = true
    suspend()
    resizeObserver.disconnect()
    intersection.disconnect()
    document.removeEventListener('visibilitychange', visibility)
    motion.removeEventListener('change', visibility)
    for (const { model } of swimmers.values()) disposeFishModel(model)
    swimmers.clear()
    const materials = new Set<THREE.Material>()
    const geometries = new Set<THREE.BufferGeometry>()
    scene.traverse(object => {
      if (!(object instanceof THREE.Mesh || object instanceof THREE.Points)) return
      if (object instanceof THREE.InstancedMesh) object.dispose()
      geometries.add(object.geometry)
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material)
    })
    materials.forEach(item => {
      if (item instanceof THREE.MeshStandardMaterial) item.map?.dispose()
      item.dispose()
    })
    geometries.forEach(item => item.dispose())
    renderer.dispose()
  }

  return { update, dispose }
}
