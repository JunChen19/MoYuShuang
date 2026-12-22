import { DisciplePortrait } from './DisciplePortrait'
import { ArrowRight, ChevronDown, Coins, Flame, Leaf, Mountain, Plus, RefreshCw, ScrollText, Shield, Sparkles, Swords, WandSparkles } from 'lucide-react'
import { AugmentDraft } from './AugmentDraft'
import { BattleReview } from './BattleReview'
import { ProgressionHall } from './ProgressionHall'
import { type OwnedArtifact, ARTIFACTS, artifactEffectText, getExpeditionDisciples, getProgressionBonuses } from './progression'
import { useMemo, useState } from 'react'
import { DEFAULT_STAGE_ID, ENDLESS_STAGE, STAGES, getStage, type StageId } from './campaign'
import { createBattle, getUpgradeLevel, UPGRADE_TYPES, type BattleState } from './combat'
import { ENEMY_NAMES, LANE_NAMES, makeWave } from './combat-data'
import { BREAKTHROUGH_COSTS, EXPANSION_COST, MAX_SEATS, REALM_NAMES, RECRUIT_COST, ROLE_INFO, type Disciple, type SectAction, type SectSave, type Seat } from './model'
import { TRIAL_STAGE_ID, isTwinTrialClear } from './twin-trial'
import { TwinTrialControls, TwinTrialEntry, TwinTrialScores, TWIN_TRIAL_LABEL } from './TwinTrial'
import './sect-training.css'

const roleIcons = { sword: Swords, mage: Flame, body: Shield, array: Sparkles, talisman: ScrollText, alchemist: Leaf }
export const OPENING_SEED = 0
export const VARIANT_EFFECTS = {
  sword: '第三剑追加 12 点穿盾伤害，每次出剑慢 0.1 秒。',
  mage: '法术可穿盾，每次施法慢 0.3 秒。',
  body: '每次出拳回复 4 点气血，基础拳伤从 14 降至 10。',
  array: '聚敌定身从 0.6 秒延至 1.2 秒，布阵间隔从 6 秒增至 7.5 秒。',
  talisman: '绊足附加 25 点穿盾伤害，备符多用 1.5 秒。',
  alchemist: '每枚战丹附加持续 5 秒的 25 点护盾，每波只能发两枚。',
} satisfies Record<Disciple['role'], string>

const artRoot = import.meta.env.BASE_URL + 'sect/art/'
const hallArtwork = artRoot + 'sect-gate.webp'

function RoleMark({ role }: { role: Disciple['role'] }) {
  const Icon = roleIcons[role] ?? WandSparkles
  return <span className="sect-role-mark" data-role={role}><Icon size={21} strokeWidth={1.6} aria-hidden="true" /></span>
}

type HallProps = {
  save: SectSave<BattleState>
  busy: boolean
  onAction: (action: SectAction<BattleState>) => void
  onBegin: (stageId: StageId) => void
  onReview?: () => void
}

export function SectHall({ save, busy, onAction, onBegin, onReview }: HallProps) {
  const [stageId, setStageId] = useState<StageId>(DEFAULT_STAGE_ID)
  const stage = getStage(stageId)
  const firstSeat = save.seats.slice(0, 3).find(seat => !seat.disciple)
  const [chosenSeatId, openSeat] = useState<number | null>(null)
  const openedSeat = save.seats.find(seat => seat.id === chosenSeatId && !seat.disciple)
  const openingGroup = makeWave(OPENING_SEED, 1)?.groups[0]
  const { artifacts, buildings, seats } = save
  const training = useMemo(() => {
    const disciples = getExpeditionDisciples({ seats, artifacts })
    const nextDisciples = disciples.map(disciple => ({
      ...disciple,
      realm: Math.min(disciple.realm + 1, REALM_NAMES.length - 1),
    }))
    const bonuses = getProgressionBonuses({ buildings })
    const currentUnits = createBattle(OPENING_SEED, disciples, DEFAULT_STAGE_ID, bonuses).units
    const nextUnits = createBattle(OPENING_SEED, nextDisciples, DEFAULT_STAGE_ID, bonuses).units
    return currentUnits.map((unit, index) => ({
      disciple: unit.disciple, health: unit.maxHp, nextHealth: nextUnits[index].maxHp,
    }))
  }, [artifacts, buildings, seats])

  return <div className="sect-hall">
    <header className="sect-hall-cover" style={{ backgroundImage: 'url("' + hallArtwork + '")' }}>
      <div className="sect-cover-content">
        <p className="sect-cover-location"><Mountain size={17} aria-hidden="true" /> {firstSeat ? '开山收徒' : stage.name}</p>
        <h1>山门守阵</h1>
        <p>{firstSeat
          ? '先收三名弟子，再选一处山关出战。每席可重抽一次。'
          : stage.description}</p>
        {firstSeat && openingGroup && <div className="sect-cover-preview">
          <span>青岚首波</span>
          <strong>{openingGroup.count} 名{ENEMY_NAMES[openingGroup.kind]}</strong>
          <span>自{LANE_NAMES[openingGroup.lane]}来犯</span>
        </div>}
        {onReview && <button type="button" className="sect-button" onClick={onReview} disabled={busy}>
          <ScrollText size={16} aria-hidden="true" /> 上次战报
        </button>}
      </div>
      <div className="sect-meters" role="group" aria-label="宗门资源">
        <span><ScrollText size={15} aria-hidden="true" /> 名册 <b>{training.length}/{seats.length}</b></span>
        <span><Coins size={15} aria-hidden="true" /> 历练材料 <b>{save.materials}</b></span>
      </div>
    </header>

    {!firstSeat && <TwinTrialEntry unlocked={Boolean(save.sunderUnlocked)} previous={save.lastTrialResult?.report}
      busy={busy} onBegin={() => onBegin(TRIAL_STAGE_ID)} />}
    {!firstSeat && <section className="sect-panel sect-routes" aria-label="选择关卡">
      <h2>选择关卡</h2>
      <div className="sect-route-options">
        {[...STAGES, ENDLESS_STAGE].map(route => <button type="button" key={route.id} aria-pressed={stageId === route.id}
          className="sect-route-card" onClick={() => setStageId(route.id)}>
          <img alt="" src={artRoot + (route.id === 'mountain' || route.id === 'endless' ? 'battlefield' : 'battlefield-' + route.id) + '.webp'} />
          <span><strong>{route.name}</strong><b>{route.id === 'endless' ? '无限层' : route.waveCount + ' 波'}</b></span>
          <small>{route.routeRule}</small>
          <small>{route.id === 'endless' ? '逐层奖励 · 随时撤回' : '通关 ' + route.clearMaterials + '～' + (route.clearMaterials + 2) + ' 份材料'}</small>
        </button>)}
      </div>
      <button type="button" className="sect-button sect-button-gold" onClick={() => onBegin(stageId)} disabled={busy}>
        <Swords size={17} aria-hidden="true" /> 前往备战 <ArrowRight size={16} aria-hidden="true" />
      </button>
    </section>}
    {firstSeat && <Recruitment key={firstSeat.id} seat={firstSeat} free balance={save.materials} busy={busy} onAction={onAction} />}
    {(training.length > 0 || !firstSeat) && <section className="sect-panel sect-roster">
      <div className="sect-section-title">
        <div>
          <h2>宗门名册</h2>
          <p className="sect-note">{firstSeat ? '收齐三名开山弟子后可突破。' : '出战气血已计入宗门建筑与已装备法器。'}</p>
        </div>
        {!firstSeat && <button className="sect-button" type="button" disabled={busy || save.seats.length === MAX_SEATS || save.materials < EXPANSION_COST}
          onClick={() => onAction({ type: 'expand' })}><Plus size={16} aria-hidden="true" /> {save.seats.length === MAX_SEATS ? '已达六席' : '扩一席 · ' + EXPANSION_COST + ' 材料'}</button>}
      </div>
      {training.length > 0 && <div className="sect-roster-grid">
        {training.map(({ disciple, health, nextHealth }) => <DiscipleCard key={disciple.id} disciple={disciple}
          health={health} nextHealth={nextHealth} balance={save.materials} busy={busy}
          founded={!firstSeat} sunderUnlocked={Boolean(save.sunderUnlocked)} onAction={onAction} />)}
      </div>}
      {!firstSeat && save.seats.some(seat => !seat.disciple) && <div className="sect-empty-seats">
        {save.seats.filter(seat => !seat.disciple).map(seat => <button key={seat.id} type="button" className="sect-button" aria-pressed={seat.id === chosenSeatId}
          onClick={() => openSeat(seat.id === chosenSeatId ? null : seat.id)}><Plus size={16} aria-hidden="true" /> 第 {seat.id} 席 · {seat.id === chosenSeatId ? '收起候选' : '查看候选'}</button>)}
      </div>}
    </section>}
    {!firstSeat && <ProgressionHall save={save} busy={busy} onAction={onAction} />}
    {!firstSeat && openedSeat && <Recruitment key={openedSeat.id} seat={openedSeat} balance={save.materials} busy={busy} onAction={onAction} />}
  </div>
}

function Recruitment({ seat, free = false, balance, busy, onAction }: {
  seat: Seat
  free?: boolean
  balance: number
  busy: boolean
  onAction: HallProps['onAction']
}) {
  return <section className="sect-panel sect-recruit">
    <div className="sect-section-title">
      <div><h2>第 {seat.id} 席 · 三选一</h2><p>{free ? '开宗免费收徒' : '确认入宗消耗 ' + RECRUIT_COST + ' 份材料'}</p></div>
      <button className="sect-button" type="button" disabled={busy || seat.refreshed} onClick={() => onAction({ type: 'refresh', seatId: seat.id })}>
        <RefreshCw size={15} aria-hidden="true" /> {seat.refreshed ? '已重抽' : '免费重抽'}
      </button>
    </div>
    <div className="sect-candidate-grid">
      {seat.candidates.map(disciple => <article className="sect-candidate" data-role={disciple.role} key={disciple.id}>
        <div className="sect-candidate-art" aria-hidden="true">
          <DisciplePortrait role={disciple.role} />
        </div>
        <div className="sect-candidate-body">
          <div className="sect-candidate-name"><RoleMark role={disciple.role} /><div><h3>{disciple.name}</h3><span>{ROLE_INFO[disciple.role].name}</span></div></div>
          <p>{ROLE_INFO[disciple.role].description}</p>
          <button className="sect-button sect-button-main" type="button" disabled={busy || (!free && balance < RECRUIT_COST)}
            aria-label={'收 ' + disciple.name + ' 入宗'} onClick={() => onAction({ type: 'recruit', seatId: seat.id, candidateId: disciple.id })}>收为弟子 <ArrowRight size={15} aria-hidden="true" /></button>
        </div>
      </article>)}
    </div>
  </section>
}

const legacyEffects = {
  sword: '击破覆盖内首敌护盾并造成穿盾伤害。',
  mage: '对覆盖内全体敌人造成穿盾法伤。',
  body: '短时间内可额外阻挡两名敌人。',
  array: '强制定住覆盖内敌人，对首领的定身时间较短。',
  talisman: '强制控制覆盖内敌人并造成穿盾法伤。',
  alchemist: '为覆盖内友方恢复气血并附加护盾。',
} satisfies Record<Disciple['role'], string>

function DiscipleCard({ disciple, health, nextHealth, balance, busy, founded, sunderUnlocked, onAction }: {
  disciple: Disciple
  health: number
  nextHealth: number
  balance: number
  busy: boolean
  founded: boolean
  sunderUnlocked: boolean
  onAction: HallProps['onAction']
}) {
  const { realm, branch, id } = disciple
  const cost = BREAKTHROUGH_COSTS[realm]
  const role = ROLE_INFO[disciple.role]
  const variantEffect = disciple.role === 'talisman' ? '施加破抗印时附加 25 点穿盾法伤，备符多用 1.5 秒。' : VARIANT_EFFECTS[disciple.role]
  const legacyEffect = legacyEffects[disciple.role]
  const unlock = [
    '两脉择一，筑基后锁定所选功法。',
    '解锁进阶变式，可在出战前或首波备战时切换。',
    '往后每波备战都可切换原式与进阶变式。',
    '解锁职业传承，全宗每局共用一次。',
  ][realm]
  const nextRealm = REALM_NAMES[realm + 1]

  return <article className="sect-disciple sect-training-card" data-role={disciple.role} aria-label={disciple.name}>
    <div className="sect-person sect-training-person">
      <DisciplePortrait role={disciple.role} />
      <div><h3>{disciple.name}</h3><p>{role.name}</p></div>
      <strong className="sect-training-realm">{REALM_NAMES[realm]}</strong>
    </div>
    <ol className="sect-training-path" aria-label="修行境界">
      {REALM_NAMES.map((name, index) => <li key={name} aria-current={index === realm ? 'step' : undefined}
        data-reached={index < realm} data-next={index === realm + 1}>{name}</li>)}
    </ol>
    <p className="sect-training-branch">{realm > 0 ? role.branches[branch] : role.description}</p>
    <div className="sect-training-health">
      <div><span>{cost === undefined ? '出战气血' : '当前出战气血'}</span><strong>{health}</strong></div>
      {cost !== undefined && <>
        <ArrowRight size={18} aria-hidden="true" />
        <div><span>{nextRealm}后</span><strong>{nextHealth} <small>+{nextHealth - health}</small></strong></div>
      </>}
    </div>
    {cost === undefined ? <div className="sect-training-max">
      <p><Sparkles size={16} aria-hidden="true" /> <strong>境界已满</strong></p>
      <p>职业传承 · {legacyEffect} 全宗每局共用一次。</p>
    </div> : <details className="sect-training-detail">
      <summary>
        <span><strong>下阶 · {nextRealm}</strong><small>{cost} 份材料{founded && balance < cost ? ' · 尚缺 ' + (cost - balance) + ' 份' : ''}</small></span>
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      <div className="sect-study sect-training-study">
        <p>{unlock}</p>
        {realm === 1 && <p className="sect-note">{variantEffect}</p>}
        {realm === 3 && <p className="sect-note">{legacyEffect}</p>}
        {realm === 0 ? <div className="sect-training-options">
          {([0, 1] as const).map(choice => {
            const [name, effect] = role.branches[choice].split(' · ')
            return <div key={choice} className="sect-training-option">
              <h4>{name}</h4>
              <p>{effect}</p>
              <button type="button" className="sect-button sect-button-main" disabled={busy || !founded || balance < cost}
                aria-label={disciple.name + '修习' + name + '并筑基，消耗' + cost + '份材料'}
                onClick={() => onAction({ type: 'breakthrough', discipleId: id, branch: choice })}>择此筑基</button>
            </div>
          })}
        </div> : <button type="button" className="sect-button sect-button-main" disabled={busy || !founded || balance < cost}
          onClick={() => onAction({ type: 'breakthrough', discipleId: id })}>突破至{nextRealm} · {cost} 份材料</button>}
      </div>
    </details>}
    {realm >= 2 && <div className="sect-training-config">
      <label className="sect-select">出战功法
        <select disabled={busy || !founded} value={disciple.variant ?? 0} onChange={event => onAction({ type: 'configure', discipleId: id, variant: event.target.value === '1' ? 1 : 0 })}>
          <option value={0}>原式</option><option value={1}>进阶变式</option>
        </select>
      </label>
      <p className="sect-note">变式效果 · {variantEffect}</p>
    </div>}
    {sunderUnlocked && <div className="sect-twin-technique">
      <label className="sect-select">出战招式
        <select disabled={busy} value={disciple.technique ?? ''} onChange={event => onAction(
          { type: 'configureTechnique', discipleId: id, technique: event.target.value === 'sunder' ? 'sunder' : undefined },
        )}>
          <option value="">常规攻击</option><option value="sunder">破阵式</option>
        </select>
      </label>
      <p className="sect-note">装备后优先攻击射界内的带盾敌人，绕过 65% 的护盾减伤，对无盾敌人的普攻伤害降低 15%。</p>
    </div>}
  </article>
}

export function SectResult({ report, materials, balance, claimed, drop, busy, onReturn, trialUnlocked, previousTrial, onRetryTrial, onExitTrial }: {
  report: BattleState
  materials: number
  balance: number
  claimed?: boolean
  drop?: OwnedArtifact
  busy: boolean
  onReturn: () => void
  trialUnlocked?: boolean
  previousTrial?: BattleState
  onRetryTrial?: () => void
  onExitTrial?: () => void
}) {
  if (report.stageId === TRIAL_STAGE_ID) {
    const cleared = isTwinTrialClear(report)
    return <section className="sect-panel sect-twin-result" data-outcome={cleared ? 'won' : 'lost'}>
      <div className="sect-result-head">
        <div className="sect-seal"><Swords size={26} aria-hidden="true" /></div>
        <h1 tabIndex={-1}>{cleared ? '双路无漏' : '试炼未通过'}</h1>
        <p>{TWIN_TRIAL_LABEL} · 守完 {report.completedWaves}/{getStage(TRIAL_STAGE_ID).waveCount} 波 · 山门余 {report.gate} 点耐久</p>
        <p>{cleared ? trialUnlocked ? '破阵式已解锁，可在宗门名册调整装备。' : '首通解锁「破阵式」，宗门全员可装备。' : '歼灭北、南两路敌人并保持零漏防即可通过。'}</p>
      </div>
      <TwinTrialScores report={report} previous={previousTrial} />
      <TwinTrialControls busy={busy} onRetryTrial={onRetryTrial} onExitTrial={onExitTrial ?? onReturn} />
    </section>
  }
  const upgrades = report.units.reduce((total, unit) => total + UPGRADE_TYPES.reduce((levels, type) => levels + getUpgradeLevel(unit, type), 0), 0)
  const won = report.phase === 'won'
  const stage = getStage(report.stageId)
  const nextBalance = balance + (claimed ? 0 : materials)
  return <section className="sect-panel sect-result" data-outcome={won ? 'won' : 'lost'} style={{ backgroundImage: 'linear-gradient(#09161276, #091612 58%), url("' + hallArtwork + '")' }}>
    <div className="sect-result-head">
      <div className="sect-seal"><Mountain size={27} aria-hidden="true" /></div>
      <h1>{report.retreated ? '携获归宗' : won ? '山门无恙' : '山门失守'}</h1>
      <p>{report.stageId ? stage.name : '归山道'} · 守完 {report.completedWaves}{report.stageId === 'endless' ? ' 层' : '/' + stage.waveCount + ' 波'} · 山门余 {report.gate} 点耐久</p>
      {report.kills !== undefined && <p>击败 {report.kills} 敌 · 临阵强化 {upgrades} 次</p>}
    </div>
    <div className="sect-reward"><Coins size={20} aria-hidden="true" /><strong>历练材料 +{materials}</strong><span>{claimed ? '已领取 · ' : '领取后 · '}{nextBalance} 份</span></div>
    {drop && <p className="sect-note">法器已入库 · {ARTIFACTS[drop.definitionId].name + ' · ' + artifactEffectText(drop.definitionId, drop.level)}</p>}
    {!claimed && report.completedWaves >= 1 && <p className="sect-note">领取时有机会获得法器，守成层数越高，掉落机会与品阶越高。</p>}
    {report.stageId && <p className="sect-note">{report.stageId === 'endless' ? '守至第 ' + report.completedWaves + ' 层，历练材料随守成层数增长。' : won
      ? '通关 ' + stage.clearMaterials + ' 份 · 山门耐久奖励 ' + (materials - stage.clearMaterials) + ' 份'
      : '失守按已守波数结算，本关败局最多可得 ' + stage.partialMaterials + ' 份。'}</p>}
    <p className="sect-note">专精 {report.units.filter(unit => unit.specialization).length} 人 · 精炼 {report.units.reduce((total, unit) => total + (unit.refinements?.damage ?? 0) + (unit.refinements?.health ?? 0), 0)} 次 · 机关 {report.roadTraps?.length ?? 0} 座</p>
    <AugmentDraft state={report} onChoose={() => {}} />
    <BattleReview report={report} />
    <div className="sect-result-columns">
      <div><h3>失守路线</h3>{report.leaks.length === 0 ? <p>无敌人入门</p> : <ul>{report.leaks.map((leak, index) =>
        <li key={index}>第 {leak.wave} 波 · {LANE_NAMES[leak.lane]} · {ENEMY_NAMES[leak.kind]} −{leak.damage} 耐久</li>)}</ul>}</div>
      <div><h3>倒地弟子</h3>{report.fallen.length === 0 ? <p>无弟子倒地</p> : <ul>{report.fallen.map((unit, index) =>
        <li key={unit.discipleId + '-' + index}>第 {unit.wave} 波 · {unit.name}</li>)}</ul>}<p>所有弟子回宗后恢复。</p></div>
    </div>
    {nextBalance < BREAKTHROUGH_COSTS[0] && <p className="sect-note">离首次筑基还差 {BREAKTHROUGH_COSTS[0] - nextBalance} 份材料。</p>}
    <button className="sect-button sect-button-main" type="button" disabled={busy} onClick={onReturn}>
      {claimed ? '返回宗门' : '领取历练材料'} <ArrowRight size={17} aria-hidden="true" />
    </button>
  </section>
}
