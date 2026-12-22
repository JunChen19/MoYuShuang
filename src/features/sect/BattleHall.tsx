import { ArrowRight, Coins, Crosshair, Flame, Maximize, Minimize, Pause, Play, ScrollText, Settings2, Shield, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  applyFormation, chooseAugment, getSwordDamage, getGateMax, retreatBattle, getAugmentOffers, castLegacy, castSpell, configureUnit, getFormationCost, getPreview,
  getAttackCells, getSkillCells, getSpellTargets, getUpgradeCost, getUpgradeDescription, getUpgradeLevel,
  isUpgradeSupported, KILLS_PER_STONE, purchaseUpgrade, setPaused, SPELL_COST, startWave,
  UPGRADE_COSTS, UPGRADE_TYPES, WAVE_STONE_REWARD, type BattleState, type Spell, type UpgradeType,
} from './combat'
import { CELLS, getEndlessEnemyScale, ENEMY_NAMES, LANE_NAMES, PADS, type WavePreview } from './combat-data'
import { REALM_NAMES, ROLE_INFO } from './model'
import { getRecommendedAugment } from './augments'
import { BOSS_ENCOUNTERS } from './combat'
import { getStage } from './campaign'
import { AugmentDraft } from './AugmentDraft'
import { Battlefield, SupportLegend } from './Battlefield'
import { EncounterReadout } from './EncounterReadout'
import { StoneWorkshop } from './StoneWorkshop'
import { DisciplePortrait } from './DisciplePortrait'
import { VARIANT_EFFECTS } from './SectHall'
import { getEnemySchedule } from './enemy-schedule'
import { TRIAL_DEPLOY_LIMIT, TRIAL_STAGE_ID } from './twin-trial'
import { TwinTrialComparison, TwinTrialControls, TwinTrialFormations, TwinTrialScores, type TwinTrialFormationProps } from './TwinTrial'

const legacyEffects = {
  sword: '破除一敌护盾并造成 150 点伤害',
  mage: '射界内每敌受到 95 点无视护盾的伤害',
  body: '4 秒内多拦两敌',
  array: '定住射界内的敌人',
  talisman: '打断射界内敌人并造成 35 点伤害',
  alchemist: '为射界与自身重叠的弟子回复 60 气血、附加 60 护盾',
} satisfies Record<Unit['disciple']['role'], string>

const spells = {
  sword: { name: '御剑', detail: '指定一格，每敌 120 伤害' },
  mountain: { name: '镇山', detail: '相邻两格停 3 秒，首领停 1 秒' },
  guard: { name: '护法', detail: '一名弟子 6 秒内吸收 80 伤害' },
} satisfies Record<Spell, { name: string; detail: string }>

type BattleChange = (change: (state: BattleState) => BattleState) => void
type Unit = BattleState['units'][number]
type Formation = Parameters<typeof applyFormation>[1][number][]
type Skill = Spell | 'legacy'

const AUTOMATIC_DELAY_SECONDS = 3

const upgradeNames = {
  damage: '攻击力',
  speed: '攻速',
  range: '射界',
  support: '辅助',
  tank: '坦度',
} satisfies Record<UpgradeType, string>

function cellName(id: number) {
  const cell = CELLS.find(cell => cell.id === id)
  return cell ? LANE_NAMES[cell.lane] + '第 ' + (id >= 12 ? id - 11 : id % 4 + 1) + ' 格' : '道路'
}

function unitLocation(unit: Unit) {
  return unit.hp <= 0 ? '已倒地' : unit.padId === null ? '待上阵' : '第 ' + (unit.padId + 1) + ' 台'
}

export function BattleHall({ battle, onChange, busy, onRetryTrial, onExitTrial, trialFormations }: {
  battle: BattleState
  onChange: BattleChange
  busy?: boolean
  onRetryTrial?: () => void
  onExitTrial?: () => void
  trialFormations?: TwinTrialFormationProps
}) {
  const [expanded, setExpanded] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [automatic, setAutomatic] = useState(false)
  const [augmentStrategy, setAugmentStrategy] = useState<'random' | 'follow-build'>('random')
  const [automaticAugment, setAutomaticAugment] = useState(false)
  const [coverage, setCoverage] = useState(true)
  const stageRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const stop = () => {
      if (!document.hidden) return
      setAutomatic(false)
      setAutomaticAugment(false)
    }
    document.addEventListener('visibilitychange', stop)
    return () => document.removeEventListener('visibilitychange', stop)
  }, [])

  useEffect(() => {
    const stage = stageRef.current
    if (expanded && stage && !stage.contains(document.activeElement)) {
      stage.querySelector<HTMLButtonElement>('.sect-zoom-button')?.focus()
    }
  }, [expanded, battle.wave, battle.phase])

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (!expanded) return
    if (event.key === 'Escape') {
      event.preventDefault()
      event.currentTarget.querySelector<HTMLButtonElement>('.sect-zoom-button')?.focus()
      setExpanded(false)
    }
    if (event.key !== 'Tab') return
    const controls = Array.from(event.currentTarget.querySelectorAll<HTMLElement>(
      'summary, button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex="0"]',
    )).filter(element => element.checkVisibility())
    const first = controls[0]
    const last = controls[controls.length - 1]
    const edge = event.shiftKey ? first : last
    if (document.activeElement !== edge) return
    event.preventDefault()
    const destination = event.shiftKey ? last : first
    destination?.focus()
  }

  return <div ref={stageRef} className="sect-battle-stage" data-expanded={expanded} role={expanded ? 'dialog' : undefined}
    aria-label={expanded ? '放大的' + getStage(battle.stageId).name + '战场' : undefined} aria-modal={expanded || undefined} onKeyDown={handleKeyDown}>
    <BattleWave key={battle.wave + '-' + battle.phase} battle={battle} onChange={onChange}
      busy={busy} onRetryTrial={onRetryTrial} onExitTrial={onExitTrial} trialFormations={trialFormations} augmentStrategy={augmentStrategy} setAugmentStrategy={setAugmentStrategy} automatic={automatic} setAutomatic={setAutomatic} automaticAugment={automaticAugment} setAutomaticAugment={setAutomaticAugment}
      coverage={coverage} setCoverage={setCoverage} selectedId={selectedId} onSelect={setSelectedId} expanded={expanded} onZoom={() => setExpanded(value => !value)} />
  </div>
}

function BattleWave({ battle, onChange, selectedId, onSelect, expanded, onZoom, coverage, setCoverage, automatic, setAutomatic, automaticAugment, setAutomaticAugment, augmentStrategy, setAugmentStrategy, busy, onRetryTrial, onExitTrial, trialFormations }: {
  battle: BattleState
  onChange: BattleChange
  selectedId: string | null
  onSelect: (id: string | null) => void
  expanded: boolean
  automatic: boolean
  setAutomatic: (enabled: boolean) => void
  augmentStrategy: 'random' | 'follow-build'
  setAugmentStrategy: (strategy: 'random' | 'follow-build') => void
  automaticAugment: boolean
  setAutomaticAugment: (enabled: boolean) => void
  coverage: boolean
  setCoverage: (show: boolean) => void
  onZoom: () => void
  busy?: boolean
  onRetryTrial?: () => void
  onExitTrial?: () => void
  trialFormations?: TwinTrialFormationProps
}) {
  const [countdown, setCountdown] = useState(AUTOMATIC_DELAY_SECONDS)
  const [retreating, setRetreating] = useState(false)
  const [unitId, setUnitId] = useState<string | null>(null)
  const [rangePreview, setRangePreview] = useState(false)
  const [pad, setPad] = useState<number | null>(null)
  const [skill, setSkill] = useState<Skill | null>(null)
  const [target, setTarget] = useState<string | number | null>(null)
  const stage = getStage(battle.stageId)
  const preparing = battle.phase === 'prepare'
  const trial = battle.stageId === TRIAL_STAGE_ID
  const deployed = battle.units.filter(candidate => candidate.padId !== null && candidate.hp > 0).length
  const unit = battle.units.find(candidate => candidate.disciple.id === unitId)
  const padUnit = pad === null ? undefined : battle.units.find(candidate => candidate.padId === pad && candidate.hp > 0)
  const selected = battle.units.find(candidate => candidate.disciple.id === selectedId && candidate.hp > 0)
  const targetUnit = battle.units.find(candidate => candidate.disciple.id === target && candidate.hp > 0)
  const settingsUnit = unit ?? selected
  const upgradeUnit = !trial && selected && selected.padId !== null ? selected : undefined
  const unitSkill = skill === 'guard' || skill === 'legacy'
  const isCellSkill = skill === 'sword' || skill === 'mountain'
  const changes: Formation = []
  if (unit && unit.hp > 0 && pad !== null && unit.padId !== pad) {
    if (padUnit && (trial || unit.padId !== null)) changes.push({ discipleId: padUnit.disciple.id, padId: unit.padId })
    if (!padUnit || trial || unit.padId !== null) changes.push({ discipleId: unit.disciple.id, padId: pad })
  }
  const cost = changes.length ? getFormationCost(battle, changes) : null
  const removeUnit = unit?.padId != null && unit.hp > 0 ? unit : !unit ? padUnit : undefined
  const removal = trial && removeUnit ? [{ discipleId: removeUnit.disciple.id, padId: null }] : []
  const formationLabel = changes.length === 2
    ? unit?.padId === null ? '替换' + padUnit?.disciple.name : '对调两人'
    : unit?.padId === null ? '首次部署' : '转台'

  function cancelSkill() { setSkill(null); setTarget(null) }

  function selectUnit(id: string | null) {
    setRangePreview(false)
    onSelect(id)
  }

  function chooseUnit(id: string) {
    if (isCellSkill) return
    if (unitSkill) {
      setTarget(id)
      return
    }
    const nextId = id === (preparing ? unitId : selectedId) ? null : id
    if (preparing) setUnitId(nextId)
    selectUnit(nextId)
  }

  function choosePad(id: number) {
    if (preparing) {
      setPad(id)
      if (!unitId) selectUnit(battle.units.find(candidate => candidate.padId === id && candidate.hp > 0)?.disciple.id ?? null)
      return
    }
    const occupant = battle.units.find(candidate => candidate.padId === id && candidate.hp > 0)
    if (occupant) chooseUnit(occupant.disciple.id)
  }

  function applySkill(state: BattleState) {
    if (skill === null || target === null) return state
    if (skill === 'legacy') return typeof target === 'string' ? castLegacy(state, target) : state
    return castSpell(state, skill, target)
  }

  const displayedPad = preparing && pad !== null ? pad : selected?.padId
  const rangeUnit = preparing && pad !== null ? unit ?? padUnit : selected
  const displayedRange = rangeUnit
    ? getAttackCells(rangeUnit, displayedPad)
    : PADS.find(item => item.id === displayedPad)?.cells ?? []
  const previewRange = !skill && rangePreview && rangeUnit && upgradeUnit === rangeUnit &&
    getUpgradeLevel(rangeUnit, 'range') < UPGRADE_COSTS.length
    ? getAttackCells(rangeUnit, displayedPad, getUpgradeLevel(rangeUnit, 'range') + 1)
      .filter(cell => !displayedRange.includes(cell))
    : undefined
  const highlightedCells = !skill ? displayedRange
    : target === null ? []
      : skill === 'legacy' ? targetUnit ? getSkillCells(targetUnit) : []
        : getSpellTargets(battle, skill, target)
  const activePad = skill ? targetUnit?.padId : displayedPad
  const kills = battle.kills ?? 0
  const preview = getPreview(battle)
  const next = getPreview(battle, 1)
  const opening = preparing && battle.wave === 1 && battle.units.every(candidate => candidate.padId === null)
  const suggested = opening && preview ? battle.units.slice(0, preview.hintPads.length).map(
    (candidate, index) => ({ discipleId: candidate.disciple.id, padId: preview.hintPads[index] }),
  ) : []
  const suggestedCost = getFormationCost(battle, suggested)
  const recentLogs = battle.logs.slice(-3).reverse()

  const pressure = battle.stageId === 'endless' ? getEndlessEnemyScale(battle.wave) : null
  const waitingForChoice = getAugmentOffers(battle).length > 0
  const { seed, stageId, wave, stones, units } = battle
  const ready = preparing && !battle.paused && !retreating && unitId === null && pad === null
  const automaticAction = ready && waitingForChoice && automaticAugment ? 'augment'
    : ready && !waitingForChoice && automatic && wave > 1 ? 'wave' : null
  useEffect(() => {
    setCountdown(AUTOMATIC_DELAY_SECONDS)
    if (!automaticAction || document.hidden) return
    const started = Date.now()
    const timer = window.setInterval(() => {
      const remaining = Math.max(0, AUTOMATIC_DELAY_SECONDS - Math.floor((Date.now() - started) / 1000))
      if (remaining) {
        setCountdown(remaining)
        return
      }
      window.clearInterval(timer)
      if (document.hidden) return
      onChange(current => {
        if (current.phase !== 'prepare' || current.paused || current.wave !== wave ||
          current.seed !== seed || current.stageId !== stageId || current.stones !== stones || current.units !== units) return current
        const offers = getAugmentOffers(current)
        if (automaticAction === 'wave') return offers.length ? current : startWave(current)
        if (!offers.length) return current
        const choice = augmentStrategy === 'follow-build' ? getRecommendedAugment(current, offers) : undefined
        return chooseAugment(current, choice ?? offers[Math.floor(Math.random() * offers.length)])
      })
    }, 250)
    return () => window.clearInterval(timer)
  }, [automaticAction, augmentStrategy, seed, stageId, wave, stones, units, onChange])

  return <div className="sect-battle">
    <header className="sect-wave-strip" aria-label="守山进度" data-low-gate={battle.gate <= getGateMax(battle) / 3}>
      <div className="sect-wave-title">
        <h1>{battle.stageId ? stage.name : '归山道'}</h1>
        <span>第 {battle.wave}{battle.stageId === 'endless' ? ' 层' : '/' + stage.waveCount + ' 波'} · {preparing ? '备战中' : battle.paused ? '已暂停' : '交战中'}</span>
      </div>
      <div className="sect-wave-pips" aria-hidden="true">
        {Array.from({ length: battle.stageId === 'endless' ? 0 : stage.waveCount }, (_, index) => <i className={index < battle.completedWaves ? 'is-complete' : index + 1 === battle.wave ? 'is-current' : ''} key={index} />)}
      </div>
      <div className="sect-meters sect-battle-meters" role="group" aria-label="山门资源">
        <span className="sect-gate-meter"><Shield size={15} aria-hidden="true" /> 耐久 <b>{battle.gate}/{getGateMax(battle)}</b></span>
        {!trial && <span><Coins size={15} aria-hidden="true" /> 灵石 <b>{battle.stones}</b></span>}
        <span className="sect-kill-meter" aria-label={trial ? undefined : `累计击杀 ${kills}，距离下 1 灵石 ${KILLS_PER_STONE - kills % KILLS_PER_STONE} 击杀`}>
          击杀 <b>{kills}</b>
          {!trial && <small aria-hidden="true">{kills % KILLS_PER_STONE}/{KILLS_PER_STONE} → +1 灵石</small>}
        </span>
        <span><Flame size={15} aria-hidden="true" /> 真元 <b>{battle.qi}/4</b></span>
      </div>
      <div className="sect-speed" role="group" aria-label="战斗倍速">
        {([1, 2, 3] as const).map(speed => <button type="button" key={speed}
          aria-label={speed + ' 倍速'} aria-pressed={(battle.speed ?? 1) === speed}
          onClick={() => onChange(state => (state.speed ?? 1) === speed ? state : { ...state, speed })}>{speed}×</button>)}
      </div>
      {preparing
        ? <button type="button" className="sect-button sect-button-main sect-wave-control" onClick={() => onChange(startWave)} disabled={busy || opening || (trial && deployed === 0) || getAugmentOffers(battle).length > 0 || (changes.length > 0 && cost !== null)}>
            <Play size={16} aria-hidden="true" /> 开始第 {battle.wave} 波
          </button>
        : <button type="button" className="sect-button sect-wave-control" onClick={() => onChange(state => setPaused(state, !state.paused))}>
            {battle.paused ? <Play size={16} aria-hidden="true" /> : <Pause size={16} aria-hidden="true" />}
            {battle.paused ? '继续战斗' : '暂停'}
          </button>}
      <button type="button" className="sect-button sect-zoom-button" onClick={onZoom} aria-pressed={expanded}>
        {expanded ? <Minimize size={16} aria-hidden="true" /> : <Maximize size={16} aria-hidden="true" />}
        {expanded ? '退出放大' : '放大战场'}
      </button>
    </header>
    {trial && <section className="sect-panel sect-twin-summary" aria-label="试炼目标">
      <div><h2 tabIndex={-1}>{preparing ? '试炼备战' : '无漏试炼'}</h2>
        <p>{preparing ? '北路破盾、南路清群。全宗任选三人，部署和换位免费。' : '歼灭北、南两路敌人，保持零漏防。'}</p>
      </div>
      {preparing && <details className="sect-enemy-schedule">
        <summary>查看固定敌潮出场时间表</summary>
        <p>从开战起按模拟秒数计时，倍速不改变此时间。出场时间不是抵达山门时间，可与漏敌复盘时间对照。</p>
        {preview ? <ul>{getEnemySchedule(preview).map((group, index) => <li key={index}>
          <strong>{LANE_NAMES[group.lane]} · {ENEMY_NAMES[group.kind]}</strong>
          <span>{group.count} 名 · 首次 {group.firstSeconds} 秒 · 末次 {group.lastSeconds} 秒</span>
        </li>)}</ul> : <p>此旧战局暂无对应敌潮预览，无法显示出场时间表。</p>}
      </details>}
      <TwinTrialControls busy={busy} onRetryTrial={onRetryTrial} onExitTrial={onExitTrial} />
      {preparing && trialFormations && <TwinTrialFormations {...trialFormations} battle={battle} busy={busy} deployed={deployed} onApply={slot => {
        setUnitId(null)
        setPad(null)
        selectUnit(null)
        trialFormations.onApply(slot)
      }} />}
      {preparing && trialFormations?.previous && <TwinTrialComparison previous={trialFormations.previous}
        battle={battle} roster={trialFormations.roster} busy={busy} onRestore={() => {
          setUnitId(null)
          setPad(null)
          selectUnit(null)
          trialFormations.onRestore()
        }} />}
      {!preparing && <TwinTrialScores report={battle} />}
    </section>}
    {waitingForChoice && <AugmentDraft state={battle} onChoose={offer => onChange(state => chooseAugment(state, offer))} />}
    {!trial && <div className="sect-battle-tools">
      <div onFocusCapture={() => { setAutomatic(false); setAutomaticAugment(false) }}>
        <StoneWorkshop battle={battle} onChange={onChange} selectedId={selectedId} />
      </div>
      <details className="sect-commands">
        <summary><Settings2 size={16} aria-hidden="true" />战场设置
          {automaticAction && <b role="status">{countdown} 秒后{automaticAction === 'wave' ? '开战' : '选增幅'}</b>}
        </summary>
        <div className="sect-auto-bar">
          <label className="sect-check"><input type="checkbox" checked={automatic} onChange={event => setAutomatic(event.target.checked)} />自动开波</label>
          <label className="sect-check"><input type="checkbox" checked={automaticAugment} onChange={event => setAutomaticAugment(event.target.checked)} />自动随机选择增幅</label>
          {automaticAugment && <label className="sect-select sect-auto-strategy">自动增幅策略
            <select value={augmentStrategy} onChange={event => setAugmentStrategy(event.target.value as 'random' | 'follow-build')}>
              <option value="random">随机选择</option><option value="follow-build">优先当前流派</option>
            </select>
          </label>}
          <small role="status">{automaticAction === 'augment' ? countdown + (augmentStrategy === 'follow-build' ? ' 秒后优先选择流派增幅' : ' 秒后随机选择增幅')
            : automaticAction === 'wave' ? countdown + ' 秒后开战，选弟子或台位可暂缓'
              : waitingForChoice ? automaticAugment ? '自动随机选择增幅已暂缓' : '请先选择增幅'
                : automatic ? '备战操作完成后倒计时，首波手动开始' : '每波手动开始'}</small>
          {battle.stageId === 'endless' && <button type="button" className="sect-button" onClick={() => { setAutomatic(false); setRetreating(true); onChange(state => setPaused(state, true)) }}>撤回宗门</button>}
          {retreating && <div className="sect-inline" role="group" aria-label="确认撤退">
            <span>按已守住的 {battle.completedWaves} 层结算？</span>
            <button className="sect-button" type="button" onClick={() => setRetreating(false)}>取消</button>
            <button className="sect-button sect-button-main" type="button" onClick={() => onChange(retreatBattle)}>确认撤退并结算</button>
          </div>}
        </div>
        {pressure && <p className="sect-pressure">本层敌情 · 气血 ×{pressure.health.toFixed(1)} · 伤害 ×{pressure.damage.toFixed(1)} · 移速 ×{pressure.speed.toFixed(2)}</p>}
      </details>
    </div>}
    <div className="sect-battle-grid">
      <section className="sect-panel sect-battlefield" aria-label="山门战场">
        {preview && <EncounterReadout battle={battle} preview={preview} />}
        {preparing && preview && (next || preview.wave <= 2) && <p className="sect-intel-mobile">
          {preview.wave <= 2 && <><b>布防</b> {preview.groups.map(group => LANE_NAMES[group.lane] + ' ' + ENEMY_NAMES[group.kind] + '×' + group.count).join('、')} </>}
          {next && <><b>下波</b> {next.title}（{[...new Set(next.groups.map(group => LANE_NAMES[group.lane]))].join('、')}）</>}
        </p>}
        {expanded && <p className="sect-map-pan-hint">横向滑动查看整张战场</p>}
        <div className="sect-map-viewport" tabIndex={expanded ? 0 : undefined} aria-label={expanded ? '可横向滚动的战场' : undefined}>
          <Battlefield state={battle} showSupportCoverage={coverage} selectedPad={activePad} onUnit={chooseUnit}
            selectedCell={typeof target === 'number' ? target : null} highlightedCells={highlightedCells} previewCells={previewRange}
            targetMode={isCellSkill ? 'cell' : skill ? 'unit' : null} onPad={choosePad}
            onCell={id => { if (isCellSkill) setTarget(id) }} />
        </div>
        {preparing ? <div className="sect-map-action">
          <div>
            <strong>{pad === null ? unit ? '为' + unit.disciple.name + '选择石台' : '布阵' : '第 ' + (pad + 1) + ' 台'}</strong>
            {pad !== null && <p>射界 {displayedRange.map(cellName).join('、')}</p>}
            {rangeUnit?.disciple.role === 'body' && pad !== null && <p>阻挡格 {PADS.find(item => item.id === pad)?.blockCells.map(cellName).join('、')}</p>}
            {battle.wave > 1 && <p className="sect-wave-reward">{battle.stageId
              ? battle.logs.filter(log => log.wave === battle.wave - 1 && log.text.startsWith('补给')).at(-1)?.text
              : '进入备战 +' + WAVE_STONE_REWARD + ' 灵石'}</p>}
            <p>{changes.length > 0
              ? cost !== null
                ? formationLabel + (trial ? ' · 免费' : ' · ' + cost + ' 灵石')
                : trial ? '三席已满。选择有人的石台替换，或先让一名弟子下阵。' : '灵石不足，或已达本波转台上限。'
              : !trial && padUnit && unit?.padId === null ? '这座石台已有人，请选空台。'
                : padUnit ? padUnit.disciple.name + ' 驻守'
                  : '选弟子和石台，确认后即可开战。'}</p>
          </div>
          {trial && unit && <label className="sect-select sect-twin-pad">目标石台
            <select value={pad ?? ''} onChange={event => {
              if (event.target.value === '') setPad(null)
              else choosePad(Number(event.target.value))
            }}>
              <option value="">选择石台</option>
              {PADS.map(place => {
                const occupant = battle.units.find(candidate => candidate.padId === place.id && candidate.hp > 0)
                return <option key={place.id} value={place.id}>第 {place.id + 1} 台{occupant ? ' · ' + occupant.disciple.name : ' · 空台'}</option>
              })}
            </select>
          </label>}
          {suggestedCost !== null && pad === null && unitId === null && <button className="sect-button" type="button" disabled={busy} onClick={() => {
            onChange(state => applyFormation(state, suggested))
          }}>按敌情布阵 · {trial ? '免费' : suggestedCost + ' 灵石'}</button>}
          {(pad !== null || unitId !== null) && <div className="sect-inline">
            <button type="button" className="sect-button" onClick={() => { setPad(null); setUnitId(null); selectUnit(null) }}><X size={15} aria-hidden="true" /> 清除</button>
            {removal.length > 0 && getFormationCost(battle, removal) !== null && <button type="button" className="sect-button" disabled={busy} onClick={() => {
              onChange(state => applyFormation(state, removal))
              setPad(null)
              setUnitId(null)
              selectUnit(null)
            }}>让{removeUnit?.disciple.name}下阵</button>}
            {changes.length > 0 && <button type="button" className="sect-button sect-button-main" disabled={busy || cost === null} onClick={() => {
              onChange(state => applyFormation(state, changes))
              setPad(null)
              setUnitId(null)
            }}>确认布阵 <ArrowRight size={15} aria-hidden="true" /></button>}
          </div>}
        </div> : <div className="sect-spell-panel">
          <h3><Flame size={17} aria-hidden="true" /> 宗主术
            <span className="sect-qi-gauge" aria-label={'真元 ' + battle.qi + '/4'}>
              真元 {Array.from({ length: 4 }, (_, i) => <i key={i} data-charged={i < battle.qi} />)}
            </span>
          </h3>
          <div className="sect-spells">
            {(Object.keys(spells) as Spell[]).map(id => {
              const { name, detail } = spells[id]
              const used = battle.usedSpells.includes(id)
              return <button className="sect-spell" data-skill={id} key={id} type="button" aria-pressed={skill === id}
                onClick={() => { setSkill(skill === id ? null : id); setTarget(null) }} disabled={battle.paused || used || battle.qi < SPELL_COST[id]}>
                <span className="sect-spell-icon"><img alt="" src={import.meta.env.BASE_URL + 'sect/art/fx-' + id + '.webp'} /></span>
                <span className="sect-spell-name"><b>{name}</b><em>{used ? '本波已用' : battle.qi < SPELL_COST[id] ? '真元不足' : SPELL_COST[id] + ' 真元'}</em></span>
                <small>{id === 'sword' ? '指定一格，每敌 ' + getSwordDamage(battle) + ' 伤害' : detail}</small>
              </button>
            })}
            {battle.units.some(candidate => candidate.disciple.realm >= 4) && <button className="sect-spell" data-skill="legacy" type="button"
              aria-pressed={skill === 'legacy'} disabled={battle.paused || battle.legacyUsed}
              onClick={() => { setSkill(skill === 'legacy' ? null : 'legacy'); setTarget(null) }}>
              <span className="sect-spell-icon"><img alt="" src={import.meta.env.BASE_URL + 'sect/art/fx-legacy.webp'} /></span>
              <span className="sect-spell-name"><b>传承术</b><em>{battle.legacyUsed ? '已用' : '每局一次'}</em></span>
              <small>选择一名上阵的化神弟子</small>
            </button>}
          </div>
          {skill && <div className="sect-map-action sect-skill-target">
            <p><Crosshair size={16} aria-hidden="true" /> <strong>{skill === 'legacy' ? '传承术' : spells[skill].name}</strong> {typeof target === 'number'
              ? (highlightedCells ?? [target]).map(cellName).join('、') + ' · 当前 ' +
                battle.enemies.filter(enemy => highlightedCells?.includes(enemy.cell)).length + ' 敌'
              : targetUnit ? targetUnit.disciple.name + (skill === 'legacy'
                ? targetUnit.disciple.realm < 4 ? '尚未化神' : ' · ' + legacyEffects[targetUnit.disciple.role] : '') : isCellSkill ? '点选道路格预览。' : '点选一名驻守弟子。'}</p>
            <div className="sect-inline">
              <button type="button" className="sect-button" onClick={cancelSkill}>取消</button>
              <button type="button" className="sect-button sect-button-main" disabled={applySkill(battle) === battle} onClick={() => {
                onChange(applySkill)
                cancelSkill()
              }}>确认施术</button>
            </div>
          </div>}
        </div>}
        {battle.stageId && <SupportLegend showCoverage={coverage} onCoverageChange={setCoverage} />}
        {!preparing && recentLogs.length > 0 && <div className="sect-battle-log">
          <h3><ScrollText size={15} aria-hidden="true" /> 战况</h3>
          <ul>{recentLogs.map((log, index) => <li key={index}>{log.text}</li>)}</ul>
        </div>}
      </section>
      <aside className="sect-battle-side">
        <section className="sect-panel sect-deploy">
          <div className="sect-section-title"><h2>{trial && preparing ? '全宗备战' : '守阵弟子'}</h2>
            {trial && preparing ? <small aria-live="polite">已上阵 {deployed}/{TRIAL_DEPLOY_LIMIT}</small> : !trial && !skill && !upgradeUnit && <small>选中上阵弟子可花灵石强化</small>}
          </div>
          <div className="sect-units">
            {battle.units.map(candidate => <button key={candidate.disciple.id} className="sect-unit" data-fallen={candidate.hp <= 0} type="button"
              aria-pressed={(skill ? targetUnit?.disciple.id : selected?.disciple.id) === candidate.disciple.id}
              disabled={candidate.hp <= 0 || isCellSkill || (!preparing && candidate.padId === null)}
              onClick={() => chooseUnit(candidate.disciple.id)}>
              <DisciplePortrait role={candidate.disciple.role} />
              <span><strong>{candidate.disciple.name}</strong><small>{ROLE_INFO[candidate.disciple.role].name} · {REALM_NAMES[candidate.disciple.realm]}{candidate.disciple.technique === 'sunder' && ' · 破阵式'}</small></span>
              <span className="sect-unit-location">{unitLocation(candidate)}
                {candidate.padId !== null && <progress aria-label={candidate.disciple.name + ' 气血'} max={candidate.maxHp} value={Math.max(0, candidate.hp)} />}
              </span>
            </button>)}
          </div>
          {upgradeUnit && <UnitUpgrades key={upgradeUnit.disciple.id} battle={battle} unit={upgradeUnit} onChange={onChange}
            previewPad={displayedPad} onRangePreview={setRangePreview} />}
          {preparing && settingsUnit && <UnitSettings unit={settingsUnit} staged={Boolean(battle.stageId)} wave={battle.wave} onChange={onChange} />}
        </section>
        <section className="sect-panel sect-intel">
          {preview && <WaveIntel title="本波敌情" preview={preview} trial={trial} />}
          {next && <WaveIntel title="下一波预警" preview={next} quiet trial={trial} />}
        </section>
      </aside>
    </div>
    {!waitingForChoice && <AugmentDraft state={battle} onChoose={offer => onChange(state => chooseAugment(state, offer))} />}
  </div>
}

function waveSize(preview: WavePreview) {
  return preview.groups.reduce((sum, group) => sum + group.count, 0)
}

function WaveIntel({ title, preview, quiet, trial }: { title: string; preview: WavePreview; quiet?: boolean; trial?: boolean }) {
  const rows = <ul>{preview.groups.map((group, index) => <li key={index}>
      <img src={import.meta.env.BASE_URL + 'sect/art/' + group.kind + '.webp'} alt="" />
      <strong>{LANE_NAMES[group.lane]}</strong><span>{group.bossVariant ? BOSS_ENCOUNTERS[group.bossVariant].name : ENEMY_NAMES[group.kind]} × {group.count}{group.escort && ' · 护卫'}
        {group.castCell !== null && <> · {cellName(group.castCell)}读条</>}
        {preview.wave >= 3 && <small>{group.firstMs / 1000} 秒起{group.count > 1 && ` · 每 ${group.intervalMs / 1000} 秒一名`}</small>}</span>
    </li>)}</ul>
  return <div className={quiet ? 'sect-intel-next' : 'sect-intel-now'}>
    <div className="sect-intel-head"><h2>{title}</h2><span>第 {preview.wave} 波</span></div>
    <h3>{preview.title}</h3>
    <p>{preview.description}</p>
    {preview.counter && <p className="sect-counter">应对 · {preview.counter}</p>}
    {preview.supply && <p className="sect-supply">{preview.supply.stones
      ? '守成补给 · 灵石 +' + preview.supply.stones + ' · 真元 +' + preview.supply.mana + ' · 驻阵回血 ' + preview.supply.healPercent + '%'
      : trial ? '决胜波 · 零漏防通过试炼' : '决胜波 · 守住后结算历练材料'}</p>}
    {preview.wave < 3 ? rows : <details className="sect-wave-schedule" key={preview.wave}>
      <summary>出兵明细 · 共 {waveSize(preview)} 敌</summary>{rows}
    </details>}
    {!quiet && preview.wave <= 2 && <p className="sect-deploy-tip">建议布在 {preview.hintPads.map(id => id + 1).join('、')} 号石台</p>}
  </div>
}

function UnitSettings({ unit, staged, wave, onChange }: { unit: Unit; staged: boolean; wave: number; onChange: BattleChange }) {
  const { disciple, config } = unit
  const pad = PADS.find(pad => pad.id === unit.padId)
  function configure(patch: Parameters<typeof configureUnit>[2]) {
    onChange(state => configureUnit(state, disciple.id, patch))
  }
  if (disciple.realm < 2 && disciple.role !== 'talisman' && disciple.role !== 'alchemist' && disciple.role !== 'body') return null
  return <div className="sect-unit-settings">
    <h3>{disciple.name}的术法</h3>
    {disciple.realm >= 2 && <label className="sect-select">功法
      <select value={config.variant} disabled={disciple.realm < 3 && wave > 1}
        onChange={event => configure({ variant: Number(event.target.value) as 0 | 1 })}><option value={0}>原式</option><option value={1}>进阶变式</option></select>
    </label>}
    {disciple.realm >= 2 && <p className="sect-note">变式效果 · {VARIANT_EFFECTS[disciple.role]}</p>}
    {disciple.role === 'talisman' && <>
      <label className="sect-check"><input type="checkbox" checked={config.eliteOnly} onChange={event => configure({ eliteOnly: event.target.checked })} /> 仅对精英触发</label>
      <label className="sect-select">{staged ? '破抗印落点' : '布符位置'}
        <select disabled={!pad} value={config.targetCell ?? ''} onChange={event => configure({ targetCell: event.target.value === '' ? null : Number(event.target.value) })}>
          <option value="">{staged ? '自动选敌' : '默认覆盖格'}</option>
          {getSkillCells(unit).map(cell => <option value={cell} key={cell}>{cellName(cell)}</option>)}
        </select>
      </label>
    </>}
    {disciple.role === 'body' && <label className="sect-select">阻挡位置
      <select disabled={!pad} value={config.targetCell ?? ''} onChange={event => configure({ targetCell: event.target.value === '' ? null : Number(event.target.value) })}>
        <option value="">默认阻挡格</option>
        {pad?.blockCells.map(cell => <option value={cell} key={cell}>{cellName(cell)}</option>)}
      </select>
    </label>}
    {disciple.role === 'alchemist' && <label className="sect-select">战丹
      <select value={config.tonic} onChange={event => configure({ tonic: event.target.value === 'haste' ? 'haste' : 'rescue' })}>
        <option value="rescue">低血救急</option><option value="haste">开战提速</option>
      </select>
    </label>}
  </div>
}

function UnitUpgrades({ battle, unit, onChange, previewPad, onRangePreview }: {
  battle: BattleState; unit: Unit; onChange: BattleChange; previewPad?: number | null
  onRangePreview: (preview: boolean) => void
}) {
  const id = unit.disciple.id
  const [hoveringRange, setHoveringRange] = useState(false)
  const [focusingRange, setFocusingRange] = useState(false)
  useEffect(() => {
    onRangePreview(hoveringRange || focusingRange)
    return () => onRangePreview(false)
  }, [focusingRange, hoveringRange, onRangePreview])

  return <div className="sect-unit-upgrades">
    <h3>{unit.disciple.name} · 局内强化</h3>
    {unit.disciple.role === 'mage' && <small>高亮格包含余波。法修瞄准射程内的敌人，命中时波及后方。</small>}
    <div className="sect-upgrade-options">
      {UPGRADE_TYPES.filter(type => isUpgradeSupported(unit, type)).map(type => {
        const level = getUpgradeLevel(unit, type)
        const price = UPGRADE_COSTS[level]
        const role = unit.disciple.role
        const current = level ? getUpgradeDescription(type, level, role, Boolean(battle.stageId)) : null
        const next = price === undefined ? null : getUpgradeDescription(type, level + 1, role, Boolean(battle.stageId))
        const canBuy = getUpgradeCost(battle, id, type, level) !== null
        const extraCells = type === 'range' && next
          ? getAttackCells(unit, previewPad, level + 1).filter(cell => !getAttackCells(unit, previewPad).includes(cell))
          : null
        return <button type="button" key={type} className="sect-upgrade" aria-disabled={!canBuy}
          onClick={event => { if (canBuy && event.detail <= 1) onChange(state => purchaseUpgrade(state, id, type, level)) }}
          onPointerEnter={type === 'range' ? () => setHoveringRange(true) : undefined}
          onPointerLeave={type === 'range' ? () => setHoveringRange(false) : undefined}
          onFocus={type === 'range' ? () => setFocusingRange(true) : undefined}
          onBlur={type === 'range' ? () => setFocusingRange(false) : undefined}>
          <span className="sect-upgrade-title"><strong>{upgradeNames[type]} {level}/{UPGRADE_COSTS.length} 级</strong>
            <b>{price === undefined ? '已满级' : price + ' 灵石'}</b></span>
          <small>{current && <>{current}{next && ' → '}</>}{next}</small>
          {extraCells && <small>{extraCells.length ? '本台新增 ' + extraCells.map(cellName).join('、') : '本台下一级无新增普攻格'}</small>}
        </button>
      })}
    </div>
  </div>
}
