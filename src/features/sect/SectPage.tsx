import { Swords } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useViewer } from '../../app/viewer'
import { createBattle, createTwinTrialRetry, type BattleState } from './combat'
import { BattleHall } from './BattleHall'
import { OPENING_SEED, SectHall, SectResult } from './SectHall'
import { useSectSession } from './useSectSession'
import { getProgressionBonuses, getExpeditionDisciples } from './progression'
import { battleMaterials, type TrialFormationSlot } from './model'
import { DEFAULT_STAGE_ID, type StageId } from './campaign'
import { TRIAL_SEED, TRIAL_STAGE_ID } from './twin-trial'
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
  const trialFocus = useRef<HTMLElement | null>(null)
  const content = useRef<HTMLDivElement>(null)
  const phaseFocus = useRef<HTMLElement | null>(null)
  useEffect(() => {
    const origin = phaseFocus.current
    if (busy || battle?.stageId !== TRIAL_STAGE_ID || !origin || origin.isConnected || document.activeElement !== document.body) return
    content.current?.querySelector<HTMLElement>('.sect-wave-control:not(:disabled), .sect-twin-summary h2, .sect-twin-result h1')?.focus()
  }, [busy, battle?.phase, battle?.stageId])
  useEffect(() => {
    const origin = trialFocus.current
    if (busy || !origin) return
    trialFocus.current = null
    // A pending write disables its trigger; retry also replaces the entire battle.
    // Recover only that user action's lost focus, preserving any focus moved elsewhere.
    if (document.activeElement !== document.body && document.activeElement !== origin) return
    const target = origin.isConnected && !origin.matches(':disabled') ? origin
      : content.current?.querySelector<HTMLElement>('.sect-wave-control:not(:disabled), .sect-twin-summary h2, .sect-twin-result h1, .sect-twin-entry button')
    target?.focus()
  }, [busy, save?.revision])
  function trialAction(action: Parameters<typeof perform>[0]) {
    trialFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    perform(action)
  }
  if (!save) return <p className="route-loading" role={error ? 'alert' : 'status'}>{error || '正在翻阅宗门名册…'}</p>
  const result = save.lastResult
  const trialId = battle?.stageId === TRIAL_STAGE_ID ? save.battle?.id : undefined
  const trialActions = trialId ? {
    onRetryTrial: () => trialAction({ type: 'retryTrial', battleId: trialId, nextBattleId: crypto.randomUUID() }),
    onExitTrial: () => trialAction({ type: 'exitTrial', battleId: trialId }),
  } : {}
  const trialFormations = trialId && battle?.phase === 'prepare' ? {
    formations: save.trialFormations,
    roster: save.seats.flatMap(seat => seat.disciple ? [seat.disciple] : []),
    previous: save.lastTrialResult?.report,
    onSave: (slot: TrialFormationSlot) => trialAction({ type: 'saveTrialFormation', battleId: trialId, slot }),
    onApply: (slot: TrialFormationSlot) => trialAction({ type: 'applyTrialFormation', battleId: trialId, slot }),
    onRestore: () => trialAction({ type: 'restoreTrialFormation', battleId: trialId }),
  } : undefined
  function begin(stageId: StageId) {
    if (!save) return
    const seed = stageId === TRIAL_STAGE_ID ? TRIAL_SEED
      : stageId === DEFAULT_STAGE_ID && !save.settledBattleIds.length ? OPENING_SEED
        : crypto.getRandomValues(new Uint32Array(1))[0]
    const disciples = getExpeditionDisciples(save)
    const bonuses = getProgressionBonuses(save)
    const snapshot = stageId === TRIAL_STAGE_ID && save.lastTrialResult
      ? createTwinTrialRetry(save.lastTrialResult.report, disciples, bonuses)
      : createBattle(seed, disciples, stageId, bonuses)
    return perform({ type: 'begin', battle: { id: crypto.randomUUID(), seed, snapshot } })
  }
  function settle() {
    if (!battle || !save?.battle) return
    return perform({ type: 'settle', battleId: save.battle.id, won: battle.phase === 'won', completedWaves: battle.completedWaves, report: battle })
  }

  return <div className="sect" ref={content} onFocusCapture={event => {
    if (event.target instanceof HTMLElement && event.target.closest('.sect-battle-stage, .sect-twin-result')) {
      phaseFocus.current = event.target
    }
  }}>
    {error && <p className="sect-warning" role="alert">{error}</p>}
    {battle && (battle.phase === 'won' || battle.phase === 'lost')
      ? <SectResult report={battle} materials={battleMaterials(battle.phase === 'won', battle.completedWaves, battle)}
          balance={save.materials} busy={busy} onReturn={settle} {...trialActions}
          trialUnlocked={Boolean(save.sunderUnlocked)} previousTrial={save.lastTrialResult?.report} />
      : battle
        ? <BattleHall key={save.battle?.id} battle={battle} onChange={changeBattle} busy={busy} trialFormations={trialFormations} {...trialActions} />
        : result && (!result.returned || reviewBattleId === result.battleId)
          ? <SectResult report={result.report} materials={result.materials} drop={result.artifactDrop} balance={save.materials} claimed busy={busy}
              onReturn={() => result.returned ? setReviewBattleId(null) : perform({ type: 'returnFromResult', battleId: result.battleId })} />
          : <SectHall save={save} busy={busy} onAction={perform} onBegin={begin}
              onReview={result?.returned ? () => setReviewBattleId(result.battleId) : undefined} />}
    <details className="sect-manual">
      <summary><Swords size={16} aria-hidden="true" /> 守山手册</summary>
      {trialId ? <p>从宗门弟子中选最多三人驻阵。备战时可以撤下、替换弟子和移动阵位。重试会恢复开战布阵，山门、真元与弟子气血一并重置。</p> : <div>
        <p><b>布阵：</b>先选弟子，再选石台。首次部署消耗两枚灵石，转台每人一枚，互换两枚。每波备战最多移动两人，开战后台位锁定。</p>
        <p><b>守山：</b>山门基础八点耐久，宗门大阵可提高上限。敌情会列出本波补给，全宗每击败三敌另得一枚灵石。可以暂停或切换一至三倍速。</p>
        <p><b>临阵强化</b>　选中上阵弟子就能花灵石提升属性，交战时也可暂停后购买。每项最多三级，依次消耗二、三、四枚灵石。换台保留强化，回宗后重置。</p>
        <p><b>回宗：</b>新出征每守过三波，可从三项增幅中选一项，持续到回宗。通关按关卡发放材料，耐久比例高可多得材料。无限守山可主动撤回，按已守层数结算，越高层材料越多。失守按已守波数结算。倒地弟子回宗后恢复，材料可用于扩宗、收徒和突破。</p>
      </div>}
    </details>
  </div>
}
