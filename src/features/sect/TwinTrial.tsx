import { ArrowLeft, ArrowRight, Flame, RotateCcw, Shield, Swords } from 'lucide-react'
import type { BattleState } from './combat'
import { isAvailableTrialFormation, TRIAL_FORMATION_SLOTS, type Disciple, type TrialFormations, type TrialFormationSlot } from './model'
import './twin-trial.css'

const artRoot = import.meta.env.BASE_URL + 'sect/art/'

export const TWIN_TRIAL_LABEL = '双路试炼'

export function TwinTrialEntry({ unlocked, busy, onBegin, previous }: {
  unlocked: boolean
  busy: boolean
  onBegin: () => void
  previous?: BattleState
}) {
  return <section className="sect-panel sect-twin-entry" aria-label={TWIN_TRIAL_LABEL}>
    <div className="sect-twin-entry-copy">
      <h2>{TWIN_TRIAL_LABEL}</h2>
      <p>北盾南潮 · 固定一波。全宗最多三人上阵，两路零漏防即可通过。</p>
      <p className="sect-twin-reward">{unlocked ? '已解锁破阵式 · 可在宗门名册装备' : '首通解锁「破阵式」· 宗门全员可装备'}</p>
    </div>
    <div className="sect-twin-lanes" aria-label="来敌路线">
      <div data-lane="north"><img src={artRoot + 'shield.webp'} alt="" /><div><strong>北路</strong><span>护盾敌</span></div></div>
      <div data-lane="south"><img src={artRoot + 'mob.webp'} alt="" /><div><strong>南路</strong><span>密集敌群</span></div></div>
    </div>
    <button type="button" className="sect-button sect-button-gold" disabled={busy} onClick={onBegin}>
      <Swords size={17} aria-hidden="true" /> 进入试炼备战 <ArrowRight size={16} aria-hidden="true" />
    </button>
    {previous && <p className="sect-twin-previous">上次漏敌 · 北路 {laneLeaks(previous, 'north').length} · 南路 {laneLeaks(previous, 'south').length}</p>}
  </section>
}

const routes = [
  { id: 'north', name: '北路', Icon: Shield },
  { id: 'south', name: '南路', Icon: Flame },
] as const

function laneLeaks(report: BattleState, lane: typeof routes[number]['id']) {
  return report.leaks.filter(leak => leak.lane === lane)
}

function lostDurability(leaks: BattleState['leaks']) {
  return leaks.reduce((damage, leak) => damage + leak.damage, 0)
}

export function TwinTrialScores({ report, previous }: { report: BattleState; previous?: BattleState }) {
  return <div className="sect-twin-lanes sect-twin-scores" aria-label="双路成绩">
    {routes.map(({ id, name, Icon }) => {
      const leaks = laneLeaks(report, id)
      const prior = previous ? laneLeaks(previous, id) : undefined
      return <div key={id} data-lane={id}>
        <Icon size={21} aria-hidden="true" />
        <div><strong>{name}漏敌 {leaks.length}</strong>
          <span>损失 {lostDurability(leaks)} 点山门耐久</span>
          {prior && <span>上次漏敌 {prior.length} · 损失 {lostDurability(prior)} 点</span>}
        </div>
      </div>
    })}
  </div>
}

export function TwinTrialControls({ busy, onRetryTrial, onExitTrial }: {
  busy?: boolean
  onRetryTrial?: () => void
  onExitTrial?: () => void
}) {
  return <div className="sect-twin-controls">
    {onRetryTrial && <button className="sect-button sect-button-gold" type="button" disabled={busy} onClick={onRetryTrial}>
      <RotateCcw size={16} aria-hidden="true" /> 重试并调整阵容
    </button>}
    {onExitTrial && <button className="sect-button" type="button" disabled={busy} onClick={onExitTrial}>
      <ArrowLeft size={16} aria-hidden="true" /> 返回宗门
    </button>}
  </div>
}


export interface TwinTrialFormationProps {
  formations?: TrialFormations
  roster: readonly Pick<Disciple, 'id' | 'name'>[]
  onSave: (slot: TrialFormationSlot) => void
  onApply: (slot: TrialFormationSlot) => void
}

export function TwinTrialFormations({ formations, roster, onSave, onApply, busy, deployed }: TwinTrialFormationProps & {
  busy?: boolean
  deployed: number
}) {
  return <div className="sect-twin-formations" role="group" aria-label="阵容方案">
    <p>阵容方案 · 保存上阵弟子与石台，应用后可继续调整。</p>
    {TRIAL_FORMATION_SLOTS.map(slot => {
      const name = slot === 0 ? '方案一' : '方案二'
      const formation = formations?.[slot]
      const available = isAvailableTrialFormation(formation, roster)
      return <div key={slot} className="sect-twin-formation" role="group" aria-label={name}>
        <div>
          <strong>{name}</strong>
          <p aria-live="polite">{available
            ? formation.map(({ discipleId, padId }) => `${roster.find(disciple => disciple.id === discipleId)?.name} · ${padId + 1}台`).join('、')
            : formation ? '弟子已不在名册，可重新保存' : '未保存'}</p>
        </div>
        <div className="sect-twin-controls">
          <button type="button" className="sect-button" aria-label={`${formation ? '覆盖' : '保存'}${name}`}
            disabled={busy || deployed === 0} onClick={() => onSave(slot)}>{formation ? '覆盖' : '保存'}</button>
          <button type="button" className="sect-button sect-button-gold" aria-label={`应用${name}`}
            disabled={busy || !available} onClick={() => onApply(slot)}>应用</button>
        </div>
      </div>
    })}
  </div>
}
