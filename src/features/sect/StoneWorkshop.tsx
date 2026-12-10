import { Coins } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import {
  getGateMax, getNextRefinementPrice, getRefinementCost, getRefinementRank, getSpecialization,
  getSpecializationCost, getSpecializations, getUpgradeLevel, purchaseRefinement, purchaseSpecialization,
  REFINEMENT_TYPES, UPGRADE_COSTS, type BattleState, type BattleUnit, type RefinementType,
} from './combat'
import { CELLS, LANE_NAMES } from './combat-data'
import {
  configureAutoEconomy, DEFAULT_AUTO_ECONOMY, getEconomyCost, getReviveCost, getTrapRefillCost, MAX_ROAD_TRAPS, purchaseEconomy,
  REPAIR_GATE_COST, REPLENISH_QI_COST, TRAP_COST, TRAP_MAX_CHARGES,
  type AutoEconomySettings, type EconomyAction, type RoadTrap,
} from './stone-economy'
import './stone-workshop.css'

type BattleChange = (change: (state: BattleState) => BattleState) => void
type TrapType = RoadTrap['type']

const workshopTabs = [
  { id: 'training', label: '弟子进修' },
  { id: 'traps', label: '阵地机关' },
  { id: 'support', label: '应急支援' },
  { id: 'auto', label: '自动购买' },
] as const

const trapNames = { frost: '寒霜阵', thunder: '落雷阵' }
const trapDetails = { frost: '使敌人减速 30%，持续 3 秒', thunder: '破盾并造成伤害' }
const trapTypes = Object.keys(TRAP_COST) as TrapType[]

const studyNames = { damage: '攻击力', tank: '坦度', support: '辅助' }
const refinements = {
  damage: { name: '攻击精炼', benefit: '每级追加 8% 基础普攻伤害', requires: 'damage' },
  health: { name: '气血精炼', benefit: '每级追加 10% 基础最大气血', requires: 'tank' },
} as const

function cellName(id: number) {
  const cell = CELLS[id]
  return LANE_NAMES[cell.lane] + '第 ' + (id >= 12 ? id - 11 : id % 4 + 1) + ' 格'
}

function unitLabel(unit: BattleUnit) {
  const location = unit.hp <= 0 ? '倒地' : unit.padId === null ? '待上阵' : '第 ' + (unit.padId + 1) + ' 台'
  return unit.disciple.name + ' · ' + location
}

function WorkshopAction({ name, detail, label, disabled, onClick }: {
  name: string
  detail: ReactNode
  label: string
  disabled: boolean
  onClick: () => void
}) {
  return <li className="sect-stone-row">
    <div><strong>{name}</strong><small>{detail}</small></div>
    <button type="button" className="sect-button" aria-label={name + ' ' + label} disabled={disabled} onClick={onClick}>{label}</button>
  </li>
}

function UnitTraining({ battle, onChange, selectedId }: { battle: BattleState; onChange: BattleChange; selectedId?: string | null }) {
  const [pick, setPick] = useState<{ mapId?: string | null; id: string }>()
  const id = pick?.mapId === selectedId ? pick?.id ?? selectedId : selectedId
  const unit = battle.units.find(candidate => candidate.disciple.id === id)
    ?? battle.units.find(candidate => candidate.padId !== null && candidate.hp > 0)
    ?? battle.units[0]

  if (!unit) return <p>暂无可进修的弟子。</p>

  const discipleId = unit.disciple.id
  const specialization = getSpecialization(unit)

  return <>
    <label className="sect-select">进修弟子
      <select value={discipleId} onChange={event => setPick({ mapId: selectedId, id: event.currentTarget.value })}>
        {battle.units.map(candidate => <option key={candidate.disciple.id} value={candidate.disciple.id}>{unitLabel(candidate)}</option>)}
      </select>
    </label>
    {unit.hp <= 0 && <p>弟子倒地后，可在应急支援中救回。</p>}
    {unit.hp > 0 && unit.padId === null && <p>上阵后可购买专精和精炼。</p>}
    {!specialization && <p>每名弟子可修习一项专精。</p>}
    <ul className="sect-stone-list" aria-label="弟子专精">
      {(specialization ? [specialization] : getSpecializations(unit.disciple.role)).map(choice => {
        const unlocked = getUpgradeLevel(unit, choice.requires) >= UPGRADE_COSTS.length
        return <WorkshopAction key={choice.id} name={choice.name}
          detail={choice.description + (unlocked ? '' : ' 需' + studyNames[choice.requires] + '升至 ' + UPGRADE_COSTS.length + ' 级。')}
          label={specialization ? '已修习' : choice.cost + ' 灵石'}
          disabled={getSpecializationCost(battle, discipleId, choice.id) === null}
          onClick={() => onChange(state => purchaseSpecialization(state, discipleId, choice.id))} />
      })}
    </ul>
    <ul className="sect-stone-list" aria-label="弟子精炼">
      {REFINEMENT_TYPES.map(type => {
        const rank = getRefinementRank(unit, type)
        const definition = refinements[type]
        const price = getNextRefinementPrice(rank)
        const unlocked = getUpgradeLevel(unit, definition.requires) >= UPGRADE_COSTS.length
        return <WorkshopAction key={type} name={definition.name + ' · ' + rank + ' 级'}
          detail={definition.benefit + (unlocked ? '' : '，需' + studyNames[definition.requires] + '升至 ' + UPGRADE_COSTS.length + ' 级')}
          label={price === null ? '已满级' : price + ' 灵石'}
          disabled={getRefinementCost(battle, discipleId, type, rank) === null}
          onClick={() => onChange(state => purchaseRefinement(state, discipleId, type, rank))} />
      })}
    </ul>
  </>
}

function RoadTraps({ battle, onChange }: { battle: BattleState; onChange: BattleChange }) {
  const [cell, setCell] = useState<number | null>(null)
  const [trapType, setTrapType] = useState<TrapType>('frost')
  const traps = battle.roadTraps ?? []
  const availableCells = CELLS.filter(candidate => !traps.some(trap => trap.cell === candidate.id))
  const selectedCell = availableCells.find(candidate => candidate.id === cell) ?? availableCells[0]
  const build: EconomyAction = { kind: 'buildTrap', cell: selectedCell?.id ?? -1, trapType }
  const canInstall = battle.phase === 'prepare' && traps.length < MAX_ROAD_TRAPS

  return <>
    <p>仅可在备战时布置和补充机关。已布置 {traps.length}/{MAX_ROAD_TRAPS} 座。</p>
    <div className="sect-stone-controls">
      <label className="sect-select">机关位置
        <select value={selectedCell?.id ?? ''} disabled={!canInstall} onChange={event => setCell(Number(event.currentTarget.value))}>
          {availableCells.map(candidate => <option key={candidate.id} value={candidate.id}>{cellName(candidate.id)}</option>)}
        </select>
      </label>
      <label className="sect-select">机关类型
        <select value={trapType} disabled={!canInstall} onChange={event => setTrapType(event.currentTarget.value as TrapType)}>
          {trapTypes.map(type => <option key={type} value={type}>{trapNames[type]}</option>)}
        </select>
      </label>
      <button type="button" className="sect-button" disabled={getEconomyCost(battle, build) === null}
        onClick={() => onChange(state => purchaseEconomy(state, build))}>布置 · {TRAP_COST[trapType]} 灵石</button>
    </div>
    <p>{trapNames[trapType]}{trapDetails[trapType]}。每次触发最多作用于同格 4 名敌人，初始 {TRAP_MAX_CHARGES} 次充能。</p>
    {traps.length > 0 && <ul className="sect-stone-list" aria-label="已布置机关">
      {traps.map(trap => {
        const action: EconomyAction = { kind: 'refillTrap', cell: trap.cell }
        const price = getTrapRefillCost(trap)
        return <WorkshopAction key={trap.cell} name={cellName(trap.cell) + ' · ' + trapNames[trap.type]}
          detail={trap.charges + '/' + TRAP_MAX_CHARGES + ' 次充能'}
          label={price > 0 ? '补充 · ' + price + ' 灵石' : '充能已满'}
          disabled={getEconomyCost(battle, action) === null} onClick={() => onChange(state => purchaseEconomy(state, action))} />
      })}
    </ul>}
  </>
}

function EmergencySupport({ battle, onChange, selectedId }: { battle: BattleState; onChange: BattleChange; selectedId?: string | null }) {
  const [pick, setPick] = useState<string | null>(null)
  const fallen = battle.units.filter(unit => unit.hp <= 0)
  const rescue = fallen.find(unit => unit.disciple.id === (pick ?? selectedId)) ?? fallen[0]
  const actions = [
    { action: { kind: 'repair' }, name: '修复山门', detail: '耐久 +1，当前 ' + battle.gate + '/' + getGateMax(battle) + '。每 5 波限 2 次。', price: REPAIR_GATE_COST },
    { action: { kind: 'replenish' }, name: '补充真元', detail: '真元 +1，当前 ' + battle.qi + '/4。每波限 2 次。', price: REPLENISH_QI_COST },
  ] satisfies { action: EconomyAction; name: string; detail: string; price: number }[]
  const revive: EconomyAction = { kind: 'revive', discipleId: rescue?.disciple.id ?? '' }

  return <>
    <p>备战时可修复山门和救回弟子。真元可在交战时补充。</p>
    <ul className="sect-stone-list">
      {actions.map(({ action, name, detail, price }) => <WorkshopAction key={action.kind} name={name} detail={detail}
        label={price + ' 灵石'} disabled={getEconomyCost(battle, action) === null}
        onClick={() => onChange(state => purchaseEconomy(state, action))} />)}
      <WorkshopAction name="救回弟子" detail="恢复 60% 最大气血，返回待布阵。每 5 波限 1 次。"
        label={getReviveCost(battle) + ' 灵石'} disabled={getEconomyCost(battle, revive) === null}
        onClick={() => onChange(state => purchaseEconomy(state, revive))} />
    </ul>
    {rescue ? <label className="sect-select">救援目标
      <select value={rescue.disciple.id} onChange={event => setPick(event.currentTarget.value)}>
        {fallen.map(unit => <option key={unit.disciple.id} value={unit.disciple.id}>{unit.disciple.name}</option>)}
      </select>
    </label> : <p>当前没有倒地弟子。</p>}
  </>
}

function AutomaticPurchases({ battle, onChange }: { battle: BattleState; onChange: BattleChange }) {
  const [reserveInput, setReserveInput] = useState<string | null>(null)
  const settings = battle.autoEconomy ?? DEFAULT_AUTO_ECONOMY

  function configure(changes: Partial<AutoEconomySettings>) {
    onChange(state => configureAutoEconomy(state, changes))
  }

  return <>
    <p>开波前按设定先补充机关，再精炼弟子，购买后至少保留设定数量的灵石。</p>
    <div className="sect-stone-controls">
      <label className="sect-check">
        <input type="checkbox" checked={settings.enabled} onChange={event => configure({ enabled: event.currentTarget.checked })} />
        启用自动购买
      </label>
      <label className="sect-check">
        <input type="checkbox" checked={settings.refillTraps} onChange={event => configure({ refillTraps: event.currentTarget.checked })} />
        补充机关
      </label>
      <label className="sect-select">保留灵石
        <input type="number" min={0} step={1} value={reserveInput ?? settings.reserve} onBlur={() => setReserveInput(null)}
          onChange={event => {
            setReserveInput(event.currentTarget.value)
            const reserve = event.currentTarget.valueAsNumber
            if (Number.isSafeInteger(reserve) && reserve >= 0) configure({ reserve })
          }} />
      </label>
      <label className="sect-select">精炼弟子
        <select value={settings.discipleId ?? ''} onChange={event => configure({ discipleId: event.currentTarget.value || null })}>
          <option value="">请选择</option>
          {battle.units.map(unit => <option key={unit.disciple.id} value={unit.disciple.id}>{unitLabel(unit)}</option>)}
        </select>
      </label>
      <label className="sect-select">精炼方向
        <select value={settings.refinement} onChange={event => configure({ refinement: event.currentTarget.value as RefinementType })}>
          {REFINEMENT_TYPES.map(type => <option key={type} value={type}>{refinements[type].name}</option>)}
        </select>
      </label>
    </div>
  </>
}

export function StoneWorkshop({ battle, onChange, selectedId }: { battle: BattleState; onChange: BattleChange; selectedId?: string | null }) {
  const [tab, setTab] = useState<typeof workshopTabs[number]['id']>('training')

  return <details className="sect-panel sect-stone-workshop">
    <summary className="sect-stone-summary">
      <span>灵石工坊</span>
      <b><Coins size={15} aria-hidden />{battle.stones} 灵石</b>
    </summary>
    <div className="sect-stone-body">
      <nav className="sect-stone-nav" aria-label="灵石工坊">
        {workshopTabs.map(item => <button key={item.id} className="sect-button" type="button" aria-pressed={tab === item.id}
          onClick={() => setTab(item.id)}>{item.label}</button>)}
      </nav>
      <div className="sect-stone-content">
        {tab === 'training' && <UnitTraining battle={battle} onChange={onChange} selectedId={selectedId} />}
        {tab === 'traps' && <RoadTraps battle={battle} onChange={onChange} />}
        {tab === 'support' && <EmergencySupport battle={battle} onChange={onChange} selectedId={selectedId} />}
        {tab === 'auto' && <AutomaticPurchases battle={battle} onChange={onChange} />}
      </div>
      <small>操作工坊会暂停自动开波。</small>
    </div>
  </details>
}
