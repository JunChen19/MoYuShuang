import type { CSSProperties } from 'react'
import './scene.css'

export type SceneProps = {
  floor: number
  combat: boolean
  enemyKind?: string
  enemyName?: string
  enemyHp?: number
  hp: number
  tick: number
  ended: boolean
}

const particles = Array.from({ length: 23 }, (_, index) => ({
  x: (index * 37 + 3) % 100,
  y: (index * 23 + 11) % 88,
  size: 1 + index % 3,
  delay: -index * .67,
}))

function Submarine() {
  return <div className="dsea-sub">
    <i className="dsea-propeller" />
    <i className="dsea-sub-aft" />
    <i className="dsea-sub-mast" />
    <i className="dsea-sub-tower" />
    <i className="dsea-sub-rudder" />
    <div className="dsea-sub-hull">
      <i className="dsea-sub-band" />
      <i className="dsea-sub-pin" />
      <i className="dsea-sub-port" />
      <i className="dsea-sub-port dsea-sub-port-small" />
    </div>
    <i className="dsea-sub-rail" />
    <i className="dsea-sub-light" />
  </div>
}

function Monster({ shape }: { shape: string }) {
  return <div className="dsea-monster" data-shape={shape}>
    <i className="dsea-monster-tail" />
    <i className="dsea-monster-fin" />
    <i className="dsea-monster-fin dsea-monster-fin-low" />
    <div className="dsea-monster-body">
      <i className="dsea-monster-pattern" />
      <i className="dsea-monster-eye" />
      <i className="dsea-monster-mouth" />
    </div>
    <div className="dsea-monster-tendrils"><i /><i /><i /><i /><i /></div>
  </div>
}

function monsterShape(kind = '', name = '') {
  const id = kind.toLowerCase()
  if (/squid|kraken|octopus/.test(id) || /乌贼|章鱼/.test(name)) return 'squid'
  if (/mech|machine|robot/.test(id) || /机械|机甲/.test(name)) return 'machine'
  if (/god|ancient|leviathan|elder/.test(id) || /古神|利维坦/.test(name)) return 'ancient'
  if (/crab/.test(id) || /蟹/.test(name)) return 'crab'
  if (/urchin/.test(id) || /海胆/.test(name)) return 'urchin'
  if (/shark/.test(id) || /鲨/.test(name)) return 'shark'
  if (/jelly/.test(id) || /水母/.test(name)) return 'jelly'
  if (/eel|mora/.test(id) || /鳗/.test(name)) return 'eel'
  return 'angler'
}

export default function Scene({ floor, combat, enemyKind, enemyName, enemyHp, hp, tick, ended }: SceneProps) {
  const zone = floor >= 9 ? 'trench' : floor >= 5 ? 'midnight' : 'twilight'
  const hasEnemy = combat && (enemyHp ?? 1) > 0
  const firing = hasEnemy && tick > 0 && !ended && hp > 0

  return (
    <div className="dsea-scene" data-zone={zone} data-sunk={hp <= 0} data-combat={combat} aria-hidden="true">
      <div className="dsea-caustics" />
      <div className="dsea-geology dsea-geology-far" />
      <div className="dsea-geology dsea-geology-near" />
      <div className="dsea-shoal">{Array.from({ length: 6 }, (_, index) => <i key={index} />)}</div>
      <div className="dsea-particles">
        {particles.map(particle => <i key={particle.delay} style={{
          '--p-x': `${particle.x}%`, '--p-y': `${particle.y}%`,
          '--p-size': `${particle.size}px`, '--p-delay': `${particle.delay}s`,
        } as CSSProperties} />)}
      </div>
      <div className="dsea-lamp-beam" />
      <div className="dsea-seafloor" />
      <div className="dsea-seafloor dsea-seafloor-front" />
      <div className="dsea-seaweed dsea-seaweed-left"><i /><i /><i /></div>
      <div className="dsea-seaweed dsea-seaweed-right"><i /><i /><i /></div>
      <div className="dsea-bubbles"><i /><i /><i /></div>
      <Submarine />
      {hasEnemy && <Monster shape={monsterShape(enemyKind, enemyName)} />}
      {firing && <div className="dsea-salvo" key={[floor, tick].join('-')}>
        <i className="dsea-projectile" />
        <i className="dsea-projectile dsea-projectile-enemy" />
        <i className="dsea-impact" />
        <i className="dsea-impact dsea-impact-sub" />
      </div>}
    </div>
  )
}
