import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { Cat, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react'
import { createCatStage } from './cat-stage'
import './cat.css'

const posterUrl = import.meta.env.BASE_URL + 'models/cat-companion.png'
const motionPreference = '(prefers-reduced-motion: reduce)'
const directions: Record<string, [number, number] | undefined> = {
  ArrowLeft: [1, 0], ArrowRight: [-1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1],
}

export default function CatPage() {
  const canvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<ReturnType<typeof createCatStage> | null>(null)
  const instructions = useId()
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [reducedBySystem, setReducedBySystem] = useState(() => window.matchMedia(motionPreference).matches)
  const [reducedByChoice, setReducedByChoice] = useState<boolean | null>(null)
  const reducedMotion = reducedByChoice ?? reducedBySystem
  const ready = status === 'ready'

  useEffect(() => {
    const preference = window.matchMedia(motionPreference)
    const handleChange = (event: MediaQueryListEvent) => setReducedBySystem(event.matches)
    preference.addEventListener('change', handleChange)
    return () => preference.removeEventListener('change', handleChange)
  }, [])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    let contextLost = false
    const onError = () => setStatus('error')
    const onContextLost = (event: Event) => {
      event.preventDefault()
      contextLost = true
      onError()
    }
    try {
      stage.current = createCatStage(element, () => {
        if (!contextLost) setStatus('ready')
      }, onError)
    } catch {
      onError()
    }
    element.addEventListener('webglcontextlost', onContextLost)
    return () => {
      element.removeEventListener('webglcontextlost', onContextLost)
      stage.current?.dispose()
      stage.current = null
    }
  }, [attempt])

  useEffect(() => {
    stage.current?.setMotion(ready && !reducedMotion)
  }, [ready, reducedMotion, attempt])

  function handleKeyboard(event: KeyboardEvent<HTMLCanvasElement>) {
    const view = stage.current
    if (!ready || !view) return
    const direction = directions[event.key]
    if (direction) view.rotate(...direction)
    else if (event.key === '+' || event.key === '=' || event.key === '-') view.zoom(event.key !== '-')
    else return
    event.preventDefault()
  }

  return <section className="cat-room" aria-labelledby="cat-title">
    <header className="cat-room-title">
      <span className="cat-room-icon" aria-hidden="true"><Cat size={25} strokeWidth={1.65} /></span>
      <h1 id="cat-title">数字猫咪</h1>
    </header>
    <div className="cat-room-viewer" data-ready={ready}>
      {!ready && <img className="cat-room-poster" src={posterUrl} alt="数字猫咪坐姿模型的静态预览" />}
      <canvas ref={canvas} key={attempt} className="cat-room-canvas"
        role="img" aria-label="数字猫咪的互动 3D 模型" aria-describedby={instructions}
        aria-hidden={!ready} tabIndex={ready ? 0 : -1} onKeyDown={handleKeyboard} />
      {status === 'loading' && <p className="cat-room-status" role="status">正在加载 3D 模型…</p>}
      {status === 'error' && <div className="cat-room-status">
        <p role="status">3D 模型暂时无法显示。当前为静态预览。</p>
        <button type="button" onClick={() => {
          setStatus('loading')
          setAttempt(current => current + 1)
        }}>重新加载 3D</button>
      </div>}
    </div>
    <div className="cat-room-controls">
      <div className="cat-room-actions" role="group" aria-label="视角控制">
        <button type="button" disabled={!ready} onClick={() => stage.current?.zoom(true)} aria-label="放大"><ZoomIn size={18} aria-hidden="true" /></button>
        <button type="button" disabled={!ready} onClick={() => stage.current?.zoom(false)} aria-label="缩小"><ZoomOut size={18} aria-hidden="true" /></button>
        <button type="button" disabled={!ready} onClick={() => stage.current?.reset()}><RotateCcw size={17} aria-hidden="true" />重置视角</button>
      </div>
      <label className="cat-room-motion">
        <input type="checkbox" checked={reducedMotion} onChange={event => setReducedByChoice(event.target.checked)} />
        减少动态效果
      </label>
    </div>
    <p id={instructions} className="cat-room-hint">拖动转动视角，滚轮或双指缩放。键盘可用方向键和 + / −。</p>
    <p className="cat-room-note">这是根据六张照片制作的第一版坐姿模型，尺寸为估算。</p>
  </section>
}
