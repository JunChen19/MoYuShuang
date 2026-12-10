import { Swords } from 'lucide-react'
import { useState } from 'react'
import { useViewer } from '../../app/viewer'
import { createBattle, type BattleState } from './combat'
import { BattleHall } from './BattleHall'
import { OPENING_SEED, SectHall, SectResult } from './SectHall'
import { useSectSession } from './useSectSession'
import { getProgressionBonuses, getExpeditionDisciples } from './progression'
import { battleMaterials } from './model'
import { DEFAULT_STAGE_ID, type StageId } from './campaign'
import './sect.css'

export default function SectPage() {
  const { user, loading } = useViewer()
  if (loading) return <p className="route-loading" role="status">正在翻阅宗门名册…</p>
  const accountId = user?.id ?? null
  return <SectSession key={accountId ?? 'guest'} accountId={accountId} />
}

function SectSession({ accountId }: { accountId: string | null }) {
  const { save, battle, error, busy, perform, changeBattle } = useSectSession(accountId)
  const [reviewBattleId, setReviewBattleId] = useState<string | null>(null)
  if (!save) return <p className="route-loading" role={error ? 'alert' : 'status'}>{error || '正在翻阅宗门名册…'}</p>
  const result = save.lastResult
  function begin(stageId: StageId) {
    if (!save) return
    const seed = save.settledBattleIds.length || stageId !== DEFAULT_STAGE_ID ? crypto.getRandomValues(new Uint32Array(1))[0] : OPENING_SEED
    const disciples = getExpeditionDisciples(save)
    return perform({ type: 'begin', battle: { id: crypto.randomUUID(), seed, snapshot: createBattle(seed, disciples, stageId, getProgressionBonuses(save)) } })
  }
  function settle() {
    if (!battle || !save?.battle) return
    return perform({ type: 'settle', battleId: save.battle.id, won: battle.phase === 'won', completedWaves: battle.completedWaves, report: battle })
  }

  return <div className="sect">
    {error && <p className="sect-warning" role="alert">{error}</p>}
    {battle && (battle.phase === 'won' || battle.phase === 'lost')
      ? <SectResult report={battle} materials={battleMaterials(battle.phase === 'won', battle.completedWaves, battle)}
          balance={save.materials} busy={busy} onReturn={settle} />
      : battle
        ? <BattleHall key={save.battle?.id} battle={battle} onChange={changeBattle} />
        : result && (!result.returned || reviewBattleId === result.battleId)
          ? <SectResult report={result.report} materials={result.materials} drop={result.artifactDrop} balance={save.materials} claimed busy={busy}
              onReturn={() => result.returned ? setReviewBattleId(null) : perform({ type: 'returnFromResult', battleId: result.battleId })} />
          : <SectHall save={save} busy={busy} onAction={perform} onBegin={begin}
              onReview={result?.returned ? () => setReviewBattleId(result.battleId) : undefined} />}
    <details className="sect-manual">
      <summary><Swords size={16} aria-hidden="true" /> 守山手册</summary>
      <div>
        <p><b>布阵：</b>先选弟子，再选石台。首次部署消耗两枚灵石，转台每人一枚，互换两枚。每波备战最多移动两人，开战后台位锁定。</p>
        <p><b>守山：</b>山门基础八点耐久，宗门大阵可提高上限。敌情会列出本波补给，全宗每击败三敌另得一枚灵石。可以暂停或切换一至三倍速。</p>
        <p><b>临阵强化</b>　选中上阵弟子就能花灵石提升属性，交战时也可暂停后购买。每项最多三级，依次消耗二、三、四枚灵石。换台保留强化，回宗后重置。</p>
        <p><b>回宗：</b>新出征每守过三波，可从三项增幅中选一项，持续到回宗。通关按关卡发放材料，耐久比例高可多得材料。无限守山可主动撤回，按已守层数结算，越高层材料越多。失守按已守波数结算。倒地弟子回宗后恢复，材料可用于扩宗、收徒和突破。</p>
      </div>
    </details>
  </div>
}
