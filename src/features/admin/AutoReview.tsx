import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { dateTime, QueryProblem, time } from './shared'
import { rpc } from '../../lib/api'

interface Settings { enabled: boolean; version: number; next_run_at: string | null; conflict?: boolean }
interface Run {
  id: string; scheduled_at: string; started_at: string; finished_at: string | null
  status: 'running' | 'partial_failure' | 'completed'
  candidate_count: number; approved_count: number; manual_count: number; skipped_count: number; error_count: number
}
interface Task {
  id: string; claim_id: string; claim_version: number; status: 'pending' | 'leased' | 'manual' | 'approved' | 'skipped'
  reason: string | null; attempts: number; failure_count: number
}
const runLabels = { running: '进行中', partial_failure: '部分失败', completed: '已完成' }
const taskLabels = { pending: '待领取', leased: '复核中', manual: '转人工', approved: '自动通过', skipped: '已跳过' }
const settingsKey = ['staff', 'auto-settings']

export function AutoReview() {
  const cache = useQueryClient()
  const [expanded, setExpanded] = useState(false)
  const [before, setBefore] = useState<string[]>([])
  const settings = useQuery({ queryKey: settingsKey, queryFn: () => rpc<Settings>('get_auto_review_settings'), refetchInterval: 60_000 })
  const save = useMutation({
    mutationFn: ({ enabled, version }: Settings) => rpc<Settings>('set_auto_review_settings', { p_enabled: !enabled, p_version: version }),
    onSuccess: async data => {
      cache.setQueryData(settingsKey, data)
      await cache.invalidateQueries({ queryKey: ['staff', 'auto-runs'] })
      await cache.invalidateQueries({ queryKey: ['staff', 'auto-tasks'] })
      await cache.invalidateQueries({ queryKey: ['staff', 'audit'] })
    },
    onError: () => cache.invalidateQueries({ queryKey: settingsKey }),
  })
  const runs = useQuery({
    enabled: expanded,
    queryKey: ['staff', 'auto-runs', before.at(-1)],
    queryFn: () => rpc<Run[]>('list_auto_review_runs', { p_limit: 10, p_before: before.at(-1) ?? null }),
    refetchInterval: expanded ? 15_000 : false,
  })
  const current = settings.data
  return <section className="panel staff-automation">
    <div className="staff-detail-head">
      <h2>游戏自动复核</h2>
      {current && <button type="button" className="staff-switch" role="switch" aria-label="游戏整点自动复核"
        aria-checked={current.enabled} disabled={save.isPending || !!settings.error}
        onClick={() => save.mutate(current)}>{current.enabled ? '已开启' : '已关闭'}<span aria-hidden="true" /></button>}
    </div>
    {settings.error ? <QueryProblem error={settings.error} retry={() => void settings.refetch()} /> :
      current ? <>
        <p>{current.enabled && current.next_run_at ? '下次复核 ' + time(current.next_run_at) : '自动复核已关闭 · 仍可人工审核'}</p>
        <p className="muted">开启后每小时整点核对游戏截图，疑项转人工。</p>
      </> : <p role="status">正在读取开关…</p>}
    {save.error && <p className="staff-problem" role="alert">{save.error.message}</p>}
    {save.data?.conflict && <p className="notice" role="status">设置已被更新，当前显示服务器保存的版本。</p>}
    <button className="secondary" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>{expanded ? '收起运行记录' : '查看运行记录'}</button>
    {expanded && <div className="staff-run-list">
      <Link to="/admin/games?manual=1">查看转人工队列</Link>
      {runs.error ? <QueryProblem error={runs.error} retry={() => void runs.refetch()} /> :
        runs.isPending ? <p role="status">正在加载运行记录…</p> :
          !runs.data.length ? <p className="staff-empty">暂无运行记录</p> : runs.data.map(run => <RunResult key={run.id} run={run} />)}
      {!!(before.length || (runs.data?.length ?? 0) >= 10) && <div className="staff-pager">
        <button className="secondary" disabled={!before.length} onClick={() => setBefore(before.slice(0, -1))}>上一页</button>
        <button className="secondary" disabled={(runs.data?.length ?? 0) < 10} onClick={() => {
          const cursor = runs.data?.at(-1)?.scheduled_at
          if (cursor) setBefore([...before, cursor])
        }}>下一页</button>
      </div>}
    </div>}
  </section>
}

function RunResult({ run }: { run: Run }) {
  const [open, setOpen] = useState(false)
  const [after, setAfter] = useState<string[]>([])
  const tasks = useQuery({
    enabled: open,
    queryKey: ['staff', 'auto-tasks', run.id, after.at(-1)],
    queryFn: () => rpc<Task[]>('list_auto_review_tasks', { p_run_id: run.id, p_limit: 25, p_after: after.at(-1) ?? null }),
    refetchInterval: open && run.status === 'running' ? 15_000 : false,
  })
  return <details onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{dateTime(run.scheduled_at)} · {runLabels[run.status]} · {run.candidate_count} 项</summary>
    <p>开始 {dateTime(run.started_at)}{run.finished_at ? ' · 完成 ' + dateTime(run.finished_at) : ' · 尚未完成'}</p>
    <p>候选 {run.candidate_count} · 通过 {run.approved_count} · 转人工 {run.manual_count} · 跳过 {run.skipped_count} · 技术失败 {run.error_count}</p>
    {tasks.error ? <QueryProblem error={tasks.error} retry={() => void tasks.refetch()} /> :
      tasks.isPending ? <p role="status">正在加载任务…</p> :
        !tasks.data.length ? <p className="staff-empty">暂无任务</p> :
          <ul className="staff-context">{tasks.data.map(task => <li key={task.id}>
            <Link to={'/admin/games?claim=' + task.claim_id}>申报 {task.claim_id.slice(0, 8)} · 第 {task.claim_version} 版</Link>
            <p>{taskLabels[task.status]} · 尝试 {task.attempts} 次 · 技术失败 {task.failure_count} 次{task.reason && ' · ' + task.reason}</p>
          </li>)}</ul>}
    {!!(after.length || (tasks.data?.length ?? 0) >= 25) && <div className="staff-pager">
      <button className="secondary" disabled={!after.length} onClick={() => setAfter(after.slice(0, -1))}>上一页</button>
      <button className="secondary" disabled={(tasks.data?.length ?? 0) < 25} onClick={() => {
        const cursor = tasks.data?.at(-1)?.id
        if (cursor) setAfter([...after, cursor])
      }}>下一页</button>
    </div>}
  </details>
}
