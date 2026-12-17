import { ArrowLeft, ArrowRight, Flame, RotateCcw, Shield, Swords } from 'lucide-react'
import { ENEMY_NAMES, STEP_MS, type BattleState } from './combat'
import { resolveTrialFormation, compareTrialFormations, getTrialOpeningFormation, isAvailableTrialFormation, TRIAL_FORMATION_SLOTS, type Disciple, type TrialFormations, type TrialFormationSlot } from './model'
import { isTwinTrialClear } from './twin-trial'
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
  return <><div className="sect-twin-lanes sect-twin-scores" aria-label="双路成绩">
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
  </div><TwinTrialLeakDetails report={report} /></>
}

export function TwinTrialLeakDetails({ report }: { report: BattleState }) {
  if (!report.leaks.length) return null
  const timed = report.leaks.every(leak => Number.isFinite(leak.elapsedTicks))
  const leaks = report.leaks.map((leak, index) => ({ ...leak, index })).sort((a, b) =>
    timed ? (a.elapsedTicks! - b.elapsedTicks! || a.index - b.index) : a.index - b.index)
  return <details className="sect-trial-details sect-twin-leaks">
    <summary>漏敌明细 · {leaks.length} 次（优先查看首次）</summary>
    <p>时间为开战后的战斗模拟秒数，不受倍速影响。旧记录缺失的信息显示未知。</p>
    <ol>{leaks.map((leak, index) => <li key={leak.index}>
      <strong>{index === 0 ? (!timed ? '首条记录' : '首次漏敌') : `第 ${index + 1} 次`} · {leak.elapsedTicks === undefined ? '时间未知' : `开战后 ${(leak.elapsedTicks * STEP_MS / 1000).toFixed(1)} 秒`}</strong>
      <span>{leak.wave === undefined ? '波次未知' : `第 ${leak.wave} 波`} · {ENEMY_NAMES[leak.kind] ?? '敌人类型未知'} · 原来{leak.lane === 'north' ? '北路' : leak.lane === 'south' ? '南路' : leak.lane === 'middle' ? '中路' : '路线未知'} · 山门实际损失 {leak.damage ?? '未知'} 点</span>
    </li>)}</ol>
  </details>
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
  previous?: BattleState
  onSave: (slot: TrialFormationSlot) => void
  onApply: (slot: TrialFormationSlot) => void
  onRestore: () => void
}

export function TwinTrialComparison({ previous, battle, roster, busy, onRestore }: {
  previous: BattleState
  battle: BattleState
  roster: TwinTrialFormationProps['roster']
  busy?: boolean
  onRestore: () => void
}) {
  const rows = compareTrialFormations(previous, battle)
  const changes = rows?.filter(row => row.previous !== row.current).length ?? 0
  const available = isAvailableTrialFormation(getTrialOpeningFormation(previous), roster)
  const previousNames = new Map(previous.units.map(unit => [unit.disciple.id, unit.disciple.name]))
  const currentNames = new Map(battle.units.map(unit => [unit.disciple.id, unit.disciple.name]))

  return <section className="sect-twin-comparison" aria-label="上次试炼对照">
    <div className="sect-twin-comparison-heading">
      <h3>上次试炼 · {isTwinTrialClear(previous) ? '通过' : '未通过'}</h3>
      {rows && <button type="button" className="sect-button" disabled={busy || !available || changes === 0}
        onClick={onRestore}><RotateCcw size={16} aria-hidden="true" /> 恢复上次布阵</button>}
    </div>
    <TwinTrialScores report={previous} />
    {rows ? <>
      <table>
        <thead><tr><th scope="col">石台</th><th scope="col">上次开战</th><th scope="col">当前备战</th><th scope="col">变化</th></tr></thead>
        <tbody>{rows.map(({ padId, previous, current }) => {
          const change = previous === current ? '相同' : previous ? (current ? '换人' : '腾空') : '新增'
          return <tr key={padId} data-changed={previous !== current}>
            <th scope="row">{padId + 1} 台</th>
            <td>{previous ? previousNames.get(previous) || '弟子记录缺失' : '空'}</td>
            <td>{current ? currentNames.get(current) || '弟子记录缺失' : '空'}</td>
            <td>{change}</td>
          </tr>
        })}</tbody>
      </table>
      <p aria-live="polite">{changes ? `${changes} 个石台的驻守有变动。` : '当前上阵弟子和石台与上次相同。'}</p>
      {available
        ? <p>恢复布阵使用当前养成与装备。战斗成绩也受养成、装备和战术设置影响。</p>
        : <p>上次上阵的弟子已不全在当前名册，无法恢复布阵。</p>}
    </> : <p>上次没有可用的开战阵位记录，无法对比布阵。</p>}
  </section>
}

export function TwinTrialFormations({ formations, roster, onSave, onApply, busy, deployed, battle }: TwinTrialFormationProps & {
  busy?: boolean
  deployed: number
  battle: BattleState
}) {
  return <div className="sect-twin-formations" role="group" aria-label="阵容方案">
    <p>阵容方案 · 保存弟子、石台与战术，应用后可继续调整。当前养成、装备及招式保留；战术按当前职业、境界与石台校验，不可用项恢复默认。</p>
    {TRIAL_FORMATION_SLOTS.map(slot => {
      const name = slot === 0 ? '方案一' : '方案二'
      const formation = formations?.[slot]
      const available = isAvailableTrialFormation(formation, roster)
      const { defaults, battle: preview } = resolveTrialFormation(battle.units.map(unit => unit.disciple), formation ?? [], battle.bonuses)
      return <div key={slot} className="sect-twin-formation" role="group" aria-label={name}>
        <div>
          <strong>{name}{formation && (formation.every(place => place.config) ? ' · 含战术' : ' · 仅阵位')}</strong>
          <p aria-live="polite">{available
            ? formation.map(({ discipleId, padId }) => `${roster.find(disciple => disciple.id === discipleId)?.name} · ${padId + 1}台`).join('、')
            : formation ? '弟子已不在名册，可重新保存' : '未保存'}</p>
        </div>
        {formation && <details className="sect-trial-details"><summary>{name}详情</summary>
          {formation.map(place => {
            const unit = defaults.units.find(unit => unit.disciple.id === place.discipleId)
            const applied = preview.units.find(unit => unit.disciple.id === place.discipleId)
            const config = place.config
            const role = unit?.disciple.role
            const entries = config ? [
              ['variant', '功法', config.variant ? '进阶变式' : '原式'],
              ...(role === 'talisman' ? [['eliteOnly', '精英优先', config.eliteOnly ? '开启' : '关闭']] : []),
              ...(role === 'alchemist' ? [['tonic', '丹师模式', config.tonic === 'haste' ? '开战提速' : '低血救急']] : []),
              ...(role === 'body' || role === 'talisman' ? [['targetCell', '指定格', config.targetCell === null ? '自动选择' : `${config.targetCell + 1}格`]] : []),
            ] : []
            return <p key={place.discipleId}><strong>{roster.find(d => d.id === place.discipleId)?.name ?? '弟子已不在名册'} · {place.padId + 1}台</strong><br />
              {config ? entries.map(([key, label, value]) => <span key={key} style={{ display: 'block' }}>{label}：{value}{applied && config[key as keyof typeof config] !== applied.config[key as keyof typeof config] ? '（当前条件不可用，应用时使用当前默认）' : ''}</span>) : '仅阵位 · 未保存战术'}
            </p>
          })}
        </details>}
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
