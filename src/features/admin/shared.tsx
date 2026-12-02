import { useRef, useState, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { rpc } from '../../lib/api'

export const pageSize = 25
const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const fullDate = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })
export const time = (value: string) => clock.format(new Date(value))
export const dateTime = (value: string) => fullDate.format(new Date(value))

export function useStaffMutation<T>(name: string) {
  const cache = useQueryClient()
  const last = useRef<{ payload: string; id: string } | null>(null)
  return useMutation({
    mutationFn: (args: Record<string, unknown>) => {
      const payload = JSON.stringify(args)
      if (last.current?.payload !== payload) last.current = { payload, id: crypto.randomUUID() }
      return rpc<T>(name, { ...args, p_request_id: last.current.id })
    },
    onSuccess: async () => {
      last.current = null
      await cache.invalidateQueries({ queryKey: ['staff'] })
    },
    onError: async () => {
      await cache.invalidateQueries({ queryKey: ['staff'] })
    },
  })
}

export function QueryProblem({ error, retry }: { error: Error; retry: () => void }) {
  return <div className="staff-problem" role="alert"><p>{error.message}</p><button className="secondary" type="button" onClick={retry}>重试</button></div>
}

export interface QueueRow { queue_time: string; queue_id: string }

export function useMobileQueueDetail() {
  const trigger = useRef<HTMLButtonElement>(null)
  const detail = useRef<HTMLDivElement>(null)

  function showDetail(button: HTMLButtonElement) {
    if (!window.matchMedia('(max-width: 767px)').matches) return
    trigger.current = button
    detail.current?.focus({ preventScroll: true })
    detail.current?.scrollIntoView({ block: 'start' })
  }

  function returnToQueue() {
    trigger.current?.focus({ preventScroll: true })
    trigger.current?.scrollIntoView({ block: 'center' })
  }

  return { detail, showDetail, returnToQueue }
}

export function QueueDetail({ label, canReturn, navigation, children }: {
  label: string
  canReturn: boolean
  navigation: ReturnType<typeof useMobileQueueDetail>
  children: ReactNode
}) {
  return <div className="staff-queue-detail" role="region" aria-label={label} tabIndex={-1} ref={navigation.detail}>
    {canReturn && <button className="secondary staff-detail-back" type="button" onClick={navigation.returnToQueue}>
      <ChevronLeft size={16} aria-hidden="true" />返回队列
    </button>}
    {children}
  </div>
}

export function useQueuePager() {
  const [pages, setPages] = useState<QueueRow[]>([])
  const cursor = pages.at(-1)
  return {
    count: pages.length,
    args: { p_after_time: cursor?.queue_time ?? null, p_after_id: cursor?.queue_id ?? null },
    next: (last: QueueRow) => setPages(previous => [...previous, { queue_time: last.queue_time, queue_id: last.queue_id }]),
    previous: () => setPages(previous => previous.slice(0, -1)),
    reset: () => setPages([]),
  }
}

export function Pager({ paging, rows, onChange, hasNext = rows.length >= pageSize }: {
  paging: ReturnType<typeof useQueuePager>; rows: QueueRow[]; onChange?: () => void; hasNext?: boolean
}) {
  if (!paging.count && !hasNext) return null
  return <div className="staff-pager" aria-label="列表分页">
    <button className="secondary" disabled={!paging.count} onClick={() => { onChange?.(); paging.previous() }}>上一页</button>
    <span>第 {paging.count + 1} 页</span>
    <button className="secondary" disabled={!hasNext} onClick={() => { onChange?.(); paging.next(rows[rows.length - 1]) }}>下一页</button>
  </div>
}

export function DecisionForm({ actions, pending, error, onDecide }: {
  actions: { value: string; label: string; className?: string; reasonRequired?: boolean }[]
  pending: boolean
  error: Error | null
  onDecide: (decision: string, reason: string) => void
}) {
  const [reason, setReason] = useState('')
  const [invalid, setInvalid] = useState(false)
  if (!actions.length) return null
  return <div className="staff-decision">
    <label className="field">处置理由
      <textarea rows={2} maxLength={500} value={reason} disabled={pending} onChange={event => { setReason(event.target.value); setInvalid(false) }} />
    </label>
    {invalid && <p role="alert">请填写处置理由。</p>}
    {error && <p className="staff-problem" role="alert">{error.message}</p>}
    <div className="staff-buttons">
      {actions.map(action => <button key={action.value} type="button" className={action.className ?? 'secondary'} disabled={pending}
        onClick={() => {
          if (action.reasonRequired && !reason.trim()) { setInvalid(true); return }
          onDecide(action.value, reason.trim())
        }}>{action.label}</button>)}
    </div>
  </div>
}
