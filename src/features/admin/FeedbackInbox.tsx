import { useQuery } from '@tanstack/react-query'
import { rpc } from '../../lib/api'
import { pageSize, Pager, QueryProblem, useQueuePager, type QueueRow } from './shared'

interface Feedback extends QueueRow {
  nickname: string
  short_id: string
  content: string
}

const submittedAt = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
})

export function FeedbackInbox({ userId }: { userId?: string }) {
  const paging = useQueuePager()
  const feedback = useQuery({
    queryKey: ['staff', 'feedback', userId, paging.args],
    queryFn: () => rpc<Feedback[]>('admin_feedback', { ...paging.args, p_limit: pageSize + 1 }),
  })
  if (feedback.error) return <QueryProblem error={feedback.error} retry={() => void feedback.refetch()} />
  if (feedback.isPending) return <p role="status">正在加载用户反馈…</p>
  const rows = feedback.data.slice(0, pageSize)
  return <section className="panel" aria-label="反馈列表">
    {!rows.length && <p className="staff-empty">暂无用户反馈</p>}
    {rows.length > 0 && <ul className="staff-feedback-list">{rows.map(row => <li key={row.queue_id}>
      <div className="staff-feedback-meta">
        <span><strong>{row.nickname}</strong> <small>#{row.short_id}</small></span>
        <time dateTime={row.queue_time}>{submittedAt.format(new Date(row.queue_time))}</time>
      </div>
      <p className="staff-content">{row.content}</p>
    </li>)}</ul>}
    <Pager paging={paging} rows={rows} hasNext={feedback.data.length > pageSize} />
  </section>
}
