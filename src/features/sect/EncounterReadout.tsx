import { Swords } from 'lucide-react'
import { BOSS_ENCOUNTERS, STEP_MS, type BattleState } from './combat'
import { ENEMY_NAMES, LANE_NAMES, type WavePreview } from './combat-data'

/** Keep wave reserves tied to the saved spawn queue, including runs on older wave plans. */
export function EncounterReadout({ battle, preview }: { battle: BattleState; preview: WavePreview }) {
  const live = battle.phase === 'battle'
  const boss = live ? battle.enemies.find(enemy => enemy.kind === 'boss' && enemy.hp > 0) : undefined
  const incoming = live && !boss && preview.bossVariant
    ? battle.spawns.find((spawn, i) => i >= battle.spawnIndex && spawn.kind === 'boss') : undefined
  const variant = boss?.bossVariant ?? (live ? incoming?.bossVariant : preview.bossVariant)
  const descriptor = variant ? BOSS_ENCOUNTERS[variant] : undefined
  const title = descriptor?.name ?? (boss ? ENEMY_NAMES.boss : live && preview.bossVariant ? '本波余部' : preview.title)
  const tracked = Boolean(boss || descriptor)
  const waiting = live ? battle.spawns.length - battle.spawnIndex : 0
  const status = boss && (boss.castTicks > 0
    ? '蓄势 ' + (boss.castTicks * STEP_MS / 1000).toFixed(1) + ' 秒'
    : boss.bossProtected ? '阵卫护持' : boss.bossShieldTicks ? '灵盾护体' : boss.controlTicks ? '受控' : LANE_NAMES[boss.lane] + '进攻中')

  return <section className={'sect-encounter' + (tracked ? ' sect-boss-intel' : '')} aria-label={tracked ? '首领情报' : '波次情报'}>
    {tracked
      ? <img className="sect-boss-face" src={import.meta.env.BASE_URL + 'sect/art/boss-action.webp'} alt="" />
      : <Swords className="sect-encounter-icon" aria-hidden="true" size={22} />}
    <div className="sect-encounter-main">
      <div className="sect-encounter-title"><strong>{title}</strong>
        {incoming && <span>{LANE_NAMES[incoming.lane]}待入场</span>}
        {boss && <span data-casting={boss.castTicks > 0}>{status}</span>}
      </div>
      {boss && <div className="sect-boss-life">
        <progress aria-label="首领气血" value={boss.hp} max={boss.maxHp} />
        <small>{Math.ceil(boss.hp)} / {boss.maxHp}</small>
      </div>}
      {descriptor && !live && <p>{descriptor.counter}</p>}
    </div>
    <div className="sect-encounter-count">
      {live ? <><span>在场 <b>{battle.enemies.length}</b></span><span>待援 <b>{waiting}</b></span></>
        : <span>来敌 <b>{preview.groups.reduce((sum, group) => sum + group.count, 0)}</b></span>}
    </div>
  </section>
}
