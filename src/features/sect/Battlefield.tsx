import type { KeyboardEvent } from 'react'
import { ROLE_INFO } from './model'
import type { BattleEnemy, BattleState } from './combat'
import { CELLS, PADS, ENEMY_NAMES, LANE_NAMES, makeWave } from './combat-data'
import './battlefield.css'

type Props = {
  state: BattleState
  onPad: (padId: number) => void
  onCell: (cellId: number) => void
  selectedPad?: number | null
  selectedUnit?: string | null
  highlightedCells?: number[]
  targetMode?: 'cell' | 'unit' | null
  selectedCell?: number | null
}

const gate = { x: 96, y: 50 }
const roleTokens = {
  sword: ['剑', '#35677e'], mage: ['法', '#824968'], body: ['体', '#866039'],
  array: ['阵', '#3e7050'], talisman: ['符', '#925034'], alchemist: ['丹', '#685a86'],
}
const x = (p: number) => p * 7.2
const y = (p: number) => p * 3.8
const position = (p: { x: number; y: number }) => x(p.x) + ',' + y(p.y)
const routes = [0, 4, 8].map(start => [start, start+1, start+2, start+3, 12])
const lanes = ['北路', '中路', '南路']

function enemyPosition(enemy: BattleEnemy) {
  const cell = CELLS[enemy.cell]
  const next = cell.next === null ? gate : CELLS[cell.next]
  const fraction = Math.min(1, Math.max(0, enemy.progress))
  return { x: x(cell.x + (next.x - cell.x) * fraction), y: y(cell.y + (next.y - cell.y) * fraction) }
}

function activate(e: KeyboardEvent<SVGGElement>, call: () => void) {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    call()
  }
}

export function Battlefield({ state, onPad, onCell, selectedPad, selectedUnit, selectedCell, highlightedCells, targetMode }: Props) {
  const pad = selectedPad ?? state.units.find(u => u.disciple.id === selectedUnit)?.padId
  const covered = highlightedCells?.length ? highlightedCells : PADS.find(p => p.id === pad)?.cells ?? []
  const hints = state.phase === 'prepare' && state.wave <= 2 ? makeWave(state.seed, state.wave)?.hintPads ?? [] : []
  const paths = [...routes.map(ids => ids.map(id => CELLS[id])), [CELLS[12], CELLS[13], CELLS[14], gate]]
  return <figure className="sect-map" style={{ backgroundImage: 'url(' + import.meta.env.BASE_URL + 'sect/shanmen.webp)' }}>
    <svg viewBox="0 0 720 380" role="group" aria-label="守山战场，北中南三路在归山道汇合">
      {paths.map((points, i) => <g key={i} fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <polyline points={points.map(position).join(' ')} stroke="#5c5945" strokeWidth="16" opacity=".75" />
        <polyline points={points.map(position).join(' ')} stroke="#e7d3a1" strokeWidth="12" />
        <polyline points={points.map(position).join(' ')} stroke="#937b58" strokeWidth="1.6" strokeDasharray="4 7" />
      </g>)}
      {routes.map(([id], i) => <g className="sect-map-entry" key={id} transform={'translate(28,'+y(CELLS[id].y)+')'} aria-hidden="true">
        <rect x="-20" y="-12" width="40" height="24" rx="6" fill="#314c45" />
        <text className="sect-map-seal" y="5" fill="#fff6db" fontSize="15">{lanes[i]}</text>
      </g>)}
      <g className="sect-map-gate" transform={'translate('+position(gate)+')'} aria-hidden="true">
        <path d="M-18 -15 L0 -27 L18 -15 L13 -13 L-13 -13 Z M-14 -10 H14 V-6 H10 V10 H4 V-6 H-4 V10 H-10 V-6 H-14 Z" fill="#72432d" stroke="#f7e6b9" strokeWidth="1.5" />
        <text y="27" className="sect-map-label">山门</text>
      </g>
      {CELLS.map(c => {
        const marked = covered.includes(c.id) || selectedCell === c.id
        const active = targetMode === 'cell'
        return <g key={c.id} transform={'translate('+position(c)+')'} role={active ? 'button' : undefined}
          tabIndex={active ? 0 : undefined} aria-label={LANE_NAMES[c.lane]+'第'+(c.id >= 12 ? c.id - 11 : c.id % 4 + 1)+'格'}
          className={active ? 'sect-map-control' : undefined} onKeyDown={e => active && activate(e, () => onCell(c.id))}
          onClick={() => active && onCell(c.id)}>
          <circle r={marked ? 15 : active ? 12 : 5} fill={marked ? '#ffe49b' : active ? '#fff2ca' : '#c0a477'} stroke={marked ? '#b64b25' : '#887455'} strokeWidth={marked ? 3 : 1.5} />
          {active && <><circle r="17" className="focus-ring" /><circle className="sect-cell-hit" r="23" fill="transparent" /></>}
        </g>
      })}
      {PADS.map(p => {
        const unit = state.units.find(u => u.padId === p.id && u.hp > 0)
        const [mark, color] = unit ? roleTokens[unit.disciple.role] : ['', '']
        const isSelected = pad === p.id || Boolean(unit && unit.disciple.id === selectedUnit)
        const active = state.phase === 'prepare' || (targetMode === 'unit' && Boolean(unit))
        return <g key={p.id} transform={'translate('+position(p)+')'} role={active ? 'button' : undefined} tabIndex={active ? 0 : undefined}
          aria-label={'阵台'+(p.id+1)+(unit ? '，'+unit.disciple.name+'，'+ROLE_INFO[unit.disciple.role].name : '，空位')}
          className={active ? 'sect-map-control' : undefined} onKeyDown={e => active && activate(e, () => onPad(p.id))}
          onClick={() => active && onPad(p.id)} style={{pointerEvents: active ? 'auto' : 'none'}}>
          <ellipse cy="12" rx="22" ry="6" fill="#3c493759" />
          <path d="M-20 0 -11 -10 12 -10 20 0 12 11 -12 11 Z" fill="#c0b28b" stroke="#495a4d" strokeWidth="2" />
          {isSelected && <ellipse cy="1" rx="25" ry="17" fill="none" stroke="#fbde66" strokeWidth="4" />}
          {unit ? <>
            <circle cy="-5" r="16" fill={color} stroke={unit.barrier > 0 ? '#7ee6fd' : '#fff1c9'} strokeWidth="2.5" />
            <text y="1" className="sect-map-seal" fill="white" fontSize="17">{mark}</text>
            <rect x="-16" y="13" width="32" height="4" rx="2" fill="#464f44" />
            <rect x="-16" y="13" width={32*unit.hp/unit.maxHp} height="4" rx="2" fill="#9bd781" />
            {state.phase === 'battle' && unit.lastAttackTick >= 0 && state.tick-unit.lastAttackTick < 2 &&
              <path d="M17 -13 l4 -7 2 7 6 1 -6 3 -2 6 -1 -6 -5 -3 Z" fill="#fff1ab" />}
          </> : <><ellipse cy="-2" rx="17" ry="10" fill={hints.includes(p.id) ? '#e8d39e' : '#e8e2cb'} />
            <text y="3" className="sect-map-seal" fill="#354b41" fontSize="14">{p.id+1}</text></>}
          <circle r="22" className="focus-ring" /><rect className="sect-pad-hit" x="-24" y="-24" width="48" height="48" fill="transparent" />
        </g>
      })}
      {state.phase === 'battle' && state.units.map(unit => {
        if (unit.padId === null || state.tick - unit.lastAttackTick > 2) return null
        const target = state.enemies.find(enemy => enemy.id === unit.comboId)
        if (!target) return null
        const origin = PADS[unit.padId]
        const end = enemyPosition(target)
        const fromX = x(origin.x), fromY = y(origin.y) - 6
        return <g key={unit.disciple.id} pointerEvents="none" aria-hidden="true" opacity=".85">
          <path d={`M ${fromX} ${fromY} Q ${(fromX + end.x) / 2} ${Math.min(fromY, end.y) - 12} ${end.x} ${end.y}`}
            fill="none" stroke={roleTokens[unit.disciple.role][1]} strokeWidth="3" />
          <circle cx={end.x} cy={end.y} r="7" fill="#fff1b4" />
        </g>
      })}
      {state.enemies.map(enemy => {
        const { x: px, y: py } = enemyPosition(enemy)
        const big = enemy.kind !== 'mob'
        const tint = enemy.kind === 'boss' ? '#813a51' : enemy.kind === 'breaker' ? '#b65c2d' : '#714a44'
        return <g key={enemy.id} className="sect-map-enemy" style={{transform:'translate('+px+'px,'+py+'px)'}} aria-label={ENEMY_NAMES[enemy.kind]}>
          <ellipse cy="6" rx="9" ry="3" fill="#373c3155" />
          <path d={big ? 'M-11 5 -10 -10 -5 -8 0 -16 6 -8 11 -11 10 5 0 10 Z' : 'M-8 4 -5 -5 0 -10 6 -4 9 4 0 7 Z'} fill={tint} stroke="#fff1d3" strokeWidth="1.6" />
          <path d="M-4 -2 L-1 -1 M2 -1 L5 -3" stroke="#ffe6a5" strokeWidth="2" />
          {enemy.shielded && <path d="M-11 -6 Q-17 1 -10 8" stroke="#a9e4e8" strokeWidth="3" fill="none" />}
          {enemy.controlTicks > 0 && <ellipse cy="7" rx="12" ry="4" fill="none" stroke="#78d5e0" strokeWidth="2" />}
          {enemy.castTicks > 0 && <text x="12" y="-15" className="sect-map-seal sect-map-cast" fill="#9e3026" fontSize="16">!</text>}
          <rect x="-10" y="-20" width="20" height="3" fill="#473831" />
          <rect x="-10" y="-20" width={20*enemy.hp/enemy.maxHp} height="3" fill="#f4a678" />
        </g>
      })}
    </svg>
  </figure>
}
