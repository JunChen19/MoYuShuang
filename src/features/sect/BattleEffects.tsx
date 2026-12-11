import type { CSSProperties } from 'react'
import type { BattleEffect } from './combat'

type Point = { x: number; y: number }
type PositionedEffect = {
  effect: BattleEffect
  from: Point
  to: Point
  displaced?: Point
}
type Style = 'blade' | 'fire' | 'quake' | 'array' | 'seal' | 'tonic' | 'heal' | 'rain' | 'mountain' | 'guard' | 'legacy' | 'frost' | 'thunder' | 'hostile' | 'siphon'

const art = import.meta.env.BASE_URL + 'sect/art/'
const roleStyle = { sword: 'blade', mage: 'fire', body: 'quake', array: 'array', talisman: 'seal', alchemist: 'tonic' } as const
const palettes: Record<Style, [light: string, color: string, shade: string]> = {
  blade: ['#f1ffff', '#81eaff', '#236ab0'],
  fire: ['#fff7bf', '#ff9942', '#f04625'],
  quake: ['#fff0bf', '#e5af6d', '#79543a'],
  array: ['#d6ffe8', '#73ebad', '#237a66'],
  seal: ['#fff0c8', '#ff9d78', '#ad3d54'],
  tonic: ['#f6ebff', '#bcb4ff', '#7950b9'],
  heal: ['#ffffd7', '#d4ef85', '#648f4b'],
  rain: ['#efffff', '#91ebff', '#4075da'],
  mountain: ['#fff0b8', '#f2c178', '#a26738'],
  guard: ['#e6ffff', '#7ef1e1', '#217a84'],
  legacy: ['#fffac7', '#ffd87b', '#ad6040'],
  frost: ['#edffff', '#afefff', '#419abc'],
  thunder: ['#fff9ce', '#ffc862', '#b980f5'],
  hostile: ['#ffe5bf', '#fc7568', '#7d3740'],
  siphon: ['#f7eaff', '#c6a9ff', '#7442aa'],
}

const translate = ({ x, y }: Point) => `translate(${x},${y})`

function visualStyle(effect: BattleEffect): Style {
  switch (effect.kind) {
    case 'attack': return effect.role ? roleStyle[effect.role] : 'blade'
    case 'sword': return 'rain'
    case 'talisman': case 'mark': return 'seal'
    case 'rescue': return 'heal'
    case 'haste': case 'tonic': return 'tonic'
    case 'burn': return 'fire'
    case 'trap': return effect.trapType === 'frost' ? 'frost' : 'thunder'
    case 'enemy-cast': return effect.bossVariant === 'siphon' ? 'siphon' : 'hostile'
    case 'enemy-attack': return 'hostile'
    default: return effect.kind
  }
}

function timing(effect: BattleEffect, style: Style) {
  if (effect.kind === 'burn') return 0
  if (style === 'mountain' || style === 'thunder') return 120
  if (style === 'rain') return 225
  if (style === 'quake' || style === 'frost' || style === 'hostile') return 65
  return 185
}

function variables(style: Style, delay: number): CSSProperties {
  const [light, color, shade] = palettes[style]
  return {
    '--sect-fx-light': light, '--sect-fx-color': color, '--sect-fx-shade': shade,
    '--sect-fx-contact': delay + 'ms', '--sect-fx-pool': `url(#sect-fx-pool-${style})`,
  } as CSSProperties
}

export function BattleEffectDefs() {
  return <>
    {Object.entries(palettes).map(([style, [light, color, shade]]) => <radialGradient key={style} id={`sect-fx-pool-${style}`}>
      <stop stopColor={light} stopOpacity=".59" />
      <stop offset=".33" stopColor={color} stopOpacity=".42" />
      <stop offset=".67" stopColor={shade} stopOpacity=".17" />
      <stop offset="1" stopColor={shade} stopOpacity="0" />
    </radialGradient>)}
  </>
}

const DETAILED_EFFECTS_PER_TICK = 10

type EffectDetail = { detailed: boolean; launch: boolean }

function effectPriority(effect: BattleEffect, bosses: ReadonlySet<number>) {
  if (effect.kind === 'enemy-cast' && effect.bossVariant) return 0
  if (['guard', 'legacy', 'mark', 'rescue', 'haste', 'tonic', 'array', 'talisman'].includes(effect.kind)) return 1
  if (effect.to.type === 'enemy' && bosses.has(effect.to.id)) return 2
  if (['sword', 'mountain', 'trap', 'enemy-cast'].includes(effect.kind)) return 3
  if (effect.kind === 'attack') return 4
  return effect.kind === 'burn' ? 6 : 5
}

export function getEffectDetails(effects: readonly BattleEffect[], bosses: ReadonlySet<number>) {
  const details = new Map<string, EffectDetail>()
  const detailedByTick = new Map<number, number>()
  const volleyFlights = new Set<string>()
  const detailedLandings = new Set<string>()
  const ordered = effects.map(effect => ({ effect, priority: effectPriority(effect, bosses) })).sort((a,b) => a.priority - b.priority)
  for (const { effect, priority } of ordered) {
    const isVolley = effect.kind === 'sword' || effect.kind === 'mountain' || effect.kind === 'legacy' ||
      (effect.kind === 'attack' && effect.role === 'mage')
    const source = effect.from.type === 'pad' ? effect.from.padId : effect.from.type
    const volley = isVolley ? `${effect.tick}:${source}:${effect.kind}` : undefined
    const target = effect.to.type === 'cell' || effect.to.type === 'enemy' ? effect.to.cell : undefined
    const landing = volley != null && target != null ? `${volley}:${target}` : undefined
    const count = detailedByTick.get(effect.tick) ?? 0
    const detailed = priority < 2 || (priority < 6 && count < DETAILED_EFFECTS_PER_TICK &&
      (landing == null || !detailedLandings.has(landing)))
    const launch = detailed && (volley == null || !volleyFlights.has(volley))
    if (detailed) {
      detailedByTick.set(effect.tick, count + 1)
      if (landing != null) detailedLandings.add(landing)
    }
    if (launch && volley != null) volleyFlights.add(volley)
    details.set(effect.id, { detailed, launch })
  }
  return details
}

function GroundSeal() {
  return <g transform="scale(1,.42)" fill="none">
    <circle r="31" className="sect-vfx-seal-outer" />
    <circle r="25" className="sect-vfx-seal-line" strokeDasharray="17 3 3 3" />
    <path className="sect-vfx-seal-line" d="M0 -27 27 0 0 27 -27 0Z M-18 -18H18V18H-18Z" />
    <path className="sect-vfx-hot-line" d="M-37 0 -32 -4 -28 0 -32 4Z M37 0 32 -4 28 0 32 4Z M0 -37 4 -32 0 -28 -4 -32Z M0 37 4 32 0 28 -4 32Z" />
  </g>
}

export function BattleGround({ effect, to }: Pick<PositionedEffect, 'effect' | 'to'>) {
  const style = visualStyle(effect)
  const ritual = ['array', 'seal', 'tonic', 'heal', 'guard', 'legacy', 'mountain', 'frost', 'thunder'].includes(style)
  const shock = style === 'quake' || style === 'mountain' || style === 'thunder'
  if (!ritual && !shock && (style !== 'fire' || effect.kind === 'burn') && style !== 'rain') return null
  return <g transform={translate(to)} className="sect-vfx" data-style={style} style={variables(style, timing(effect, style))}>
    <g className="sect-vfx-ground">
      <ellipse rx={shock ? 47 : 36} ry={shock ? 19 : 14} className="sect-vfx-pool" />
      {ritual && <GroundSeal />}
      {shock && <path className="sect-vfx-cracks" d="M-35 3 -20 1 -13 5 -3 -1 6 1 15 -6 30 -5 M-13 5 -19 12 -30 14 M6 1 15 5 13 10 27 13 M-3 -1 1 -6 -4 -12" />}
      {shock && <ellipse rx="41" ry="15" className="sect-vfx-shockwave" />}
    </g>
  </g>
}

function Blade() {
  return <image href={art + 'spirit-blade.webp'} x="-64" y="-13" width="83" height="29" />
}

function Talisman() {
  return <g transform="rotate(-12)">
    <path d="M-7 -13 6 -12 8 -7 6 12 -6 11 -8 7Z" fill="var(--sect-fx-shade)" stroke="var(--sect-fx-color)" strokeWidth="1.5" />
    <path d="M-5 -11 4 -10 6 -7 4 8 1 11 -5 9 -6 5Z" fill="var(--sect-fx-light)" />
    <path d="M-3 -7 2 -7 -1 -4 4 -4 -1 0 2 0 -2 3 2 4 -1 7 M-4 2 -2 0 M1 -1 4 1" fill="none" stroke="#973c42" strokeWidth="1.3" />
    <path d="M-4 10 -4 16 -1 12 M3 10 2 14 5 12" fill="var(--sect-fx-color)" />
  </g>
}

function Orb({ style }: { style: Style }) {
  if (style === 'fire') {
    return <image href={art + 'spirit-comet.webp'} x="-64" y="-15" width="84" height="32" />
  }
  return <>
    <ellipse rx="22" ry="12" className="sect-vfx-pool" />
    <circle r="6.5" fill="var(--sect-fx-shade)" stroke="var(--sect-fx-color)" strokeWidth="2" />
    <path d="M-3 0 0 -4 4 0 0 4Z" fill="var(--sect-fx-light)" />
    <path className="sect-vfx-hot-line" d="M-15 -5 -10 -4 M-21 1 -12 1 M-15 6 -11 5" />
  </>
}

function Projectile({ from, to, style, at }: { from: Point; to: Point; style: Style; at: number }) {
  const deltaX = to.x - from.x
  const distance = Math.hypot(deltaX, to.y - from.y)
  if (distance < 8 && style !== 'rain') return null
  const top = Math.min(from.y, to.y)
  const arc = style === 'rain'
    ? `M${to.x - 64} ${to.y - 119} Q${to.x - 40} ${to.y - 76} ${to.x} ${to.y - 14}`
    : `M${from.x} ${from.y - 27} Q${from.x + deltaX * .52} ${top - Math.min(72, 23 + distance * .27)} ${to.x} ${to.y - 19}`
  const blades = style === 'blade' || style === 'rain'
  return <g className="sect-vfx-flight">
    <path className="sect-vfx-wake" d={arc} pathLength="1" />
    {(blades ? [-1, 1, 0] : [0]).map((trail, index) => <g key={trail}
      className={trail === 0 ? 'sect-vfx-projectile' : 'sect-vfx-projectile sect-vfx-echo'}
      style={{ offsetPath: `path('${arc}')`, '--sect-fx-flight': at * (.82 + index * .09) / 1000 + 's' } as CSSProperties}>
      <g transform={`translate(${trail * -9},${trail * 7}) scale(${trail ? .65 : style === 'rain' ? 1.5 : 1})`}>
        {blades ? <Blade /> : style === 'seal' ? <Talisman /> : <Orb style={style} />}
      </g>
    </g>)}
  </g>
}

const shards = [
  [-30, -9, -11, -11, -76], [-19, -25, -8, -12, -41], [-9, -38, -3, -14, -15],
  [12, -33, 5, -13, 21], [26, -23, 10, -9, 51], [31, -8, 12, -3, 79], [5, 7, 2, 5, 151],
]

function Shards({ rocky, defeated }: { rocky: boolean; defeated?: boolean }) {
  return <g transform="translate(0,-15)" className="sect-vfx-shards">
    {shards.map(([x, y, dx, dy, angle], i) => <g key={angle} transform={`translate(${x},${y})`} className={i > 3 ? 'sect-vfx-extra' : undefined}>
      <g className="sect-vfx-shard" style={{ '--sect-fx-x': dx + 'px', '--sect-fx-y': dy + 'px' } as CSSProperties}>
        <path transform={`rotate(${angle}) scale(${defeated ? 1.25 : 1})`} className={rocky ? 'sect-vfx-rubble' : 'sect-vfx-spark'}
          d={rocky ? 'M-4 0 -3 -5 1 -8 5 -5 3 0Z' : 'M0 -8 2 0 0 3 -2 0Z'} />
      </g>
    </g>)}
  </g>
}

function Impact({ style, effect, reverse }: { style: Style; effect: BattleEffect; reverse: boolean }) {
  const existingArt = effect.kind === 'sword' || effect.kind === 'guard' || effect.kind === 'legacy' || effect.kind === 'mountain'
  if (existingArt) {
    const large = style === 'mountain' || style === 'rain'
    return <>
      <image className="sect-vfx-manifest" href={art + 'fx-' + effect.kind + '.webp'} x={large ? -69 : -48} y={large ? -104 : -82}
        width={large ? 138 : 96} height={large ? 111 : 87} preserveAspectRatio="xMidYMax meet" />
      {style === 'guard' && <path className="sect-vfx-dome sect-vfx-hot-line" d="M-34 -4C-34 -31 -18 -60 0 -66 18 -60 34 -31 34 -4" />}
    </>
  }
  switch (style) {
    case 'blade':
      return <g transform={reverse ? 'scale(-1 1)' : undefined}>
        <path className="sect-vfx-blade-slash" d="M-37 0Q8 -13 28 -49 23 -11 -14 3 -27 8 -37 0Z" />
        <path className="sect-vfx-glint" d="M-32 0Q11 -14 28 -49 22 -21 -6 -7L-30 3Z" />
        <path className="sect-vfx-hot-line" d="M-21 -16Q8 -24 15 -37 M-4 4Q21 -6 26 -21" />
      </g>
    case 'fire':
      return <>
        <g transform="translate(-2,-17) rotate(112)">
          <image className="sect-vfx-manifest" href={art + 'spirit-comet.webp'} x="-48" y="-16" width="65" height="30" />
        </g>
        <g className="sect-vfx-extra" transform="translate(1,-14) rotate(66)">
          <image className="sect-vfx-manifest" href={art + 'spirit-comet.webp'} x="-40" y="-10" width="52" height="23" opacity=".62" />
        </g>
        <path fill="none" stroke="var(--sect-fx-color)" strokeWidth="1.5" opacity=".72"
          d="M-24 -6Q-18 -16 -20 -24 M14 -10Q21 -19 22 -26 M8 -34 12 -40 M-7 -40 -9 -44" />
      </>
    case 'quake': case 'hostile':
      return <g transform={reverse ? 'scale(-1 1)' : undefined}>
        {style === 'quake' && <image className="sect-vfx-manifest" href={art + 'spirit-shatter.webp'} x="-48" y="-55" width="96" height="60" />}
        <path className="sect-vfx-impact-swipe" d="M-40 -24Q-22 -38 11 -14L38 -5 14 -4Q-18 -18 -40 -24Z M-33 -11Q-15 -16 8 -7L22 1 7 2Z" />
        <path className="sect-vfx-glint" d="M-29 -27Q-1 -27 20 -11L35 -6Q3 -13 -29 -27Z" />
        <path className="sect-vfx-hot-line" d="M-2 -12 6 -25 M8 -7 23 -3 M4 -17 17 -26" />
      </g>
    case 'seal':
      return <g transform="translate(0,-29)">
        <path className="sect-vfx-seal-line" fill="none" d="M0 -24 20 0 0 24 -20 0Z M-17 -12H17V12H-17Z" />
        <g transform="scale(1.2)"><Talisman /></g>
      </g>
    case 'array': case 'frost': case 'heal': case 'tonic': case 'siphon':
      return <g className="sect-vfx-aurora">
        {(style === 'heal' || style === 'tonic') && <image className="sect-vfx-manifest" href={art + 'spirit-lotus.webp'}
          x="-39" y="-41" width="78" height="49" />}
        <path d="M-24 -2Q-27 -21 -17 -41Q-18 -17 -11 -6Q-6 -19 -7 -43Q3 -30 1 -12Q12 -27 16 -42Q14 -20 10 -9Q22 -15 25 -29Q25 -7 16 -2Z" />
        <path className="sect-vfx-hot-line" d="M-19 -2Q-23 -19 -16 -34 M-4 -10Q0 -24 -2 -35 M13 -3Q20 -10 21 -19" />
        {style === 'heal' && <path className="sect-vfx-plus" d="M-4 -36H4V-29H11V-22H4V-15H-4V-22H-11V-29H-4Z" />}
        {style === 'tonic' && <path className="sect-vfx-hot-line" d="M-8 -22 0 -30 8 -22 M-10 -31 0 -41 10 -31" />}
        {style === 'frost' && <path className="sect-vfx-crystal" d="M-23 -2 -25 -19 -15 -26 -11 -7Z M-9 -3 -5 -26 4 -37 11 -18 6 -2Z M12 -4 18 -20 24 -16 20 -3Z" />}
      </g>
    case 'thunder':
      return <g>
        <path className="sect-vfx-bolt" d="M8 -104 -9 -68 6 -69 -13 -41 3 -42 -8 -2 17 -45 5 -45 28 -78 9 -77 22 -102Z" />
        <path className="sect-vfx-hot-line" d="M6 -74 -19 -67 -26 -49 M6 -46 28 -42 32 -27 M-5 -25 -24 -22 -29 -14" />
      </g>
  }
}

export function BattleFlare({ effect, from, to, displaced, valueAt, detail }: PositionedEffect & { valueAt: Point; detail?: EffectDetail }) {
  const style = visualStyle(effect)
  const delay = timing(effect, style)
  const launch = detail?.launch && ['blade', 'fire', 'seal', 'tonic', 'heal', 'rain', 'guard', 'array', 'siphon'].includes(style)
  const hasNumbers = (effect.damage ?? 0) > 0 || (effect.healing ?? 0) > 0
  const amount = effect.damage ?? effect.healing ?? 0
  return <g className="sect-vfx" data-style={style} data-kind={effect.kind} style={variables(style, delay)}>
    {launch && <Projectile style={style} from={displaced ?? from} to={to} at={delay} />}
    <g transform={translate(to)}>
      <g className="sect-vfx-impact">
        <ellipse cy="-17" rx={detail?.detailed ? 28 : 16} ry={detail?.detailed ? 23 : 15} className="sect-vfx-pool" />
        {detail?.detailed ? <>
          <Impact style={style} effect={effect} reverse={from.x > to.x} />
          <Shards rocky={style === 'quake' || style === 'mountain'} defeated={effect.defeated} />
        </> : <path className="sect-vfx-spark" d="M-5 -20 0 -27 5 -20 0 -16Z M-9 -22 -7 -26 -6 -22Z" opacity=".74" />}
        {effect.sunderHit && <g className="sect-sunder-hit" transform="translate(16,-28)">
          <title>破阵式 · 穿盾</title>
          <path d="M0 -11 9 -8 8 1Q7 6 0 11Q-8 6 -9 1L-10 -8Z" />
          <path d="M-14 8 -2 -3 -4 -4 13 -10 6 2 5 -2Z" />
        </g>}
      </g>
    </g>
    {hasNumbers && <g transform={translate(valueAt)}><text x={effect.kind === 'burn' ? 13 : 0}
        y={effect.healing ? -39 : detail?.detailed || effect.to.type !== 'enemy' ? -34 : -23 - (effect.to.id % 4) * 7}
        className="sect-vfx-value" data-defeated={effect.defeated} data-heal={Boolean(effect.healing)}>
        {effect.healing ? '+' : '−'}{Math.round(amount * 10) / 10}
      </text></g>}
  </g>
}
