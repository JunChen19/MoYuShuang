import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ImageIcon } from 'lucide-react'
import { db, rpc } from '../../lib/api'
import { useViewer } from '../../app/viewer'
import { dateTime, DecisionForm, Pager, QueryProblem, QueueDetail, time, useMobileQueueDetail, useQueuePager, useStaffMutation, type QueueRow } from './shared'

interface Claim extends QueueRow {
  id: string
  user_id: string
  nickname: string
  reviewer: string | null
  usage_day: string
  minutes: number
  version: number
  status: 'pending' | 'approved' | 'rejected'
  evidence_paths: string[]
  actor_kind: 'user' | 'system' | null
  decision_at: string | null
  decision_reason: string | null
  created_at: string
  updated_at: string
  needs_manual: boolean
  manual_reason: string | null
  current_version: boolean
  decision?: 'approve' | 'reject' | 'revoke'
}
const statusLabels = { pending: '待审', approved: '已通过', rejected: '已驳回 / 撤销' }

export function GameQueue({ dashboard = false, queueHeader, queueFooter }: { dashboard?: boolean; queueHeader?: ReactNode; queueFooter?: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const today = !dashboard && params.has('today')
  const manual = !dashboard && params.has('manual')
  const direct = dashboard ? null : params.get('claim')
  const status = !dashboard && (today || params.has('handled')) ? 'handled' : 'pending'
  const paging = useQueuePager()
  const mobileDetail = useMobileQueueDetail()
  const [selection, setSelection] = useState<Pick<Claim, 'id' | 'version'> | null>(null)

  const queue = useQuery({
    queryKey: ['staff', 'games', status, paging.args, manual, today],
    queryFn: () => rpc<Claim[]>('admin_game_queue', { p_status: status, p_manual: manual, p_today: today, ...paging.args }),
  })
  const selectedId = selection?.id ?? direct ?? queue.data?.[0]?.id
  const selectedVersion = status === 'handled' && !direct ? (selection ?? queue.data?.[0])?.version : undefined
  const detail = useQuery({
    queryKey: ['staff', 'game', selectedId, selectedVersion],
    enabled: !!selectedId,
    queryFn: async () => {
      const [claim] = await rpc<Claim[]>('admin_game_queue', {
        p_status: status, p_claim_id: selectedId, p_claim_version: selectedVersion ?? null,
      })
      if (!claim) throw new Error('找不到该申报。')
      return claim
    },
  })
  const chooseStatus = (value: 'pending' | 'handled' | 'manual') => {
    paging.reset()
    setSelection(null)
    setParams(value === 'pending' ? {} : { [value]: '1' })
  }
  return <div className="staff-split">
    <section className="panel staff-list">
      {queueHeader}
      {!dashboard && <div className="staff-filters" aria-label="时长状态">
        <button aria-pressed={status === 'pending' && !manual} onClick={() => chooseStatus('pending')}>待审</button>
        <button aria-pressed={status === 'handled'} onClick={() => chooseStatus('handled')}>已处理</button>
        <button aria-pressed={manual} onClick={() => chooseStatus('manual')}>自动转人工</button>
      </div>}
      {today && <p className="muted">上海时间今日</p>}
      {queue.error ? <QueryProblem error={queue.error} retry={() => void queue.refetch()} /> :
        queue.isPending ? <p role="status">正在加载…</p> :
          !queue.data.length ? <p className="staff-empty">暂无{status === 'pending' ? '待审' : '已处理'}申报</p> : <>
            <ul className="staff-queue">{queue.data.map(claim => <li key={claim.id + ':' + claim.version}>
              <button aria-pressed={selectedId === claim.id && (!selectedVersion || selectedVersion === claim.version)} onClick={event => {
                setSelection(claim)
                mobileDetail.showDetail(event.currentTarget)
              }}>
                <span className="avatar">{claim.nickname.slice(0, 1)}</span>
                <span className="staff-row-text"><strong>{claim.nickname}</strong>
                  <small>{claim.usage_day} · {claim.minutes} 分钟 · 第 {claim.version} 版</small>
                </span>
                <small>{claim.needs_manual ? '转人工' : time(claim.updated_at)}</small>
              </button>
            </li>)}</ul>
          </>}
      {queue.data && <Pager paging={paging} rows={queue.data} onChange={() => setSelection(null)} />}
      {!dashboard && today && <Link to="/admin/reports?today=1">查看今日已处理举报</Link>}
      {queueFooter}
    </section>
    <QueueDetail label="申报详情" navigation={mobileDetail} canReturn={!!selection}>
      {detail.error ? <section className="panel"><QueryProblem error={detail.error} retry={() => void detail.refetch()} /></section> :
        detail.data ? <GameDetail key={detail.data.id + ':' + detail.data.version} claim={detail.data} onDecide={setSelection} /> :
          <section className="panel"><h2>申报详情</h2><p className="staff-empty">{selectedId ? '正在加载申报…' : '选择一项申报查看截图。'}</p></section>}
    </QueueDetail>
  </div>
}

function GameDetail({ claim, onDecide }: { claim: Claim; onDecide: (claim: Claim) => void }) {
  const { user } = useViewer()
  const decision = useStaffMutation('review_game_claim')
  const points = Math.ceil(claim.minutes / 60) * 2
  const evidence = useQuery({
    queryKey: ['staff', 'evidence', claim.id, claim.version],
    staleTime: 45_000,
    refetchInterval: 45_000,
    queryFn: async () => {
      const { data, error } = await db.storage.from('game-evidence').createSignedUrls(claim.evidence_paths, 60)
      if (error) throw new Error(error.message)
      return data
    },
  })
  const actions = !claim.current_version ? [] : claim.status === 'pending' ? [
    { value: 'reject', label: '驳回并说明', reasonRequired: true },
    { value: 'approve', label: '通过并入账 ' + points + ' 个小鱼干', className: 'primary' },
  ] : claim.status === 'approved' ? [
    { value: 'revoke', label: '撤销通过', reasonRequired: true, className: 'danger' },
  ] : []
  return <section className="panel staff-detail">
    <div className="staff-detail-head"><h2>申报详情</h2><span className="staff-pill">{claim.decision === 'revoke' ? '已撤销' : statusLabels[claim.status]}</span></div>
    <div className="staff-person"><span className="avatar">{claim.nickname.slice(0, 1)}</span>
      <div><strong>{claim.nickname}</strong><small>使用日期 {claim.usage_day} · {claim.decision_at ? '首次提交 ' : '本版提交 '}{dateTime(claim.decision_at ? claim.created_at : claim.updated_at)} · 第 {claim.version} 版</small></div>
    </div>
    <div className="staff-claim-metrics">
      <div><small>自报时长</small><strong>{Math.floor(claim.minutes / 60)} 小时 {claim.minutes % 60} 分钟</strong></div>
      <div><small>通过后入账</small><strong>{points} 个小鱼干</strong></div>
    </div>
    <div className="staff-evidence">
      <div className="staff-detail-head"><h3><ImageIcon size={17} />屏幕时间凭证</h3><small>私密附件</small></div>
      {evidence.error ? <QueryProblem error={evidence.error} retry={() => void evidence.refetch()} /> :
        evidence.isPending ? <p>正在读取截图…</p> :
          <div className="staff-images">{evidence.data?.map((file, index) => file.signedUrl ?
            <a key={file.path ?? index} href={file.signedUrl} target="_blank" rel="noreferrer">
              <img src={file.signedUrl} alt={'游戏使用时间凭证 ' + (index + 1)} />
            </a> : <p key={index}>截图 {index + 1} 无法读取。</p>)}</div>}
    </div>
    {claim.status === 'pending' && <p className="muted">核对使用日期、游戏分类和总分钟数。</p>}
    {claim.needs_manual && <p className="notice">系统转人工{claim.manual_reason ? ' · ' + claim.manual_reason : ''}</p>}
    {!claim.current_version && <p className="muted">历史版本</p>}
    {claim.decision_at && <p>{claim.actor_kind === 'system' ? '系统自动通过' : '人工处理 · ' + (claim.reviewer ?? '审核员')} · {dateTime(claim.decision_at)}{claim.decision_reason && <><br />{claim.decision_reason}</>}</p>}
    {claim.user_id === user?.id ? <p className="muted">自己的申报需由其他审核员处理。</p> :
      <DecisionForm key={claim.status} actions={actions} pending={decision.isPending} error={decision.error}
        onDecide={(action, reason) => {
          onDecide(claim)
          decision.mutate({ p_claim_id: claim.id, p_version: claim.version, p_decision: action, p_reason: reason })
        }} />}
  </section>
}
