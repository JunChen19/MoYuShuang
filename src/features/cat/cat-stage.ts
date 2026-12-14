import {
  ACESFilmicToneMapping, Box3, CanvasTexture, Color, DirectionalLight, Group,
  HemisphereLight, Mesh, MeshBasicMaterial, PerspectiveCamera, PlaneGeometry,
  Scene, Texture, Vector3, WebGLRenderer, type Object3D,
} from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

const modelUrl = import.meta.env.BASE_URL + 'models/cat-companion.glb'

function disposeModel(model: Object3D) {
  model.traverse(object => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    const materials = Array.isArray(object.material) ? object.material : [object.material]
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof Texture) value.dispose()
      }
      material.dispose()
    }
  })
}

function makeShadow() {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 64
  const context = canvas.getContext('2d')!
  const gradient = context.createRadialGradient(32, 32, 4, 32, 32, 32)
  gradient.addColorStop(0, 'rgba(42, 55, 40, .23)')
  gradient.addColorStop(1, 'rgba(42, 55, 40, 0)')
  context.fillStyle = gradient
  context.fillRect(0, 0, 64, 64)
  const material = new MeshBasicMaterial({ map: new CanvasTexture(canvas), transparent: true, depthWrite: false })
  const shadow = new Mesh(new PlaneGeometry(1, 1), material)
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = -.004
  return shadow
}

export function createCatStage(canvas: HTMLCanvasElement, onReady: () => void, onError: () => void) {
  const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true })
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12
  const scene = new Scene()
  const camera = new PerspectiveCamera(35, 1, .02, 20)
  const controls = new OrbitControls(camera, canvas)
  controls.enablePan = false
  controls.maxPolarAngle = Math.PI * .54
  controls.minPolarAngle = Math.PI * .15
  controls.enabled = false

  scene.add(new HemisphereLight(new Color('#fff7e6'), new Color('#b0bca9'), 2.3))
  const key = new DirectionalLight('#fff1d9', 2.35)
  key.position.set(-1.5, 1.8, 2)
  const fill = new DirectionalLight('#e2edff', 1.1)
  fill.position.set(1.4, .8, -1)
  const cat = new Group()
  const shadow = makeShadow()
  shadow.visible = false
  scene.add(key, fill, shadow, cat)

  let model: Object3D | undefined
  let motion = false
  let disposed = false
  let animation = 0

  const render = () => renderer.render(scene, camera)
  const animate = (time: number) => {
    cat.scale.y = 1 + Math.sin(time * .002) * .006
    render()
    animation = requestAnimationFrame(animate)
  }
  const syncMotion = () => {
    cancelAnimationFrame(animation)
    if (motion && model && !document.hidden) {
      animation = requestAnimationFrame(animate)
    } else {
      cat.scale.y = 1
      render()
    }
  }

  function resize() {
    const { width, height } = canvas.getBoundingClientRect()
    if (!width || !height) return
    camera.aspect = width / height
    camera.fov = camera.aspect < 1 ? Math.min(49, 35 / camera.aspect) : 35
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.setSize(width, height, false)
    render()
  }

  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  controls.addEventListener('change', render)
  document.addEventListener('visibilitychange', syncMotion)
  new GLTFLoader().load(modelUrl, gltf => {
    if (disposed) {
      disposeModel(gltf.scene)
      return
    }
    const bounds = new Box3().setFromObject(gltf.scene)
    if (bounds.isEmpty()) {
      disposeModel(gltf.scene)
      onError()
      return
    }
    const size = bounds.getSize(new Vector3())
    const center = bounds.getCenter(new Vector3())
    model = gltf.scene
    model.position.sub(new Vector3(center.x, bounds.min.y, center.z))
    cat.add(model)
    const extent = Math.max(size.x, size.y, size.z)
    const distance = extent * 2.4
    shadow.visible = true
    shadow.scale.set(size.x * 1.7, size.z * 1.55, 1)
    controls.target.set(0, size.y * .48, 0)
    camera.position.set(0, size.y * .61, distance)
    controls.minDistance = extent * 1.05
    controls.maxDistance = extent * 4.5
    controls.enabled = true
    controls.update()
    controls.saveState()
    resize()
    syncMotion()
    onReady()
  }, undefined, () => { if (!disposed) onError() })

  return {
    setMotion(enabled: boolean) {
      motion = enabled
      syncMotion()
    },
    reset: () => controls.reset(),
    zoom(inward: boolean) {
      if (inward) controls.dollyIn(1.17)
      else controls.dollyOut(1.17)
    },
    rotate(horizontal: number, vertical: number) {
      if (horizontal) controls.rotateLeft(horizontal * .17)
      if (vertical) controls.rotateUp(vertical * .17)
    },
    dispose() {
      disposed = true
      cancelAnimationFrame(animation)
      document.removeEventListener('visibilitychange', syncMotion)
      observer.disconnect()
      controls.dispose()
      if (model) disposeModel(model)
      disposeModel(shadow)
      renderer.dispose()
    },
  }
}
