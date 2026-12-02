import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowDownToLine, Clock3, Fish as FishIcon, Waves } from 'lucide-react'
import { drawFish, type Fish } from './model'
import './angling.css'

type Phase = 'ready' | 'charging' | 'waiting' | 'reeling' | 'caught' | 'escaped'
type Attempt = {
  phase: Phase
  started: number
  updated: number
  power: number
  target: number
  progress: number
  fish?: Fish
}
type Props = { rod: number; onCatch: (id: string) => void; blocked: boolean }

const chargeTime = 1450
const fightTime = 19_000
const initial: Attempt = { phase: 'ready', started: 0, updated: 0, power: 0, target: 50, progress: 0 }
const clamp = (value: number, max = 100) => Math.max(0, Math.min(max, value))

function rodTuning(rod: number) {
  const bonus = Math.max(0, rod)
  return { bonus, width: Math.min(38, 24 + 2 * bonus), speed: Math.min(38, 25 + 2 * bonus) }
}

function reelTarget(elapsed: number) {
  const seconds = elapsed / 1000
  return 50 + Math.sin(seconds * 1.13) * 28 + Math.sin(seconds * 2.39) * 9
}

function reelStep(progress: number, position: number, target: number, milliseconds: number, rod: number) {
  const { width, speed } = rodTuning(rod)
  const near = Math.abs(position - target) <= width / 2
  return clamp(progress + (near ? speed : -10) * milliseconds / 1000)
}

const stageText: Record<Phase, string> = {
  ready: '准备抛竿', charging: '正在蓄力', waiting: '等待咬钩', reeling: '鱼咬钩了！',
  caught: '成功上鱼！', escaped: '鱼脱钩了',
}
const stageHint: Partial<Record<Phase, string>> = {
  ready: '蓄力越足，鱼咬钩越快。',
  charging: '可提前抛竿，蓄满后会自动抛竿。',
  waiting: '浮漂下沉后，拖动滑块跟住鱼的移动。',
  reeling: '拖动滑块跟住目标区，也可以用方向键。',
  escaped: '再抛一竿，尽量让滑块留在目标区内。',
}
const sceneryFish = [
  { x: 11, y: 64, scale: .65, delay: -2 }, { x: 24, y: 77, scale: .86, delay: -1 },
  { x: 31, y: 58, scale: .45, delay: -3 }, { x: 65, y: 69, scale: .74, delay: -4 },
  { x: 76, y: 60, scale: .48, delay: -6 }, { x: 84, y: 84, scale: .68, delay: -5 },
]

function Pond({ attempt }: { attempt: Attempt }) {
  const drifting = attempt.phase === 'reeling'
  const inWater = drifting || attempt.phase === 'waiting'
  const x = drifting ? 20 + attempt.target * .6 : 34 + attempt.power * .26
  const layout = { '--float-x': `${x}%`, '--fish-color': attempt.fish?.color } as CSSProperties

  return <div className="angling-pond" style={layout} data-phase={attempt.phase} aria-hidden="true">
    <div className="angling-sun" />
    <div className="angling-cloud angling-cloud-one" />
    <div className="angling-cloud angling-cloud-two" />
    <div className="angling-ridge angling-ridge-back" />
    <div className="angling-ridge angling-ridge-front" />
    <div className="angling-shore" />
    <div className="angling-water" />
    <div className="angling-light" />
    <div className="angling-shimmer angling-shimmer-one" />
    <div className="angling-shimmer angling-shimmer-two" />
    <div className="angling-shimmer angling-shimmer-three" />
    <div className="angling-reeds angling-reeds-one"><i /><i /><i /><i /></div>
    <div className="angling-reeds angling-reeds-two"><i /><i /><i /></div>
    {sceneryFish.map(({ x, y, scale, delay }) =>
      <i className="angling-fish" key={x} style={{
        left: `${x}%`, top: `${y}%`, '--fish-scale': scale, '--fish-delay': `${delay}s`,
      } as CSSProperties} />)}
    {inWater && <>
      <div className="angling-ripple" />
      <div className="angling-float"><i /></div>
      {drifting && <i className="angling-fish angling-hooked-fish" />}
    </>}
  </div>
}

export default function Angling({ rod, onCatch, blocked }: Props) {
  const [attempt, setAttempt] = useState(initial)
  const [position, setPosition] = useState(50)
  const model = useRef(attempt)
  const reelPosition = useRef(position)
  const reelControl = useRef<HTMLInputElement>(null)
  const castControl = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)
  const { width, bonus } = rodTuning(rod)
  const phase = attempt.phase
  const active = phase === 'charging' || phase === 'waiting' || phase === 'reeling'

  function update(next: Attempt) {
    model.current = next
    setAttempt(next)
  }

  function cast(now: number, power: number) {
    update({ ...initial, phase: 'waiting', started: now, updated: now, power })
  }

  function beginCast() {
    if (blocked) return
    if (phase === 'charging') {
      const now = performance.now()
      cast(now, clamp((now - model.current.started) / chargeTime * 100))
      return
    }
    const now = performance.now()
    restoreFocus.current = document.activeElement === castControl.current
    update({ ...initial, phase: 'charging', started: now, updated: now })
  }

  useEffect(() => {
    if (blocked && active) update(initial)
    if (blocked || !active) return
    let frame = 0
    function tick(now: number) {
      const current = model.current
      const elapsed = now - current.started
      if (current.phase === 'charging') {
        if (elapsed >= chargeTime) cast(now, 100)
        else update({ ...current, power: clamp(elapsed / chargeTime * 100) })
      } else if (current.phase === 'waiting') {
        const waitTime = Math.max(950, 2800 - current.power * 10 - bonus * 150)
        if (elapsed >= waitTime) {
          reelPosition.current = 50
          setPosition(50)
          update({ ...current, phase: 'reeling', started: now, updated: now, fish: drawFish(rod) })
        }
      } else if (current.phase === 'reeling' && current.fish) {
        const target = reelTarget(elapsed)
        const progress = reelStep(current.progress, reelPosition.current, target, Math.min(100, now - current.updated), rod)
        if (elapsed >= fightTime) {
          update({ ...current, phase: 'escaped' })
          return
        }
        if (progress >= 100) {
          update({ ...current, phase: 'caught', progress })
          onCatch(current.fish.id)
          return
        }
        update({ ...current, target, progress, updated: now })
      }
      frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [active, blocked, bonus, onCatch, rod])

  useEffect(() => {
    if (!restoreFocus.current) return
    if (phase === 'reeling') reelControl.current?.focus({ preventScroll: true })
    if (phase === 'escaped' || phase === 'caught') castControl.current?.focus({ preventScroll: true })
  }, [phase])

  function steer(value: number) {
    reelPosition.current = clamp(value)
    setPosition(reelPosition.current)
  }

  const near = Math.abs(position - attempt.target) <= width / 2
  const remaining = Math.max(0, fightTime - (attempt.updated - attempt.started))

  return <section className="angling" aria-label="池塘钓鱼">
    <Pond attempt={attempt} />
    <div className="angling-controls">
      <div className="angling-stage">
        <div className="angling-stage-icon">
          {phase === 'reeling' || phase === 'caught' ? <FishIcon size={21} aria-hidden="true" /> : <Waves size={21} aria-hidden="true" />}
        </div>
        <div className="angling-status" role="status">
          <h2>{stageText[phase]}</h2>
          <p id="angling-stage-hint">{phase === 'caught' ? `钓到${attempt.fish?.name}。` : stageHint[phase]}</p>
        </div>
        {phase !== 'reeling' && phase !== 'waiting' && <button type="button" className="primary angling-cast"
          ref={castControl} disabled={blocked} onClick={beginCast}>
          <ArrowDownToLine size={16} aria-hidden="true" />
          {phase === 'charging' ? '现在抛竿' : phase === 'ready' ? '蓄力抛竿' : '再抛一竿'}
        </button>}
      </div>
      {phase === 'charging' && <progress className="angling-meter" aria-label="抛竿蓄力" value={attempt.power} max={100} />}
      {phase === 'reeling' && <div className="angling-reel">
        <div className="angling-reel-label">
          <span aria-hidden="true">{near ? '正在收线' : '跟住鱼的位置'}</span>
          <span><Clock3 size={15} aria-hidden="true" /> {Math.ceil(remaining / 1000)} 秒</span>
        </div>
        <div className="angling-track" data-near={near}>
          <div className="angling-target-rail">
            <i className="angling-target" style={{ left: `${attempt.target - width / 2}%`, width: `${width}%` }} />
          </div>
          <input id="angling-reel-control" ref={reelControl} type="range" min={0} max={100} step={1}
            value={position} disabled={blocked} aria-label="收线滑块" aria-describedby="angling-stage-hint"
            onChange={event => steer(Number(event.currentTarget.value))}
            onKeyDown={event => {
              const direction = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 }[event.key]
              if (!direction) return
              event.preventDefault()
              steer(reelPosition.current + direction * 4)
            }} />
        </div>
        <progress className="angling-meter" aria-label="收线进度" value={attempt.progress} max={100} />
      </div>}
    </div>
  </section>
}
