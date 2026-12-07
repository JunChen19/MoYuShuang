import { ArrowRight, Coins, Flame, Leaf, Mountain, Plus, RefreshCw, ScrollText, Shield, Sparkles, Swords, WandSparkles } from 'lucide-react'
import { useState } from 'react'
import type { BattleState } from './combat'
import { ENEMY_NAMES, LANE_NAMES, makeWave } from './combat-data'
import { BREAKTHROUGH_COSTS, EXPANSION_COST, MAX_SEATS, REALM_NAMES, RECRUIT_COST, ROLE_INFO, type Disciple, type SectAction, type SectSave, type Seat } from './model'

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

const hallArtwork = import.meta.env.BASE_URL + 'sect/shanmen.webp'

export function RoleMark({ role }: { role: Disciple['role'] }) {
  const Icon = roleIcons[role] ?? WandSparkles
  return <span className="sect-role-mark" data-role={role}><Icon size={21} strokeWidth={1.6} aria-hidden="true" /></span>
}

type HallProps = {
  save: SectSave<BattleState>
  busy: boolean
  onAction: (action: SectAction<BattleState>) => void
  onBegin: () => void
}

export function SectHall({ save, busy, onAction, onBegin }: HallProps) {
  const firstSeat = save.seats.slice(0, 3).find(seat => !seat.disciple)
  const [chosenSeatId, openSeat] = useState<number | null>(null)
  const [study, setStudy] = useState<string | null>(null)
  const openedSeat = save.seats.find(seat => seat.id === chosenSeatId && !seat.disciple)
  const openingGroup = makeWave(OPENING_SEED, 1)?.groups[0]
  const ready = save.seats.filter(seat => seat.disciple)

  return <div className="sect-hall">
    <section className="sect-hall-cover" style={{ backgroundImage: 'linear-gradient(90deg, #142822ef, #1428229c 48%, #14282210), url("' + hallArtwork + '")' }}>
      <div>
        <Mountain size={26} aria-hidden="true" />
        <h2>{firstSeat ? '今日开山' : '归山道·山门'}</h2>
        <p>{firstSeat
          ? '从来投的弟子中选出三人。每席都能重新抽签一次。'
          : '守阵前可预览两波敌情，按来敌路线安排弟子。'}</p>
        {firstSeat
          ? <div className="sect-cover-preview">
              <span>首波敌情</span>
              <strong>{openingGroup?.count} 名杂兵</strong>
              <span>自{openingGroup && LANE_NAMES[openingGroup.lane]}来犯</span>
            </div>
          : <button type="button" className="sect-button sect-button-gold" onClick={onBegin} disabled={busy}><Swords size={17} aria-hidden="true" /> 前往备战 <ArrowRight size={16} aria-hidden="true" /></button>}
      </div>
    </section>

    {firstSeat && <Recruitment key={firstSeat.id} seat={firstSeat} free balance={save.materials} busy={busy} onAction={onAction} />}
    <section className="sect-panel sect-roster">
      <div className="sect-section-title">
        <div><h2>宗门名册</h2><p>{firstSeat ? '开宗三席，弟子同职也可入宗。' : '境界与功法按弟子独立培养。'}</p></div>
        {!firstSeat && <button className="sect-button" type="button" disabled={busy || save.seats.length === MAX_SEATS || save.materials < EXPANSION_COST}
          onClick={() => onAction({ type: 'expand' })}><Plus size={16} aria-hidden="true" /> {save.seats.length === MAX_SEATS ? '已达六席' : '扩一席 · ' + EXPANSION_COST + ' 材料'}</button>}
      </div>
      {ready.length > 0 && <div className="sect-roster-grid">
        {ready.map(({ id, disciple }) => disciple && <DiscipleCard key={id} disciple={disciple} balance={save.materials}
          busy={busy || Boolean(firstSeat)} expanded={study === disciple.id}
          onToggle={() => setStudy(study === disciple.id ? null : disciple.id)} onAction={onAction} />)}
      </div>}
      {!firstSeat && save.seats.some(seat => !seat.disciple) && <div className="sect-empty-seats">
        {save.seats.filter(seat => !seat.disciple).map(seat => <button key={seat.id} type="button" className="sect-button" aria-pressed={seat.id === chosenSeatId}
          onClick={() => openSeat(seat.id === chosenSeatId ? null : seat.id)}><Plus size={16} aria-hidden="true" /> 第 {seat.id} 席 · {seat.id === chosenSeatId ? '收起候选' : '查看候选'}</button>)}
      </div>}
      {firstSeat && ready.length === 0 && <p className="sect-note">第一名弟子入宗后将在这里登册。</p>}
    </section>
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
        <RefreshCw size={15} aria-hidden="true" /> {seat.refreshed ? '已重抽' : '重抽整批 · 免费'}
      </button>
    </div>
    <div className="sect-candidate-grid">
      {seat.candidates.map(disciple => <article className="sect-candidate" key={disciple.id}>
        <RoleMark role={disciple.role} />
        <div className="sect-candidate-name"><h3>{disciple.name}</h3><span>{ROLE_INFO[disciple.role].name}</span></div>
        <p>{ROLE_INFO[disciple.role].description}</p>
        <button className="sect-button sect-button-main" type="button" disabled={busy || (!free && balance < RECRUIT_COST)}
          aria-label={'收 ' + disciple.name + ' 入宗'} onClick={() => onAction({ type: 'recruit', seatId: seat.id, candidateId: disciple.id })}>收为弟子 <ArrowRight size={15} aria-hidden="true" /></button>
      </article>)}
    </div>
  </section>
}

function DiscipleCard({ disciple, balance, busy, expanded, onToggle, onAction }: {
  disciple: Disciple
  balance: number
  busy: boolean
  expanded: boolean
  onToggle: () => void
  onAction: HallProps['onAction']
}) {
  const realm = disciple.realm
  const cost = BREAKTHROUGH_COSTS[realm]
  const role = ROLE_INFO[disciple.role]
  return <article className="sect-disciple">
    <div className="sect-person"><RoleMark role={disciple.role} /><div><h3>{disciple.name}</h3><p>{role.name} · {REALM_NAMES[realm]}</p></div></div>
    {realm > 0 && disciple.branch != null && <p className="sect-note">{role.branches[disciple.branch]}</p>}
    {realm < 4 && <button className="sect-button" type="button" aria-expanded={expanded} onClick={onToggle} disabled={busy}>
      {expanded ? '收起突破' : '突破至' + REALM_NAMES[realm + 1] + ' · ' + cost + ' 材料'}
    </button>}
    {expanded && realm < 4 && <div className="sect-study">
      {realm === 0 ? [0, 1].map(branch => <button key={branch} type="button" className="sect-button" disabled={busy || balance < cost}
        onClick={() => onAction({ type: 'breakthrough', discipleId: disciple.id, branch: branch as 0 | 1 })}>{role.branches[branch]}</button>)
        : <>
          <p>{['', '解锁进阶变式，本局开阵前配置。', '每波备战皆可重新配置功法。', '解锁职业传承，全宗每局可用一次。'][realm]}</p>
          <button type="button" className="sect-button sect-button-main" disabled={busy || balance < cost}
            onClick={() => onAction({ type: 'breakthrough', discipleId: disciple.id })}>确认突破</button>
        </>}
      {balance < cost && <p className="sect-note">还差 {cost - balance} 份材料</p>}
    </div>}
    {realm >= 2 && <><label className="sect-select">出战功法
      <select disabled={busy} value={disciple.variant ?? 0} onChange={event => onAction({ type: 'configure', discipleId: disciple.id, variant: Number(event.target.value) as 0 | 1 })}>
        <option value={0}>原式</option><option value={1}>进阶变式</option>
      </select>
    </label><p className="sect-note">变式效果 · {VARIANT_EFFECTS[disciple.role]}</p></>}
  </article>
}

export function SectResult({ report, materials, balance, claimed, busy, onReturn }: {
  report: BattleState
  materials: number
  balance: number
  claimed?: boolean
  busy: boolean
  onReturn: () => void
}) {
  const won = report.phase === 'won'
  const nextBalance = balance + (claimed ? 0 : materials)
  return <section className="sect-panel sect-result">
    <div className="sect-result-head">
      <div className="sect-seal"><Mountain size={27} aria-hidden="true" /></div>
      <h2>{won ? '山门无恙' : '山门失守'}</h2>
      <p>守完 {report.completedWaves} 波 · 山门余 {report.gate} 点耐久</p>
    </div>
    <div className="sect-reward"><Coins size={20} aria-hidden="true" /><strong>历练材料 +{materials}</strong><span>{claimed ? '已领取 · ' : '领取后 · '}{nextBalance} 份</span></div>
    <div className="sect-result-columns">
      <div><h3>漏怪路线</h3>{report.leaks.length === 0 ? <p>无敌人入门</p> : <ul>{report.leaks.map((leak, index) =>
        <li key={index}>第 {leak.wave} 波 · {LANE_NAMES[leak.lane]} · {ENEMY_NAMES[leak.kind]} −{leak.damage} 耐久</li>)}</ul>}</div>
      <div><h3>倒地弟子</h3>{report.fallen.length === 0 ? <p>无弟子倒地</p> : <ul>{report.fallen.map(unit =>
        <li key={unit.discipleId}>第 {unit.wave} 波 · {unit.name}</li>)}</ul>}<p>所有弟子回宗后恢复。</p></div>
    </div>
    {nextBalance < BREAKTHROUGH_COSTS[0] && <p className="sect-note">离首次筑基还差 {BREAKTHROUGH_COSTS[0] - nextBalance} 份材料。</p>}
    <button className="sect-button sect-button-main" type="button" disabled={busy} onClick={onReturn}>
      {claimed ? '返回宗门' : '领取历练材料'} <ArrowRight size={17} aria-hidden="true" />
    </button>
  </section>
}
