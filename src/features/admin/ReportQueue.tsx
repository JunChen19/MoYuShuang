import { useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { MessagesSquare, Newspaper } from 'lucide-react'
import { rpc } from '../../lib/api'
import { useViewer } from '../../app/viewer'
import { dateTime, DecisionForm, Pager, QueryProblem, QueueDetail, useMobileQueueDetail, useQueuePager, useStaffMutation, type QueueRow } from './shared'

interface Report extends QueueRow {
  id: string
  kind: 'chat' | 'story'
  summary: string
  status: 'open' | 'dismissed' | 'removed' | 'restored'
  version: number
  created_at: string
}
interface Fragment {
  id: string
  author: string
  created_at: string
  body: string | null
  sticker_id: string | null
}
interface ReportDetail extends Report {
  reason: string
  closed_at: string | null
  target: (Fragment & { author_id: string; title?: string; visibility: 'visible' | 'hidden' | 'deleted' }) | null
  context: Fragment[] | null
}
const reportLabels = { open: '待处理', dismissed: '已驳回', removed: '已下架', restored: '已恢复' }
const types = { chat: '公屏消息', story: '吃瓜故事' }

export function ReportQueue({ dashboard = false, queueHeader, queueFooter }: { dashboard?: boolean; queueHeader?: ReactNode; queueFooter?: ReactNode }) {
  const [params, setParams] = useSearchParams()
  const today = !dashboard && params.has('today')
  const status = !dashboard && (today || params.has('handled')) ? 'handled' : 'open'
  const [kind, setKind] = useState('')
  const paging = useQueuePager()
  const mobileDetail = useMobileQueueDetail()
  const [selection, setSelection] = useState<string | null>(null)
  const queue = useQuery({
    queryKey: ['staff', 'reports', status, kind, paging.args, today],
    queryFn: () => rpc<Report[]>('admin_report_queue', { p_status: status, p_kind: kind || null, p_today: today, ...paging.args }),
  })
  const selectedId = selection ?? queue.data?.[0]?.id
  const detail = useQuery({
    queryKey: ['staff', 'report', selectedId],
    queryFn: () => rpc<ReportDetail>('admin_report_detail', { p_id: selectedId }),
    enabled: !!selectedId,
  })
  const changeStatus = (value: string) => {
    paging.reset()
    setSelection(null)
    setParams(value === 'handled' ? { handled: '1' } : {})
  }

  return <div className="staff-split">
    <section className="panel staff-list">
      {queueHeader}
      {!dashboard && <div className="staff-filters" aria-label="筛选举报">
        <button aria-pressed={status === 'open'} onClick={() => changeStatus('open')}>待处理</button>
        <button aria-pressed={status === 'handled'} onClick={() => changeStatus('handled')}>已处理</button>
        <select aria-label="举报类型" value={kind} onChange={event => { setKind(event.target.value); paging.reset(); setSelection(null) }}>
          <option value="">全部内容</option><option value="chat">公屏消息</option><option value="story">吃瓜故事</option>
        </select>
      </div>}
      {today && <p className="muted">上海时间今日</p>}
      {queue.error ? <QueryProblem error={queue.error} retry={() => void queue.refetch()} /> :
        queue.isPending ? <p role="status">正在加载…</p> : <>
          {queue.data.length ? <ul className="staff-queue">{queue.data.map(report => {
            const Icon = report.kind === 'chat' ? MessagesSquare : Newspaper
            return <li key={report.id}><button aria-pressed={selectedId === report.id} onClick={event => {
              setSelection(report.id)
              mobileDetail.showDetail(event.currentTarget)
            }}>
              <span className="icon-tile"><Icon size={18} /></span>
              <span className="staff-row-text"><strong>{report.summary}</strong><small>{types[report.kind]} · {reportLabels[report.status]}</small></span>
              <small>{dateTime(report.created_at)}</small>
            </button></li>
          })}</ul> : <p className="staff-empty">暂无{status === 'open' ? '待处理' : '已处理'}举报</p>}
          <Pager paging={paging} rows={queue.data} onChange={() => setSelection(null)} />
        </>}
      {!dashboard && today && <Link to="/admin/games?today=1">查看今日已处理申报</Link>}
      {queueFooter}
    </section>
    <QueueDetail label="举报详情" navigation={mobileDetail} canReturn={!!selection}>
      {detail.error ? <section className="panel"><QueryProblem error={detail.error} retry={() => void detail.refetch()} /></section> :
        detail.data ? <ReportBody key={detail.data.id} report={detail.data} onDecide={setSelection} /> :
          <section className="panel"><h2>举报详情</h2><p className="staff-empty">{selectedId ? '正在加载举报…' : '选择一项举报查看内容。'}</p></section>}
    </QueueDetail>
  </div>
}

function ReportBody({ report, onDecide }: { report: ReportDetail; onDecide: (id: string) => void }) {
  const { user } = useViewer()
  const decision = useStaffMutation('admin_review_report')
  const ownContent = report.target?.author_id === user?.id
  const actions: Parameters<typeof DecisionForm>[0]['actions'] = []
  if (!ownContent && report.status === 'open') {
    actions.push({ value: 'dismiss', label: '驳回举报', reasonRequired: true })
    if (report.target?.visibility === 'visible') {
      actions.push({ value: 'remove', label: '下架内容', reasonRequired: true, className: 'danger' })
    }
  }
  if (!ownContent && report.status === 'removed' && report.target?.visibility === 'hidden') {
    actions.push({ value: 'restore', label: '恢复内容', reasonRequired: true, className: 'primary' })
  }
  return <section className="panel staff-detail">
    <div className="staff-detail-head"><h2>举报详情</h2><span className="staff-pill">{reportLabels[report.status]}</span></div>
    <p className="muted">{types[report.kind]} · 举报提交于 {dateTime(report.created_at)}</p>
    <div className="staff-evidence">
      <h3>被举报内容</h3>
      {report.target ? <>
        <small>{report.target.author} · {dateTime(report.target.created_at)} · {{ visible: '公开', hidden: '已下架', deleted: '作者已删除' }[report.target.visibility]}</small>
        {report.target.title && <h4>{report.target.title}</h4>}
        <p className="staff-content">{report.target.body ?? '贴纸 · ' + report.target.sticker_id}</p>
      </> : <p>内容已删除</p>}
    </div>
    <div><h3>举报理由</h3><p className="staff-content">{report.reason}</p></div>
    {!!report.context?.length && <div><h3>公屏上下文</h3><ul className="staff-context">{report.context.map(item => <li key={item.id}>
      <small>{item.author} · {dateTime(item.created_at)}</small>
      <p className="staff-content">{item.body ?? '贴纸 · ' + item.sticker_id}</p>
    </li>)}</ul></div>}
    {report.closed_at && <p className="muted">结案 {dateTime(report.closed_at)}</p>}
    {ownContent && <p className="muted">涉及自己的内容需由其他审核员处理。</p>}
    <DecisionForm key={report.version} actions={actions} error={decision.error} pending={decision.isPending}
      onDecide={(action, reason) => {
        onDecide(report.id)
        decision.mutate({ p_id: report.id, p_version: report.version, p_decision: action, p_reason: reason })
      }} />
  </section>
}
