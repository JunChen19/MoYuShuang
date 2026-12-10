import type { CSSProperties, KeyboardEvent } from 'react'
import { ROLE_INFO } from './model'
import type { Role } from './model'
import type { BattleEffect, BattleEffectPoint, BattleEnemy, BattleState, BattleUnit } from './combat'
import { CELLS, PADS, ENEMY_NAMES, LANE_NAMES } from './combat-data'
import { BOSS_ENCOUNTERS, getPreview, getSkillCells } from './combat'
import { ARRAY_DAMAGE_BONUS, getArrayAuras, HASTE_INTERVAL_FACTOR, MARK_DAMAGE_BONUS } from './support'
import { isFrosted } from './synergy'
import './battlefield.css'

type Props = {
  state: BattleState
  onPad: (padId: number) => void
  onCell: (cellId: number) => void
  onUnit: (discipleId: string) => void
  selectedPad?: number | null
  highlightedCells?: readonly number[]
  previewCells?: readonly number[]
  targetMode?: 'cell' | 'unit' | null
  selectedCell?: number | null
  showSupportCoverage?: boolean
}

type Point = { x: number; y: number }

const art = import.meta.env.BASE_URL + 'sect/art/'
const gate = { x: 91, y: 44 }
const roles: Record<Role, { mark: string; color: string }> = {
  sword: { mark: '剑', color: '#a7ecff' },
  mage: { mark: '法', color: '#ffae82' },
  body: { mark: '体', color: '#ffca8b' },
  array: { mark: '阵', color: '#adffce' },
  talisman: { mark: '符', color: '#ffba74' },
  alchemist: { mark: '丹', color: '#e9c2fe' },
}
const spellColors: Partial<Record<BattleEffect['kind'], string>> = {
  sword: '#a7edff', mountain: '#ffe2a0', guard: '#80f1ff', legacy: '#fff1aa',
  'enemy-attack': '#ff946f', 'enemy-cast': '#ff946f',
  mark: '#ffa9dd', haste: '#c4c8ff', rescue: '#ffec9c', burn: '#ffac61',
}
const enemyHeight = { mob: 51, shield: 64, breaker: 67, boss: 85, runner: 55, warden: 72, siege: 82 }
const enemyWidth = { mob: 94, shield: 94, breaker: 94, boss: 94, runner: 81, warden: 98, siege: 116 }
const enemyBarWidth = { mob: 27, shield: 35, breaker: 35, boss: 47, runner: 28, warden: 38, siege: 45 }

const supportLegend = [
  ['array', '阵', `增幅阵 · 覆盖友方普攻伤害 +${ARRAY_DAMAGE_BONUS * 100}% 起`],
  ['mark', '破', `破抗印 · 受伤 +${MARK_DAMAGE_BONUS * 100}% 起，削弱护盾和镇符卫法抗`],
  ['haste', '速', `提速丹 · 普攻间隔 −${Math.round((1 - HASTE_INTERVAL_FACTOR) * 100)}%`],
  ['rescue', '救', '救急丹 · 自动治疗低血量友方'],
] as const

const combatStatuses = {
  frost: { mark: '霜', label: '寒锋印 · 可触发寒霜连携' },
  burn: { mark: '灼', label: '灼烧 · 持续受到火焰伤害' },
  barrier: { mark: '盾', label: '护罩 · 吸收伤害' },
  charger: { mark: '冲', label: '冲锋 · 读条时标出冲锋目标' },
  siphon: { mark: '汲', label: '汲盾 · 从弟子护罩汲取力量' },
  guardian: { mark: '卫', label: '受护 · 有护卫存活时获得保护' },
  escort: { mark: '护', label: '护卫 · 存活时保护首领' },
} as const

type CombatStatus = keyof typeof combatStatuses

function StatusSeal({ kind, x, y, title }: { kind: CombatStatus; x: number; y: number; title?: string }) {
  const { mark, label } = combatStatuses[kind]
  return <g className="sect-status-seal" data-status={kind} transform={`translate(${x},${y})`}>
    <title>{title ?? label}</title>
    <path d="M-6 -9 H6 L10 -4 V5 L5 9 H-5 L-10 5 V-4Z" />
    <text y="4">{mark}</text>
  </g>
}

export function SupportLegend({ showCoverage, onCoverageChange }: {
  showCoverage: boolean
  onCoverageChange: (show: boolean) => void
}) {
  return <div className="sect-support-legend" aria-label="辅助效果图例">
    <div className="sect-support-legend-items">
      {supportLegend.map(([kind, mark, label]) => <span key={kind}>
        <b className="sect-support-key" data-support={kind} aria-hidden="true">{mark}</b>{label}
      </span>)}
    </div>
    <label><input type="checkbox" checked={showCoverage} onChange={event => onCoverageChange(event.target.checked)} />显示辅助覆盖</label>
  </div>
}

function SupportBadge({ kind, x, y }: { kind: typeof supportLegend[number][0]; x: number; y: number }) {
  const entry = supportLegend.find(entry => entry[0] === kind)!
  return <g className="sect-support-badge" data-support={kind} transform={`translate(${x},${y})`}>
    <title>{entry[2]}</title>
    {kind === 'mark' ? <path d="M0 -9 9 0 0 9 -9 0 Z" />
      : kind === 'haste' ? <path d="M-10 -7 H5 L10 0 5 7 H-10 L-5 0Z" />
        : kind === 'array' ? <path d="M-6 -8 H6 L10 0 6 8 H-6 L-10 0Z" />
          : <rect x="-9" y="-8" width="18" height="16" rx="4" />}
    <text y="3.5">{entry[1]}</text>
  </g>
}

const routes = [0, 4, 8].map(start => [start, start + 1, start + 2, start + 3, 12])
const paths = [...routes.map(ids => ids.map(id => CELLS[id])), [CELLS[12], CELLS[13], CELLS[14], gate]]
const lanes = ['北路', '中路', '南路']
const depthOffsets = [0, 10, -10, 20, -20]
const lateralOffsets = [0, -13, 13, -19, 19]

const project = (p: Point): Point => ({ x: p.x * 7.2, y: p.y * 3.8 + 30 })
const position = (p: Point) => p.x + ',' + p.y

function streetOutline(points: Point[]) {
  const left: Point[] = []
  const right: Point[] = []
  const widths = [8, 11, 9, 13, 10, 8, 10, 12, 9]

  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const dx = b.x - a.x
    const dy = b.y - a.y
    const length = Math.hypot(dx, dy)
    const steps = Math.ceil(length / 10)
    for (let j = 0; j <= steps; j++) {
      const x = a.x + dx * j / steps
      const y = a.y + dy * j / steps
      const near = widths[(i * 3 + j) % widths.length]
      const far = widths[(i * 6 + j + 3) % widths.length]
      left.push({ x: x - near * dy / length, y: y + near * dx / length })
      right.push({ x: x + far * dy / length, y: y - far * dx / length })
    }
  }

  return 'M' + [...left, ...right.reverse()].map(position).join(' L') + 'Z'
}

const streetShapes = paths.map(points => streetOutline(points.map(project)))

function enemyPosition(enemy: Pick<BattleEnemy, 'id' | 'cell' | 'progress'>) {
  const cell = CELLS[enemy.cell]
  const next = cell.next === null ? gate : CELLS[cell.next]
  const fraction = Math.min(1, Math.max(0, enemy.progress))
  const point = project({ x: cell.x + (next.x - cell.x) * fraction, y: cell.y + (next.y - cell.y) * fraction })
  const slot = enemy.id % depthOffsets.length
  return { x: point.x + lateralOffsets[slot], y: point.y + depthOffsets[slot] }
}

function effectPoint(point: BattleEffectPoint): Point {
  switch (point.type) {
    case 'pad': return project(PADS[point.padId])
    case 'cell': return project(CELLS[point.cell])
    case 'gate': return project(gate)
    case 'enemy': return enemyPosition(point)
  }
}

function activate(e: KeyboardEvent<SVGGElement>, call: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    call()
  }
}

function HealthBar({ hp, maxHp, y, width, enemy = false, barrier = 0 }: {
  hp: number; maxHp: number; y: number; width: number; enemy?: boolean; barrier?: number
}) {
  return <g transform={`translate(${-width / 2},${y})`} className={enemy ? 'sect-health sect-health-enemy' : 'sect-health'}>
    <rect width={width} height="5" rx="2.5" />
    <rect width={width * Math.max(0, Math.min(1, hp / maxHp))} height="3" x="0" y="1" rx="1.5" className="sect-health-fill" />
    {barrier > 0 && <path d={`M0 -2 H${width * Math.min(1, barrier / maxHp)}`} className="sect-health-barrier">
      <title>{`护罩 ${Math.ceil(barrier)} 点`}</title>
    </path>}
  </g>
}

function ShrineGate() {
  return <g transform={`translate(${position(project(gate))})`} aria-hidden="true">
    <path className="sect-gate-threshold" d="M-20 2 Q0 -15 20 2 Q0 17 -20 2Z M-14 2 Q0 -9 14 2" />
    <text y="30" className="sect-map-label sect-gate-label">山门</text>
  </g>
}

function PadStone({ selected, hinted, occupied, id }: {
  selected: boolean; hinted: boolean; occupied: boolean; id: number
}) {
  return <>
    <ellipse cy="8" rx="28" ry="12" fill="#162a25" opacity=".42" />
    <path d="M-24 -2 -17 10 -8 15 H8 L18 10 24 -2Z" fill="#4a5950" stroke="#253c35" strokeWidth="1.6" />
    <path d="M-24 -2 -15 -11 H15 L24 -2 15 9 H-15Z" fill="#8c967b" stroke="#576b5e" strokeWidth="1.5" />
    <path d="M-24 -2 -15 -11 H15 L24 -2 15 9 H-15Z" fill="url(#sect-stone-texture)" opacity=".48" />
    <path d="M-21 -3 -13 6 H13 L21 -3 M-10 9 V13 M10 9 V13" fill="none" stroke="#a3ad91" strokeWidth="1.1" opacity=".6" />
    <ellipse cy="-1" rx="15" ry="6.5" fill="none" stroke={hinted ? '#fff2ad' : '#4b6355'} strokeWidth="1.4" strokeDasharray={hinted ? '3 2' : undefined} />
    {selected && <ellipse cy="-1" rx="28" ry="14" fill="#ffeaa32b" stroke="#fff0ad" strokeWidth="2.4" />}
    {!occupied && <text y="4" className="sect-map-seal sect-pad-number">{id + 1}</text>}
  </>
}

function DiscipleFigure({ unit, casting, hit, targetRight }: { unit: BattleUnit; casting: boolean; hit: boolean; targetRight: boolean }) {
  const role = unit.disciple.role
  const { mark, color } = roles[role]
  const guard = unit.barrier > 0
  const legacy = unit.legacyTicks > 0
  return <g className="sect-actor" data-role={role} data-casting={casting} data-hit={hit} style={{ '--sect-actor-color': color } as CSSProperties}>
    {legacy && <path className="sect-legacy-aura" d="M0 -8 -20 -31 0 -64 20 -31 Z" />}
    {guard && <path className="sect-guard-aura" d="M-28 -5 Q-33 -40 0 -61 Q33 -40 28 -5" />}
    <ellipse cy="-1" rx="20" ry="6" fill="#102d27" opacity=".45" />
    <g transform={casting && targetRight ? 'scale(-1 1)' : undefined}>
      <image className="sect-disciple-art" href={art + role + '.webp'} opacity={casting ? 0 : 1}
        x="-43" y="-67" width="86" height="65" preserveAspectRatio="xMidYMax meet" />
      <image className="sect-disciple-art" href={art + role + '-action.webp'} opacity={casting ? 1 : 0}
        x="-48" y="-61" width="96" height="59" preserveAspectRatio="xMidYMax meet" />
    </g>
    <circle cx="25" cy="-9" r="8" className="sect-actor-seal" />
    <text x="25" y="-5.2" className="sect-map-seal sect-actor-mark">{mark}</text>
    {guard && <StatusSeal kind="barrier" x={-27} y={-8} title={`护罩 ${Math.ceil(unit.barrier)} 点`} />}
    <HealthBar hp={unit.hp} maxHp={unit.maxHp} y={10} width={39} barrier={unit.barrier} />
  </g>
}

function EnemyFigure({ enemy, point, tick, striking }: { enemy: BattleEnemy; point: Point; tick: number; striking: boolean }) {
  const height = enemyHeight[enemy.kind]
  const barWidth = enemyBarWidth[enemy.kind]
  const width = enemyWidth[enemy.kind]
  const marked = (enemy.markTicks ?? 0) > 0
  const hit = tick - enemy.lastHitTick < 2
  const controlled = enemy.controlTicks > 0
  const casting = enemy.castTicks > 0
  const frosted = isFrosted(enemy, tick)
  const burning = (enemy.burnUntil ?? -1) >= tick
  const variant = enemy.bossVariant
  const siphonShield = (enemy.bossShieldTicks ?? 0) > 0
  const status = [
    marked && '破抗印',
    frosted && '寒锋印',
    burning && '灼烧',
    enemy.escort && '首领护卫',
    casting && '正在读条',
    casting && enemy.bossTargetPad != null && `冲锋目标为 ${enemy.bossTargetPad + 1} 号阵台`,
    enemy.bossProtected && '受护卫保护',
    variant === 'guardian' && !enemy.bossProtected && '护阵已解除',
    siphonShield && '汲取护罩生效',
  ].filter(Boolean)
  const name = variant ? BOSS_ENCOUNTERS[variant].name : ENEMY_NAMES[enemy.kind]
  return <g className="sect-actor sect-map-enemy" style={{ transform: `translate(${point.x}px,${point.y}px)` }}
    data-hit={hit} data-casting={casting} data-controlled={controlled} data-encounter={variant}
    role="img" aria-label={[name, ...status].join('，')}>
    <ellipse rx={barWidth * .48} ry="5" fill="#152a24" opacity=".55" />
    {variant === 'guardian' && <ellipse className="sect-guardian-ward" data-protected={Boolean(enemy.bossProtected)}
      rx="38" ry="13" />}
    {enemy.escort && <ellipse className="sect-escort-ring" rx={barWidth * .57} ry="8" />}
    {marked && <path className="sect-support-mark-ring" d={`M0 -8 ${barWidth * .65} 0 0 8 ${-barWidth * .65} 0Z`} />}
    {controlled && <ellipse className="sect-enemy-controlled" rx={barWidth * .57} ry="7" />}
    {frosted && <path className="sect-frost-shards" d="M-17 3 -21 -5 -15 -3 -12 4 M12 4 16 -5 22 -7 19 3" />}
    {burning && <path className="sect-burn-embers" d="M-18 -8 -21 -14 -16 -16 -14 -12 Z M17 -8 15 -12 20 -17 22 -12Z" />}
    {casting && <ellipse className="sect-enemy-cast-ring" rx={barWidth * .7} ry="9" />}
    <g className="sect-enemy-pose" data-moving={!controlled && !casting && !striking}
      style={{ animationDelay: -(enemy.id % 7) * 89 + 'ms' }}>
      <image className="sect-enemy-art" href={art + enemy.kind + '.webp'} opacity={casting || striking ? 0 : 1}
        x={-width / 2} y={-height} width={width} height={height} preserveAspectRatio="xMidYMax meet" />
      <image className="sect-enemy-art" href={art + enemy.kind + '-action.webp'} opacity={casting || striking ? 1 : 0}
        x={-(width + 6) / 2} y={-height} width={width + 6} height={height} preserveAspectRatio="xMidYMax meet" />
    </g>
    {enemy.shielded && <path className="sect-enemy-shield" d={`M-19 -5 Q-31 ${-height * .43} -13 ${-height * .75}`} />}
    {siphonShield && <path className="sect-siphon-shield" d="M-29 -6 Q-40 -44 0 -69 Q40 -44 29 -6" />}
    <HealthBar hp={enemy.hp} maxHp={enemy.maxHp} y={-height - 7} width={barWidth} enemy />
    {variant && <StatusSeal kind={variant} x={0} y={-height + 11}
      title={variant === 'guardian' && !enemy.bossProtected ? '护阵已解除' : undefined} />}
    {enemy.escort && <StatusSeal kind="escort" x={barWidth / 2 + 11} y={-height - 5} />}
    {marked && <SupportBadge kind="mark" x={-barWidth / 2 - 10} y={-height - 5} />}
    {frosted && <StatusSeal kind="frost" x={-barWidth / 2 - 10} y={-height + (marked ? 16 : -5)} />}
    {burning && <StatusSeal kind="burn" x={barWidth / 2 + 11} y={-height + (casting || enemy.escort ? 23 : -5)} />}
    {siphonShield && <StatusSeal kind="barrier" x={-barWidth / 2 - 10} y={-height + (frosted || marked ? 36 : -5)}
      title="汲取护罩 · 暂时降低所受伤害" />}
    {casting && <g className="sect-enemy-alarm"  transform={`translate(${barWidth / 2 + 9},${-height + 2})`}>
      <path d="M0 -10 9 6 H-9Z" />
      <text y="4" className="sect-map-seal">!</text>
    </g>}
  </g>
}

function ChargeTelegraph({ enemy, from }: { enemy: BattleEnemy; from: Point }) {
  const pad = enemy.bossTargetPad == null ? undefined : PADS[enemy.bossTargetPad]
  const road = project(CELLS[enemy.cell])
  const target = pad ? project(pad) : road
  const line = `M${from.x} ${from.y - 28} L${position(road)} L${position(target)}`
  return <g className="sect-charge-telegraph" data-encounter="charger">
    <title>{pad ? `冲锋目标 · ${pad.id + 1} 号阵台` : '冲锋目标 · 道格'}</title>
    <path className="sect-charge-backdrop" d={line} />
    <path className="sect-charge-line" d={line} />
    <path className="sect-charge-cell" d="M0 -13 20 0 0 13 -20 0Z" transform={`translate(${position(road)})`} />
    {pad && <g transform={`translate(${position(target)})`}>
      <ellipse className="sect-charge-cell" rx="32" ry="15" />
      <path className="sect-charge-reticle" d="M-13 -8 -7 -3 M13 -8 7 -3 M-13 8 -7 3 M13 8 7 3" />
    </g>}
  </g>
}

function SiphonLink({ from, to, preview = false }: { from: Point; to: Point; preview?: boolean }) {
  const end = { x: to.x, y: to.y - 29 }
  const control = { x: (from.x + end.x) / 2, y: Math.min(from.y, end.y) - 16 }
  const angle = Math.atan2(end.y - control.y, end.x - control.x) * 180 / Math.PI
  const line = `M${from.x} ${from.y - 13} Q${position(control)} ${position(end)}`
  return <g className="sect-siphon-link" data-preview={preview}>
    <path className="sect-siphon-track" d={line} />
    <path className="sect-siphon-current" d={line} />
    <path className="sect-siphon-arrow" d="M-9 -4 0 0 -9 4Z" transform={`translate(${position(end)}) rotate(${angle})`} />
  </g>
}

function BattleFlare({ effect }: { effect: BattleEffect }) {
  const from = effectPoint(effect.from)
  const to = effectPoint(effect.to)
  const mid = (from.x + to.x) / 2
  const arc = `M${from.x} ${from.y - 22} Q${mid} ${Math.min(from.y, to.y) - 55} ${to.x} ${to.y - 13}`
  const kind = effect.kind
  const role = effect.role
  const siphon = kind === 'enemy-cast' && effect.bossVariant === 'siphon'
  const color = kind === 'trap' ? effect.trapType === 'frost' ? '#b2e5f5' : '#f1cd83' : siphon ? '#c7b9ff' : spellColors[kind] ?? (role ? roles[role].color : '#ffd88f')
  const displaced = effect.displacedFrom && effectPoint(effect.displacedFrom)
  return <g className="sect-fx" data-kind={kind} data-role={role} style={{ '--sect-fx-color': color } as CSSProperties}>
    {(kind === 'sword' || kind === 'mountain' || kind === 'guard' || kind === 'legacy') && <g transform={`translate(${position(to)})`}>
      <ellipse rx={kind === 'guard' ? 35 : 24} ry="8" className="sect-fx-halo" />
      <image className="sect-spell-impact" href={art + 'fx-' + kind + '.webp'}
        x={kind === 'sword' ? -60 : -44} y={kind === 'guard' ? -76 : -80}
        width={kind === 'sword' ? 92 : 88} height="86" preserveAspectRatio="xMidYMax meet" />
    </g>}
    {(kind === 'attack' || kind === 'talisman' || kind === 'tonic') && <>
      {role !== 'body' && <path className="sect-fx-trail" d={arc} pathLength="1" />}
      {(role === 'sword' || role === 'mage') && <path className="sect-fx-trail-glow" d={arc} pathLength="1" />}
      <g transform={`translate(${position(to)})`}>
        {role === 'sword' && <>
          <path className="sect-fx-slash" d="M-25 -3 Q1 -9 21 -41 Q14 -10 -12 1Z" />
          <path className="sect-fx-stroke" d="M-30 -11 Q-2 -16 12 -38 M-2 -4 Q10 -8 19 -22" />
        </>}
        {role === 'mage' && <><ellipse rx="23" ry="9" className="sect-fx-halo" />
          <path className="sect-fx-flame" d="M-12 1 Q-21 -11 -8 -25 Q-10 -14 -2 -13 Q-5 -26 6 -38 Q6 -29 12 -21 Q23 -5 11 1Z" /></>}
        {(role === 'sword' || role === 'mage') && <g className="sect-fx-sparks">
          <path d="m-22 -16 4 -6 1 5 -4 4Z m28 -34 2 -5 3 3 -3 5Z m10 24 5 -4 2 3 -5 5Z" />
          <circle cx="-14" cy="-31" r="2" /><circle cx="20" cy="-41" r="1.8" /><circle cx="28" cy="-13" r="1.4" />
        </g>}
        {role === 'body' && <><ellipse rx="25" ry="10" className="sect-fx-halo" />
          <path className="sect-fx-stroke" d="M-26 -7 -18 -4 M-9 -1 0 3 10 -1 M17 -4 27 -7" /></>}
        {role === 'array' && <><ellipse rx="19" ry="8" className="sect-fx-halo" />
          <path className="sect-fx-stroke" d="M-16 0 0 -6 16 0 0 6Z" /></>}
        {role === 'talisman' && <><ellipse rx="19" ry="8" className="sect-fx-halo" />
          <rect x="-6" y="-28" width="12" height="19" rx="1" className="sect-fx-paper" />
          <path className="sect-fx-ink" d="M0 -25 V-12 M-3 -22 H3 M-3 -17 H3" /></>}
        {role === 'alchemist' && <><ellipse rx="22" ry="8" className="sect-fx-halo" />
          <circle cy="-31" r="8" className="sect-fx-tonic" /><path className="sect-fx-stroke" d="M0 -35 V-27 M-4 -31 H4" /></>}
      </g>
    </>}
    {kind === 'array' && <>
      {displaced && <path className="sect-fx-trail" pathLength="1" d={`M${displaced.x} ${displaced.y} Q${(displaced.x + to.x) / 2} ${Math.min(displaced.y, to.y) - 24} ${to.x} ${to.y}`} />}
      <g transform={`translate(${position(to)})`}>
        <ellipse rx="24" ry="11" className="sect-fx-halo" />
        <path className="sect-fx-stroke" d="M-21 0 0 -8 21 0 0 8Z M-15 0 H15 M0 -5 V5" />
      </g>
    </>}
    {kind === 'trap' && <g transform={`translate(${position(from)})`}>
      <ellipse className="sect-fx-halo" rx="35" ry="17" />
      <path className="sect-fx-stroke" d={effect.trapType === 'frost'
        ? 'M-24 0 H24 M0 -15 V15 M-16 -10 16 10 M-16 10 16 -10'
        : 'M3 -35 -8 -12 3 -12 -4 7 19 -20 7 -20 13 -35Z'} />
    </g>}
    {kind === 'burn' && <g transform={`translate(${position(to)})`}>
      <path className="sect-burn-embers" d="M-12 -6 Q-19 -17 -8 -24 Q-10 -15 -4 -14 Q-5 -24 4 -31 Q3 -23 9 -19 Q17 -11 10 -6Z" />
    </g>}
    {(kind === 'mark' || kind === 'haste' || kind === 'rescue') && <>
      <path className="sect-support-cast" d={arc} />
      <g transform={`translate(${position(to)})`}>
        <SupportBadge kind={kind} x={0} y={-35} />
        {effect.healing !== undefined && <text y="-22" className="sect-fx-damage sect-support-heal">+{Math.round(effect.healing)}</text>}
      </g>
    </>}
    {siphon && effect.from.type === 'pad' && <SiphonLink from={from} to={to} />}
    {!siphon && (kind === 'enemy-attack' || kind === 'enemy-cast') && <>
      <path className="sect-fx-trail" d={arc} pathLength="1" />
      <g transform={`translate(${position(to)})`}>
        <ellipse rx="22" ry="8" className="sect-fx-halo" />
        <path className="sect-fx-stroke" d="M-14 -27 0 -13 13 -27 M0 -31 V-16" />
      </g>
    </>}
    {typeof effect.damage === 'number' && effect.damage > 0 && <g transform={`translate(${to.x},${to.y - 29})`}>
      <text className="sect-fx-damage" data-defeated={effect.defeated}>−{Math.round(effect.damage * 10) / 10}</text>
    </g>}
    {effect.defeated && <g transform={`translate(${position(to)})`}>
      <path className="sect-fx-defeat" d="M-18 -2 -12 -13 -8 -9 -6 0Z M-3 -4 1 -24 6 -14 5 -4Z M8 0 13 -11 19 -6 16 0Z" />
    </g>}
  </g>
}

function SupportLink({ from, to, kind }: { from: Point; to: Point; kind: 'array' | 'haste' }) {
  const bend = kind === 'array' ? -22 : 22
  return <g className="sect-support-link" data-support={kind}>
    <path d={`M${position(from)} Q${(from.x + to.x) / 2} ${(from.y + to.y) / 2 + bend} ${position(to)}`} />
    <ellipse cx={to.x} cy={to.y} rx={kind === 'array' ? 27 : 31} ry={kind === 'array' ? 10 : 13} />
  </g>
}

export function Battlefield({ state, onPad, onCell, onUnit, selectedPad, selectedCell, highlightedCells = [], previewCells = [], targetMode, showSupportCoverage = true }: Props) {
  const hints = state.phase === 'prepare' && state.wave <= 2 ? getPreview(state)?.hintPads ?? [] : []
  const units = new Map<number, BattleUnit>()
  for (const unit of state.units) {
    if (unit.hp > 0 && unit.padId !== null) units.set(unit.padId, unit)
  }
  const auras = getArrayAuras(state.stageId ? state.units : [])
  const supportUnit = selectedPad == null ? undefined : units.get(selectedPad)
  const supportRole = supportUnit?.disciple.role
  const supportCells = state.stageId && showSupportCoverage && supportUnit &&
    (supportRole === 'array' || supportRole === 'talisman' || supportRole === 'alchemist')
    ? getSkillCells(supportUnit).filter(cell => supportRole !== 'talisman' ||
        supportUnit.config.targetCell === null || supportUnit.config.targetCell === cell)
    : []
  const coverageKind = supportRole === 'talisman' ? 'mark' : supportRole === 'alchemist' ? supportUnit?.config.tonic : 'array'
  const mapArt = state.stageId === 'marsh' ? 'battlefield-marsh.webp'
    : state.stageId === 'citadel' ? 'battlefield-citadel.webp' : 'battlefield.webp'
  const trunkName = state.stageId === 'marsh' ? '渡口栈道' : state.stageId === 'citadel' ? '关城大道' : '归山道'
  const enemies = state.enemies.map(enemy => ({ enemy, point: enemyPosition(enemy) }))
  const figures = [
    ...PADS.flatMap(p => {
      const unit = units.get(p.id)
      return unit ? [{ unit, padId: p.id, point: project(p), key: unit.disciple.id }] : []
    }),
    ...enemies.map(entry => ({ ...entry, key: 'enemy-' + entry.enemy.id })),
  ].sort((a, b) => a.point.y - b.point.y)
  const cellControls = targetMode === 'cell'
  const inBattle = state.phase === 'battle'
  const effects = state.effects ?? []
  const castPads = new Map<number, boolean>()
  const strikingEnemies = new Set<number>()
  for (const effect of effects) {
    if (state.elapsedTicks - effect.tick >= 4) continue
    if (effect.from.type === 'pad' && effect.bossVariant !== 'siphon') {
      castPads.set(effect.from.padId, effectPoint(effect.to).x > effectPoint(effect.from).x)
    }
    if (effect.from.type === 'enemy') strikingEnemies.add(effect.from.id)
  }

  const roadTiles = CELLS.map(c => {
    const selected = selectedCell === c.id
    const previewed = previewCells.includes(c.id)
    const marked = highlightedCells.includes(c.id) || previewed || selected
    return <g key={c.id} transform={`translate(${position(project(c))})`} role={cellControls ? 'button' : undefined}
      tabIndex={cellControls ? 0 : undefined} aria-label={cellControls ? (c.lane === 'trunk' ? trunkName : LANE_NAMES[c.lane]) + '第' + (c.id >= 12 ? c.id - 11 : c.id % 4 + 1) + '格' : undefined}
      aria-pressed={cellControls ? selected : undefined} aria-hidden={!cellControls}
      className={cellControls ? 'sect-map-control' : undefined} onKeyDown={e => cellControls && activate(e, () => onCell(c.id))}
      onClick={() => cellControls && onCell(c.id)}>
      <path d={marked || cellControls ? 'M0 -11 16 0 0 11 -16 0Z' : 'M0 -4 6 0 0 4 -6 0Z'}
        className={selected ? 'sect-cell-selected' : marked ? previewed ? 'sect-cell-covered sect-cell-upgrade-preview' : 'sect-cell-covered' : cellControls ? 'sect-cell-target' : 'sect-cell-idle'} />
      {cellControls && <><circle r="17" className="focus-ring" /><circle className="sect-cell-hit" r="24" fill="transparent" /></>}
    </g>
  })

  return <figure className="sect-map" data-paused={state.paused} style={{ backgroundImage: `url("${art + mapArt}")` }}>
    <svg viewBox="0 0 720 410" role="group" aria-label={`战场，北中南三路在${trunkName}汇合`}>
      <defs>
        <pattern id="sect-stone-texture" patternUnits="userSpaceOnUse" width="88" height="88">
          <image href={art + 'tiles.webp'} width="88" height="88" preserveAspectRatio="none" />
        </pattern>
        <pattern id="sect-stone-breaks" patternUnits="userSpaceOnUse" width="59" height="34" patternTransform="rotate(-8)">
          <path d="M1 10 10 6 17 9 13 15 3 14Z M20 24 26 18 37 19 39 24 34 31 23 31Z M43 8 53 5 58 10 53 16 46 14Z" fill="#85907a" opacity=".52" />
          <path d="M17 9 13 15 3 14 M39 24 34 31 23 31 M58 10 53 16 46 14" fill="none" stroke="#263e34" strokeWidth="1.4" opacity=".71" />
          <path d="M12 32 17 28 22 29 M38 5 44 3 M50 24 56 20 59 21" fill="none" stroke="#64805a" strokeWidth="2" opacity=".67" />
        </pattern>
      </defs>
      <g aria-hidden="true" className="sect-stone-roads">
        {streetShapes.map(shape => <g key={shape}>
          <path className="sect-road-edge" d={shape} />
          <path className="sect-road-texture" d={shape} />
          <path className="sect-road-breaks" d={shape} />
        </g>)}
      </g>
      {routes.map(([id], i) => <g className="sect-map-entry" key={id} transform={`translate(30,${project(CELLS[id]).y})`} aria-hidden="true">
        <path d="M-23 -10 H18 L24 0 18 10 H-23 L-27 0Z" />
        <text className="sect-map-seal" y="4">{lanes[i]}</text>
      </g>)}
      <text x="510" y="244" className="sect-map-label sect-trunk-label" aria-hidden="true">{trunkName}</text>
      <ShrineGate />
      {!cellControls && roadTiles}
      <g aria-hidden="true" pointerEvents="none">
        {PADS.map(p => <g key={p.id} transform={`translate(${position(project(p))})`}>
          <PadStone selected={selectedPad === p.id} hinted={hints.includes(p.id)} occupied={units.has(p.id)} id={p.id} />
        </g>)}
      </g>
      {state.stageId && showSupportCoverage && <g className="sect-support-map" aria-hidden="true" pointerEvents="none">
        {supportCells.map(id => <ellipse key={id} className="sect-support-coverage" data-support={coverageKind}
          cx={project(CELLS[id]).x} cy={project(CELLS[id]).y} rx="22" ry="10" />)}
        {[...units].map(([id, unit]) => {
          const point = project(PADS[id])
          const sourcePad = auras.get(unit)?.source.padId
          const hastePad = unit.hasteTicks ? unit.hasteSourcePad : undefined
          return <g key={id}>
            {sourcePad != null && <SupportLink from={project(PADS[sourcePad])} to={point} kind="array" />}
            {hastePad != null && hastePad !== id && units.has(hastePad) &&
              <SupportLink from={project(PADS[hastePad])} to={point} kind="haste" />}
          </g>
        })}
      </g>}
      <g className="sect-road-traps" pointerEvents="none">
        {(state.roadTraps ?? []).map(trap => {
          const point = project(CELLS[trap.cell])
          const cell = CELLS[trap.cell]
          const road = cell.lane === 'trunk' ? trunkName : LANE_NAMES[cell.lane]
          const label = trap.type === 'frost' ? '寒霜阵' : '落雷阵'
          return <g key={trap.cell} transform={`translate(${position(point)})`} data-type={trap.type}
            data-exhausted={trap.charges === 0} data-triggered={!state.paused && trap.cooldown > 7}
            className="sect-road-trap" aria-label={road + label + '，剩余 ' + trap.charges + ' 次'}>
            <title>{road + label + ' · 剩余 ' + trap.charges + ' 次'}</title>
            <path d="M0 -13 22 0 0 13 -22 0Z" />
            <ellipse className="sect-trap-pulse" rx="27" ry="16" />
            <text y="3">{trap.type === 'frost' ? '霜' : '雷'}</text>
            <circle cx="18" cy="-10" r="7" /><text className="sect-trap-charges" x="18" y="-7">{trap.charges}</text>
          </g>
        })}
      </g>
      <g className="sect-boss-telegraphs" aria-hidden="true" pointerEvents="none">
        {enemies.map(({ enemy, point }) => {
          if (enemy.castTicks <= 0) return null
          if (enemy.bossVariant === 'charger') return <ChargeTelegraph key={enemy.id} enemy={enemy} from={point} />
          if (enemy.bossVariant !== 'siphon') return null
          const next = CELLS[enemy.cell].next
          return PADS.filter(pad => (units.get(pad.id)?.barrier ?? 0) > 0 && pad.cells.some(cell => cell === enemy.cell || cell === next))
            .map(pad => <SiphonLink key={`${enemy.id}-${pad.id}`} from={project(pad)} to={point} preview />)
        })}
      </g>
      <g pointerEvents="none">
        {figures.map(figure => 'enemy' in figure
          ? <EnemyFigure key={figure.key} enemy={figure.enemy} point={figure.point} tick={state.tick} striking={strikingEnemies.has(figure.enemy.id)} />
          : <g key={figure.key} className="sect-disciple-position" style={{ transform: `translate(${figure.point.x}px,${figure.point.y}px)` }}>
            <DiscipleFigure unit={figure.unit} targetRight={castPads.get(figure.padId) ?? false}
              casting={inBattle && (castPads.has(figure.padId) || state.tick - figure.unit.lastAttackTick < 4)}
              hit={inBattle && state.tick - figure.unit.lastHitTick < 2} />
            {state.stageId && <>
              {auras.has(figure.unit) && <SupportBadge kind="array" x={-16} y={-58} />}
              {inBattle && figure.unit.hasteTicks > 0 && <SupportBadge kind="haste" x={7} y={-58} />}
              {inBattle && (figure.unit.rescueTicks ?? 0) > 0 && <SupportBadge kind="rescue" x={29} y={-58} />}
            </>}
          </g>)}
      </g>
      {cellControls && roadTiles}
      <g className="sect-battle-effects" aria-hidden="true" pointerEvents="none">
        {effects.map(effect => <BattleFlare key={effect.id} effect={effect} />)}
      </g>
      {PADS.map(p => {
        const unit = units.get(p.id)
        const active = state.phase === 'prepare' || (!cellControls && Boolean(unit))
        if (!active) return null
        return <g key={p.id} transform={`translate(${position(project(p))})`} role="button" tabIndex={0}
          aria-pressed={selectedPad === p.id}
          aria-label={'阵台' + (p.id + 1) + (unit ? '，' + unit.disciple.name + '，' + ROLE_INFO[unit.disciple.role].name +
            (auras.has(unit) ? '，增幅阵' : '') + (state.stageId && unit.hasteTicks > 0 ? '，提速丹' : '') +
            (unit.barrier > 0 ? `，护罩 ${Math.ceil(unit.barrier)} 点` : '') : '，空位')}
          className="sect-map-control" onKeyDown={e => activate(e, () => onPad(p.id))} onClick={() => onPad(p.id)}>
          <ellipse rx="27" ry="14" className="focus-ring" />
          <ellipse className="sect-pad-hit" cy="0" rx="27" ry="18" fill="transparent" />
        </g>
      })}
      {!cellControls && PADS.map(p => {
        const unit = units.get(p.id)
        if (!unit) return null
        const { id, name } = unit.disciple
        return <g key={id} transform={`translate(${position(project(p))})`} role="button" tabIndex={0}
          aria-label={`${targetMode === 'unit' ? '施术目标' : '选择弟子'} ${name}${unit.barrier > 0 ? `，护罩 ${Math.ceil(unit.barrier)} 点` : ''}`}
          className="sect-map-control" onKeyDown={event => activate(event, () => onUnit(id))} onClick={() => onUnit(id)}>
          <ellipse cy="-1" rx="27" ry="14" className="focus-ring" />
          <rect x="-22" y="-61" width="44" height="43" fill="transparent" />
        </g>
      })}
    </svg>
  </figure>
}
