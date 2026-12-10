import { STEP_MS, type BattleState, type BattleUnit } from './combat'
import { LANE_NAMES, type Lane } from './combat-data'
import { DisciplePortrait } from './DisciplePortrait'
import { REALM_NAMES, ROLE_INFO } from './model'
import './battle-review.css'

const cultivation = {
  sword: '常遇护盾时，筑基可选破锋；若要提高连续输出，可选追袭。',
  mage: '敌群成团时，筑基可选余焰扩展射界；常遇落单精英时可选破邪。',
  body: '体修频繁倒地时，优先考虑坚守；前排容易被杂兵占满时，可选留位。',
  array: '阵法先覆盖主攻弟子。筑基可选聚众多聚敌，或选缓行延长聚敌后的减速。',
  talisman: '符修先覆盖敌方读条格。筑基可选急符缩短备符时间，或选久缚延长符效。',
  alchemist: '炼丹师先覆盖主攻或前排。筑基可选厚药加强救急，或选续劲延长提速。',
} satisfies Record<BattleUnit['disciple']['role'], string>

const amount = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 })

function getMetrics(unit: BattleUnit, contribution: NonNullable<BattleUnit['contribution']>, campaign: boolean) {
  const { role } = unit.disciple
  const metrics: [string, number][] = [
    ['伤害', contribution.damage],
    ['击杀', contribution.kills],
  ]
  if (role === 'body') metrics.push(['阻敌秒数', contribution.blockTicks * STEP_MS / 1000])
  if (role === 'array') metrics.push(['增幅普攻', contribution.auraAttacks], ['控敌', contribution.controlled])
  if (role === 'talisman') {
    if (campaign) metrics.push(['施印', contribution.marks])
    if (!campaign || contribution.controlled > 0) metrics.push(['控敌', contribution.controlled])
  }
  if (role === 'array' || role === 'talisman') metrics.push(['打断', contribution.interrupts])
  if (role === 'alchemist') metrics.push(['有效治疗', contribution.healing], ['提速发丹', contribution.hasteDoses])
  if (role === 'body' || contribution.hpLost > 0) metrics.push(['损失气血', contribution.hpLost])
  if (contribution.shieldAbsorbed > 0) metrics.push(['护盾吸收', contribution.shieldAbsorbed])
  return metrics
}

function getFormationHint(report: BattleState) {
  if (report.leaks.length) {
    const laneTotals = new Map<Lane, number>()
    for (const { lane, damage } of report.leaks) laneTotals.set(lane, (laneTotals.get(lane) ?? 0) + damage)
    const [lane] = [...laneTotals].sort((left, right) => right[1] - left[1])[0]
    return LANE_NAMES[lane] + '的漏敌损失最多。下次优先覆盖这条路的来敌格，并检查合流口是否接得住。'
  }
  if (report.fallen.length) return '本场有弟子倒地。下次可让体修承接火力，并把救急丹覆盖到容易受击的弟子。'
  if (report.completedWaves > 0) return '本场没有漏敌或倒地。下次可保留主攻与辅助站位，再按敌情调整筑基方向。'
  return '下次开战前，按来敌预告安排主攻的射界和辅助的覆盖。'
}

export function BattleReview({ report }: { report: BattleState }) {
  const hasData = report.units.some(unit => unit.contribution !== undefined)
  return <section className="sect-battle-review" aria-label="弟子战斗复盘">
    <h2>弟子战斗复盘</h2>
    {hasData ? <>
      <p className="sect-note">伤害统计弟子普攻、技能与余烬术造成的实际扣血。阻敌时长按每名敌人累计。</p>
      <ul className="sect-battle-review-list">
        {report.units.map(unit => {
          const { id, name, role, realm } = unit.disciple
          const contribution = unit.contribution
          const metrics = contribution?.deployed ? getMetrics(unit, contribution, Boolean(report.stageId)) : []
          const primary = {
            body: '阻敌秒数', array: '增幅普攻', talisman: report.stageId ? '施印' : '控敌',
            alchemist: contribution?.hasteDoses && !contribution.healing ? '提速发丹' : '有效治疗',
            sword: '伤害', mage: '伤害',
          }[role]
          const highlight = metrics.find(([label]) => label === primary)
          return <li key={id} className="sect-battle-review-unit" data-role={role}>
            <header className="sect-review-person">
              <DisciplePortrait role={role} />
              <div><h3>{name}</h3><small>{ROLE_INFO[role].name} · {REALM_NAMES[realm]}</small></div>
              {highlight && <div className="sect-review-primary"><small>{highlight[0]}</small><b>{amount.format(highlight[1])}</b></div>}
            </header>
            {!contribution ? <p className="sect-note">无贡献记录</p> : !contribution.deployed
              ? <p className="sect-note">未参战</p>
              : <dl className="sect-battle-review-metrics">
                {metrics.filter(metric => metric !== highlight).map(([label, value]) =>
                  <div key={label}><dt>{label}</dt><dd>{amount.format(value)}</dd></div>)}
              </dl>}
            {contribution?.deployed && realm === 0 && <p className="sect-note">{cultivation[role]}</p>}
          </li>
        })}
      </ul>
    </> : <p className="sect-note">此战报没有记录弟子贡献。</p>}
    <div className="sect-battle-review-hint">
      <h3>下次备战</h3>
      <p>{getFormationHint(report)}</p>
    </div>
  </section>
}
