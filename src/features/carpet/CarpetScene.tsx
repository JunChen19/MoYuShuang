import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { GRID_HEIGHT, GRID_WIDTH, TOOL_RADIUS, type CarpetState, type Tool } from './model'
import { createCarpetStage, createCarpetTexture, onCarpet, type SurfacePoint } from './carpet-stage'
import './carpet-scene.css'

type Props = {
  carpet: CarpetState
  tool: Tool
  muted: boolean
  onStroke: (from: SurfacePoint, to: SurfacePoint) => void
}

const tone: Record<Tool, [number, number, number]> = {
  vacuum: [320, 91, .047], foam: [2360, 0, .056], brush: [710, 0, .043],
  extract: [490, 136, .052], dry: [940, 190, .039],
}

function createCleaningSound() {
  const audio = new AudioContext()
  const buffer = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
  const samples = buffer.getChannelData(0)
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1
  const noise = audio.createBufferSource()
  noise.buffer = buffer
  noise.loop = true
  const filter = audio.createBiquadFilter()
  filter.type = 'bandpass'
  filter.Q.value = .52
  const motor = audio.createOscillator()
  motor.type = 'triangle'
  const motorLevel = audio.createGain()
  motorLevel.gain.value = 0
  const gain = audio.createGain()
  gain.gain.value = 0
  noise.connect(filter).connect(gain)
  motor.connect(motorLevel).connect(gain)
  gain.connect(audio.destination)
  noise.start()
  motor.start()
  let previousTool: Tool | undefined
  let previousPlaying = false

  return {
    set(tool: Tool, playing: boolean) {
      if (previousTool === tool && previousPlaying === playing) return
      previousTool = tool
      previousPlaying = playing
      if (playing && audio.state === 'suspended') void audio.resume().catch(() => {})
      const [frequency, engine, volume] = tone[tool]
      const now = audio.currentTime
      gain.gain.setTargetAtTime(playing ? volume : 0, now, .024)
      filter.frequency.setTargetAtTime(frequency, now, .028)
      motor.frequency.setTargetAtTime(engine || 85, now, .027)
      motorLevel.gain.setTargetAtTime(engine ? .18 : 0, now, .025)
    },
    dispose() { void audio.close().catch(() => {}) },
  }
}

const center = { x: .5, y: .5 }
const directions: Record<string, readonly [number, number] | undefined> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}
const clamp = (value: number) => Math.min(1, Math.max(0, value))
type Contact = { pointer: number; last: SurfacePoint | null; fresh: SurfacePoint | null; frame: number; hold: number }

export default function CarpetScene({ carpet, tool, muted, onStroke }: Props) {
  const description = useId()
  const canvas = useRef<HTMLCanvasElement>(null)
  const fallbackCanvas = useRef<HTMLCanvasElement>(null)
  const stage = useRef<ReturnType<typeof createCarpetStage> | null>(null)
  const artwork = useRef<ReturnType<typeof createCarpetTexture> | null>(null)
  const sound = useRef<ReturnType<typeof createCleaningSound> | null>(null)
  const soundActive = useRef(false)
  const keyboardPoint = useRef(center)
  const keyboardDown = useRef(false)
  const contact = useRef<Contact | null>(null)
  const handlers = useRef({ onStroke, tool, muted })
  const [fallback, setFallback] = useState(false)
  const [flatTool, setFlatTool] = useState({ point: { x: -.14, y: .78 }, aiming: false, pressed: false })

  useEffect(() => {
    handlers.current = { onStroke, tool, muted }
  }, [onStroke, tool, muted])

  useEffect(() => {
    stage.current?.chooseTool(tool)
  }, [tool])

  useEffect(() => {
    sound.current?.set(tool, soundActive.current && !muted)
  }, [tool, muted])

  useEffect(() => {
    function pause() {
      const stroke = contact.current
      if (stroke) {
        window.clearInterval(stroke.hold)
        cancelAnimationFrame(stroke.frame)
        contact.current = null
        const surface = canvas.current?.parentElement
        if (surface?.hasPointerCapture(stroke.pointer)) surface.releasePointerCapture(stroke.pointer)
      }
      keyboardDown.current = false
      soundActive.current = false
      sound.current?.set(handlers.current.tool, false)
      stage.current?.place(null, false)
    }
    const hide = () => { if (document.hidden) pause() }
    window.addEventListener('blur', pause)
    document.addEventListener('visibilitychange', hide)
    return () => {
      pause()
      window.removeEventListener('blur', pause)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [])

  useEffect(() => {
    const element = canvas.current
    if (!element) return
    try {
      artwork.current = createCarpetTexture()
      stage.current = createCarpetStage(element, artwork.current)
      stage.current.chooseTool(handlers.current.tool)
    } catch {
      setFallback(true)
    }

    function contextLost(event: Event) {
      event.preventDefault()
      stage.current?.stop()
      setFallback(true)
    }
    function contextRestored() {
      stage.current?.dispose()
      stage.current = null
      if (!element || !artwork.current) return
      try {
        stage.current = createCarpetStage(element, artwork.current)
        stage.current.chooseTool(handlers.current.tool)
        setFallback(false)
      } catch {
        setFallback(true)
      }
    }

    element.addEventListener('webglcontextlost', contextLost)
    element.addEventListener('webglcontextrestored', contextRestored)
    return () => {
      element.removeEventListener('webglcontextlost', contextLost)
      element.removeEventListener('webglcontextrestored', contextRestored)
      if (contact.current) {
        cancelAnimationFrame(contact.current.frame)
        window.clearInterval(contact.current.hold)
      }
      contact.current = null
      stage.current?.dispose()
      stage.current = null
      artwork.current = null
      sound.current?.dispose()
      sound.current = null
    }
  }, [])

  useEffect(() => {
    const texture = artwork.current
    if (!texture) return
    texture.paintState(carpet)
    stage.current?.refresh()
    const output = fallbackCanvas.current
    output?.getContext('2d')?.drawImage(texture.surface, 0, 0, output.width, output.height)
  }, [carpet, fallback])

  function playing(active: boolean, allowNew = false) {
    const { tool: currentTool, muted: quiet } = handlers.current
    soundActive.current = active
    if (active && allowNew && !quiet && !sound.current) {
      try {
        sound.current = createCleaningSound()
      } catch {
        // Cleaning still works when audio playback is unavailable.
      }
    }
    sound.current?.set(currentTool, active && !quiet)
  }

  function show(point: SurfacePoint | null, active: boolean) {
    if (fallback) setFlatTool(previous => ({ point: point ?? previous.point, aiming: onCarpet(point), pressed: active }))
    else stage.current?.place(point, active)
  }

  function target(clientX: number, clientY: number) {
    if (!fallback) return stage.current?.hit(clientX, clientY) ?? null
    const frame = canvas.current?.getBoundingClientRect()
    const bounds = fallbackCanvas.current?.getBoundingClientRect()
    if (!frame || !bounds?.width || !bounds.height || clientX < frame.left || clientX > frame.right
      || clientY < frame.top || clientY > frame.bottom) return null
    return { x: (clientX - bounds.left) / bounds.width, y: (clientY - bounds.top) / bounds.height }
  }

  function flush() {
    const stroke = contact.current
    if (!stroke) return
    stroke.frame = 0
    const point = stroke.fresh
    if (!point) return
    handlers.current.onStroke(stroke.last ?? point, point)
    stroke.last = point
  }

  function down(event: PointerEvent<HTMLDivElement>) {
    if (contact.current || event.button !== 0) return
    const point = target(event.clientX, event.clientY)
    if (!point) return
    const clean = onCarpet(point) ? point : null
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const hold = window.setInterval(() => {
      const stroke = contact.current
      if (stroke?.fresh && !stroke.frame) flush()
    }, 100)
    contact.current = { pointer: event.pointerId, last: clean, fresh: clean, frame: 0, hold }
    if (clean) keyboardPoint.current = clean
    show(point, Boolean(clean))
    playing(Boolean(clean), true)
    flush()
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    const point = target(event.clientX, event.clientY)
    const stroke = contact.current
    if (!stroke) {
      if (event.pointerType !== 'touch') show(point, false)
      return
    }
    if (stroke.pointer !== event.pointerId) return
    const clean = onCarpet(point)
    if (clean) keyboardPoint.current = point
    show(point, clean)
    playing(clean, true)
    if (!clean) {
      if (stroke.frame) {
        cancelAnimationFrame(stroke.frame)
        flush()
      }
      stroke.last = null
      stroke.fresh = null
      return
    }
    stroke.fresh = point
    if (!stroke.frame) stroke.frame = requestAnimationFrame(flush)
  }

  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    const stroke = contact.current
    if (!stroke || stroke.pointer !== event.pointerId) return
    window.clearInterval(stroke.hold)
    if (stroke.frame) {
      cancelAnimationFrame(stroke.frame)
      if (!cancelled) flush()
    }
    contact.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    playing(false)
    show(event.pointerType === 'touch' || cancelled ? null : target(event.clientX, event.clientY), false)
  }

  function keyDown(event: KeyboardEvent<HTMLDivElement>) {
    const position = keyboardPoint.current
    if (event.key === ' ' || event.key === 'Enter') {
      event.preventDefault()
      keyboardDown.current = true
      if (!event.repeat) playing(true, true)
      onStroke(position, position)
      show(position, true)
      return
    }
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    const distance = event.shiftKey ? .1 : .038
    const next = {
      x: clamp(position.x + direction[0] * distance),
      y: clamp(position.y + direction[1] * distance),
    }
    keyboardPoint.current = next
    show(next, keyboardDown.current)
    if (keyboardDown.current) onStroke(position, next)
  }

  function keyUp(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key !== ' ' && event.key !== 'Enter') return
    keyboardDown.current = false
    playing(false)
    show(keyboardPoint.current, false)
  }

  return <div className="carpet-workroom">
    {fallback && <p className="carpet-workroom-notice" role="status">当前浏览器无法显示 3D，已切换为俯视操作。</p>}
    <div className="carpet-workroom-surface" tabIndex={0} role="group" aria-label="可清洗的地毯"
      aria-describedby={description} data-fallback={fallback}
      onPointerDown={down} onPointerMove={move} onPointerUp={finish}
      onPointerCancel={event => finish(event, true)} onLostPointerCapture={event => finish(event, true)}
      onPointerLeave={() => { if (!contact.current) show(null, false) }}
      onFocus={() => show(keyboardPoint.current, false)}
      onBlur={() => { keyboardDown.current = false; playing(false); show(null, false) }}
      onKeyDown={keyDown} onKeyUp={keyUp}>
      <canvas ref={canvas} className="carpet-workroom-webgl" aria-hidden="true" />
      {fallback && <div className="carpet-workroom-flat">
        <canvas ref={fallbackCanvas} width={512} height={624} aria-hidden="true" />
        {flatTool.aiming && <i className="carpet-workroom-aim" aria-hidden="true" style={{
          left: `${flatTool.point.x * 100}%`,
          top: `${flatTool.point.y * 100}%`,
          width: `${TOOL_RADIUS[tool] * 200}%`,
          height: `${TOOL_RADIUS[tool] * GRID_WIDTH / GRID_HEIGHT * 200}%`,
        }} />}
        <i className="carpet-workroom-flat-tool" data-tool={tool} data-pressed={flatTool.pressed} aria-hidden="true" style={{
          left: `${flatTool.point.x * 100}%`, top: `${flatTool.point.y * 100}%`,
        }} />
      </div>}
    </div>
    <p className="carpet-workroom-hint" id={description}>在毯面拖动工具。键盘可用方向键移动，按空格清洁。</p>
  </div>
}
