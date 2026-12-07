import { Coins, Flame, Mountain, ScrollText, Shield, Swords } from 'lucide-react'
import { useViewer } from '../../app/viewer'
import { createBattle, type BattleState } from './combat'
import { BattleHall } from './BattleHall'
import { OPENING_SEED, SectHall, SectResult } from './SectHall'
import { useSectSession } from './useSectSession'
import './sect.css'

export default function SectPage() {
  const { user, loading } = useViewer()
  if (loading) return <p className="route-loading" role="status">正在翻阅宗门名册…</p>
  const accountId = user?.id ?? null
  return <SectSession key={accountId ?? 'guest'} accountId={accountId} />
}

function SectSession({ accountId }: { accountId: string | null }) {
  const { save, battle, error, busy, perform, changeBattle } = useSectSession(accountId)
  if (!save) return <p className="route-loading" role={error ? 'alert' : 'status'}>{error || '正在翻阅宗门名册…'}</p>
  const result = save.lastResult
  const founding = save.seats.slice(0, 3).some(seat => !seat.disciple)
  function begin() {
    if (!save) return
    const seed = save.settledBattleIds.length ? crypto.getRandomValues(new Uint32Array(1))[0] : OPENING_SEED
    const disciples = save.seats.flatMap(seat => seat.disciple ? [seat.disciple] : [])
    return perform({ type: 'begin', battle: { id: crypto.randomUUID(), seed, snapshot: createBattle(seed, disciples) } })
  }
  function settle() {
    if (!battle || !save?.battle) return
    return perform({ type: 'settle', battleId: save.battle.id, won: battle.phase === 'won', completedWaves: battle.completedWaves, report: battle })
  }

  return <div className="sect">
    <header className={'sect-banner' + (battle ? ' sect-banner-compact' : '')}>
      <div className="sect-banner-main">
        <div className="sect-seal" aria-hidden="true"><Mountain size={24} strokeWidth={1.65} /></div>
        <div>
          <h1>山门守阵</h1>
          <p>{battle ? '坐镇归山道，守住八波来敌。' : founding ? '开山收徒，亲守山门。' : '收徒问道，布阵守山。'}</p>
        </div>
      </div>
      <div className="sect-banner-stats">
        {battle ? <>
          <span><Shield size={16} aria-hidden="true" /> 耐久 <b>{battle.gate}/8</b></span>
          <span><Coins size={16} aria-hidden="true" /> 灵石 <b>{battle.stones}</b></span>
          <span><Flame size={16} aria-hidden="true" /> 真元 <b>{battle.qi}/4</b></span>
        </> : <>
          <span><ScrollText size={16} aria-hidden="true" /> 名册 <b>{save.seats.filter(seat => seat.disciple).length}/{save.seats.length}</b></span>
          <span><Coins size={16} aria-hidden="true" /> 历练材料 <b>{save.materials}</b></span>
        </>}
      </div>
    </header>
    {error && <p className="sect-warning" role="alert">{error}</p>}
    {battle && (battle.phase === 'won' || battle.phase === 'lost')
      ? <SectResult report={battle} materials={battle.phase === 'won' ? 6 : Math.min(3, Math.floor(battle.completedWaves / 2))}
          balance={save.materials} busy={busy} onReturn={settle} />
      : battle
        ? <BattleHall key={save.battle?.id} battle={battle} onChange={changeBattle} />
        : result
          ? <SectResult report={result.report} materials={result.materials} balance={save.materials} claimed busy={busy}
              onReturn={() => perform({ type: 'dismissResult', battleId: result.battleId })} />
          : <SectHall save={save} busy={busy} onAction={perform} onBegin={begin} />}
    <details className="sect-manual">
      <summary><Swords size={16} aria-hidden="true" /> 守山手册</summary>
      <div>
        <p><b>布阵：</b>先选弟子，再选石台。首次部署消耗两枚灵石，转台每人一枚，互换两枚。每波备战最多移动两人，开战后台位锁定。</p>
        <p><b>守山：</b>山门初始八点耐久，杂兵入门扣一点，精英入门扣两点。第二波起每次备战补两枚灵石，波后补一点真元。可以暂停战斗。</p>
        <p><b>回宗：</b>守满八波得六份材料。败局每守住两波得一份，最多三份。倒地弟子回宗后恢复，材料可用于扩宗、收徒和突破。</p>
      </div>
    </details>
  </div>
}
