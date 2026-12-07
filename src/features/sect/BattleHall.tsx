import { ArrowRight, Coins, Crosshair, Flame, Maximize, Minimize, Pause, Play, ScrollText, Shield, X } from 'lucide-react'
import { useEffect, useRef, useState, type KeyboardEvent } from 'react'
import {
  applyFormation, castLegacy, castSpell, configureUnit, getFormationCost, getPreview,
  getSpellTargets, setPaused, SPELL_COST, startWave, WAVE_COUNT, type BattleState, type Spell,
} from './combat'
import { CELLS, ENEMY_NAMES, LANE_NAMES, PADS, type WavePreview } from './combat-data'
import { REALM_NAMES, ROLE_INFO } from './model'
import { Battlefield } from './Battlefield'
import { DisciplePortrait, VARIANT_EFFECTS } from './SectHall'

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

function cellName(id: number) {
  const cell = CELLS.find(cell => cell.id === id)
  return cell ? LANE_NAMES[cell.lane] + '第 ' + (id >= 12 ? id - 11 : id % 4 + 1) + ' 格' : '道路'
}

function unitLocation(unit: Unit) {
  return unit.hp <= 0 ? '已倒地' : unit.padId === null ? '待上阵' : '第 ' + (unit.padId + 1) + ' 台'
}

export function BattleHall({ battle, onChange }: { battle: BattleState; onChange: BattleChange }) {
  const [expanded, setExpanded] = useState(false)
  const stageRef = useRef<HTMLDivElement>(null)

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
    const controls = event.currentTarget.querySelectorAll<HTMLElement>('button:not([disabled]), select:not([disabled]), input:not([disabled]), [tabindex="0"]')
    const first = controls[0]
    const last = controls[controls.length - 1]
    const edge = event.shiftKey ? first : last
    if (document.activeElement !== edge) return
    event.preventDefault()
    const destination = event.shiftKey ? last : first
    destination?.focus()
  }

  return <div ref={stageRef} className="sect-battle-stage" data-expanded={expanded} role={expanded ? 'dialog' : undefined}
    aria-label={expanded ? '放大的归山道战场' : undefined} aria-modal={expanded || undefined} onKeyDown={handleKeyDown}>
    <BattleWave key={battle.wave + '-' + battle.phase} battle={battle} onChange={onChange}
      expanded={expanded} onZoom={() => setExpanded(value => !value)} />
  </div>
}

function BattleWave({ battle, onChange, expanded, onZoom }: {
  battle: BattleState
  onChange: BattleChange
  expanded: boolean
  onZoom: () => void
}) {
  const [unitId, setUnitId] = useState<string | null>(null)
  const [pad, setPad] = useState<number | null>(null)
  const [skill, setSkill] = useState<Skill | null>(null)
  const [target, setTarget] = useState<string | number | null>(null)
  const preparing = battle.phase === 'prepare'
  const unit = battle.units.find(candidate => candidate.disciple.id === unitId)
  const padUnit = pad === null ? undefined : battle.units.find(candidate => candidate.padId === pad && candidate.hp > 0)
  const targetUnit = battle.units.find(candidate => candidate.disciple.id === target)
  const isCellSkill = skill === 'sword' || skill === 'mountain'
  const changes: Formation = []
  if (unit && unit.hp > 0 && pad !== null && unit.padId !== pad) {
    if (padUnit && unit.padId !== null) changes.push({ discipleId: padUnit.disciple.id, padId: unit.padId })
    if (!padUnit || unit.padId !== null) changes.push({ discipleId: unit.disciple.id, padId: pad })
  }
  const cost = changes.length ? getFormationCost(battle, changes) : null

  function cancelSkill() { setSkill(null); setTarget(null) }

  function choosePad(id: number) {
    if (preparing) {
      setPad(id)
      return
    }
    if (skill === 'guard' || skill === 'legacy') {
      const occupant = battle.units.find(candidate => candidate.padId === id && candidate.hp > 0)
      if (occupant) setTarget(occupant.disciple.id)
    }
  }

  function applySkill(state: BattleState) {
    if (skill === null || target === null) return state
    if (skill === 'legacy') return typeof target === 'string' ? castLegacy(state, target) : state
    return castSpell(state, skill, target)
  }

  const highlightedCells = target === null || !skill ? undefined
    : skill === 'legacy' ? PADS.find(item => item.id === targetUnit?.padId)?.cells
      : getSpellTargets(battle, skill, target)
  const preview = getPreview(battle)
  const next = getPreview(battle, 1)
  const opening = preparing && battle.wave === 1 && battle.units.every(candidate => candidate.padId === null)
  const suggested = opening && preview ? battle.units.slice(0, preview.hintPads.length).map(
    (candidate, index) => ({ discipleId: candidate.disciple.id, padId: preview.hintPads[index] }),
  ) : []
  const suggestedCost = getFormationCost(battle, suggested)
  const recentLogs = battle.logs.slice(-3).reverse()

  return <div className="sect-battle">
    <header className="sect-wave-strip" aria-label="守山进度">
      <div className="sect-wave-title">
        <h1>归山道</h1>
        <span>第 {battle.wave}/{WAVE_COUNT} 波 · {preparing ? '备战中' : battle.paused ? '已暂停' : '交战中'}</span>
      </div>
      <div className="sect-wave-pips" aria-hidden="true">
        {Array.from({ length: WAVE_COUNT }, (_, index) => <i className={index < battle.completedWaves ? 'is-complete' : index + 1 === battle.wave ? 'is-current' : ''} key={index} />)}
      </div>
      <div className="sect-meters sect-battle-meters" role="group" aria-label="山门资源">
        <span><Shield size={15} aria-hidden="true" /> 耐久 <b>{battle.gate}/8</b></span>
        <span><Coins size={15} aria-hidden="true" /> 灵石 <b>{battle.stones}</b></span>
        <span><Flame size={15} aria-hidden="true" /> 真元 <b>{battle.qi}/4</b></span>
      </div>
      {preparing
        ? <button type="button" className="sect-button sect-button-main sect-wave-control" onClick={() => onChange(startWave)} disabled={opening || (changes.length > 0 && cost !== null)}>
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
    <div className="sect-battle-grid">
      <section className="sect-panel sect-battlefield" aria-label="山门战场">
        {preparing && preview && <p className="sect-intel-mobile">
          <b>本波</b> {preview.groups.map(group => LANE_NAMES[group.lane] + ' ' + ENEMY_NAMES[group.kind] + '×' + group.count).join('、')}
          {next && <> · <b>下波</b> {next.title}（{[...new Set(next.groups.map(group => LANE_NAMES[group.lane]))].join('、')}）</>}
        </p>}
        {expanded && <p className="sect-map-pan-hint">横向滑动查看整张战场</p>}
        <div className="sect-map-viewport" tabIndex={expanded ? 0 : undefined} aria-label={expanded ? '可横向滚动的战场' : undefined}>
          <Battlefield state={battle} selectedPad={preparing ? pad : targetUnit?.padId} selectedUnit={unitId}
            selectedCell={typeof target === 'number' ? target : null} highlightedCells={highlightedCells}
            targetMode={isCellSkill ? 'cell' : skill ? 'unit' : null} onPad={choosePad}
            onCell={id => { if (isCellSkill) setTarget(id) }} />
        </div>
        {preparing ? <div className="sect-map-action">
          <div>
            <strong>{pad === null ? unit ? '为' + unit.disciple.name + '选择石台' : '布阵' : '第 ' + (pad + 1) + ' 台'}</strong>
            {pad !== null && <p>{'射界 ' + (PADS.find(item => item.id === pad)?.cells.map(cellName).join('、') ?? '')}</p>}
            {unit?.disciple.role === 'body' && pad !== null && <p>阻挡格 {PADS.find(item => item.id === pad)?.blockCells.map(cellName).join('、')}</p>}
            <p>{changes.length > 0
              ? cost !== null
                ? (changes.length === 2 ? '对调两人' : unit?.padId === null ? '首次部署' : '转台') + ' · ' + cost + ' 灵石'
                : '灵石不足，或已达本波转台上限。'
              : padUnit && unit && unit.padId === null ? '这座石台已有人，请选空台。'
                : padUnit ? padUnit.disciple.name + ' 驻守'
                  : unit?.padId !== null && unit?.padId === pad ? '弟子已驻守此台。' : '选弟子和石台，确认后即可开战。'}</p>
          </div>
          {suggestedCost !== null && pad === null && unitId === null && <button className="sect-button" type="button" onClick={() => {
            onChange(state => applyFormation(state, suggested))
          }}>按敌情布阵 · {suggestedCost} 灵石</button>}
          {(pad !== null || unitId !== null) && <div className="sect-inline">
            <button type="button" className="sect-button" onClick={() => { setPad(null); setUnitId(null) }}><X size={15} aria-hidden="true" /> 清除</button>
            {changes.length > 0 && <button type="button" className="sect-button sect-button-main" disabled={cost === null} onClick={() => {
              onChange(state => applyFormation(state, changes))
              setPad(null)
              setUnitId(null)
            }}>确认布阵 <ArrowRight size={15} aria-hidden="true" /></button>}
          </div>}
        </div> : <div className="sect-spell-panel">
          <h3><Flame size={17} aria-hidden="true" /> 宗主术</h3>
          <div className="sect-spells">
            {(Object.keys(spells) as Spell[]).map(id => {
              const { name, detail } = spells[id]
              const used = battle.usedSpells.includes(id)
              return <button className="sect-spell" data-skill={id} key={id} type="button" aria-pressed={skill === id}
                onClick={() => { setSkill(skill === id ? null : id); setTarget(null) }} disabled={battle.paused || used || battle.qi < SPELL_COST[id]}>
                <span className="sect-spell-icon"><img alt="" src={import.meta.env.BASE_URL + 'sect/art/fx-' + id + '.webp'} /></span>
                <span className="sect-spell-name"><b>{name}</b><em>{used ? '本波已用' : SPELL_COST[id] + ' 真元'}</em></span>
                <small>{detail}</small>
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
        {!preparing && recentLogs.length > 0 && <div className="sect-battle-log">
          <h3><ScrollText size={15} aria-hidden="true" /> 战况</h3>
          <ul>{recentLogs.map((log, index) => <li key={index}>{log.text}</li>)}</ul>
        </div>}
      </section>
      <aside className="sect-battle-side">
        <section className="sect-panel sect-deploy">
          <div className="sect-section-title"><h2>守阵弟子</h2></div>
          <div className="sect-units">
            {battle.units.map(candidate => <button key={candidate.disciple.id} className="sect-unit" data-fallen={candidate.hp <= 0} type="button"
              aria-pressed={unitId === candidate.disciple.id || targetUnit?.disciple.id === candidate.disciple.id}
              disabled={candidate.hp <= 0 || (!preparing && (candidate.padId === null || (skill !== 'guard' && skill !== 'legacy')))}
              onClick={() => preparing ? setUnitId(candidate.disciple.id === unitId ? null : candidate.disciple.id) : setTarget(candidate.disciple.id)}>
              <DisciplePortrait role={candidate.disciple.role} />
              <span><strong>{candidate.disciple.name}</strong><small>{ROLE_INFO[candidate.disciple.role].name} · {REALM_NAMES[candidate.disciple.realm]}</small></span>
              <span className="sect-unit-location">{unitLocation(candidate)}
                {candidate.padId !== null && <progress aria-label={candidate.disciple.name + ' 气血'} max={candidate.maxHp} value={Math.max(0, candidate.hp)} />}
              </span>
            </button>)}
          </div>
          {preparing && unit && <UnitSettings unit={unit} wave={battle.wave} onChange={onChange} />}
        </section>
        <section className="sect-panel sect-intel">
          {preview && <WaveIntel title="本波敌情" preview={preview} />}
          {next && <WaveIntel title="下一波预警" preview={next} quiet />}
        </section>
      </aside>
    </div>
  </div>
}

function WaveIntel({ title, preview, quiet }: { title: string; preview: WavePreview; quiet?: boolean }) {
  return <div className={quiet ? 'sect-intel-next' : 'sect-intel-now'}>
    <div className="sect-intel-head"><h2>{title}</h2><span>第 {preview.wave} 波</span></div>
    <h3>{preview.title}</h3>
    <p>{preview.description}</p>
    <ul>{preview.groups.map((group, index) => <li key={index}>
      <img src={import.meta.env.BASE_URL + 'sect/art/' + group.kind + '.webp'} alt="" />
      <strong>{LANE_NAMES[group.lane]}</strong><span>{ENEMY_NAMES[group.kind]} × {group.count}
        {!quiet && group.castCell !== null && <> · {cellName(group.castCell)}读条</>}</span>
    </li>)}</ul>
    {!quiet && preview.wave <= 2 && <p className="sect-deploy-tip">建议布在 {preview.hintPads.map(id => id + 1).join('、')} 号石台</p>}
  </div>
}

function UnitSettings({ unit, wave, onChange }: { unit: Unit; wave: number; onChange: BattleChange }) {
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
      <label className="sect-select">布符位置
        <select disabled={!pad} value={config.targetCell ?? ''} onChange={event => configure({ targetCell: event.target.value === '' ? null : Number(event.target.value) })}>
          <option value="">默认覆盖格</option>
          {pad?.cells.map(cell => <option value={cell} key={cell}>{cellName(cell)}</option>)}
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
