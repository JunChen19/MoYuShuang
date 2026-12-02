import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { rpc } from '../../lib/api'
import { dateTime, DecisionForm, Pager, QueryProblem, useQueuePager, useStaffMutation, type QueueRow } from './shared'

interface Member { nickname: string; short_id: string; restricted: boolean; reason: string | null }
interface AuditEvent extends QueueRow {
  id: string; action: string; target: string; actor: string | null; actor_id: string | null
  reason: string | null; occurred_at: string
  before_state: Record<string, unknown>; after_state: Record<string, unknown>
}
const actionLabels: Record<string, string> = {
  'report.dismiss': '驳回举报', 'report.remove': '下架内容', 'report.restore': '恢复内容',
  'member.restrict': '限制发言', 'member.release': '解除发言限制',
  'game.approve': '通过时长申报', 'game.reject': '驳回时长申报', 'game.revoke': '撤销时长通过',
  'setting.auto_review': '更新自动复核开关',
  'role.grant_admin': '授予管理员权限', 'role.revoke_admin': '撤销管理员权限',
}
const fields: Record<string, string> = {
  status: '状态', visibility: '可见性', version: '版本', points_delta: '积分变动',
  enabled: '开关', restricted: '发言受限', reason: '限制理由', role: '角色',
}
const values: Record<string, string> = {
  pending: '待审', approved: '已通过', rejected: '已驳回', open: '待处理', dismissed: '已驳回',
  removed: '已下架', restored: '已恢复', visible: '公开', hidden: '隐藏', deleted: '已删除',
  member: '普通成员', moderator: '审核员', admin: '管理员',
}

export function Audit() {
  const [category, setCategory] = useState('')
  const paging = useQueuePager()
  const events = useQuery({
    queryKey: ['staff', 'audit', category, paging.args],
    queryFn: () => rpc<AuditEvent[]>('admin_audit', { p_category: category || null, ...paging.args }),
  })
  return <div className="staff-split staff-audit">
    <section className="panel">
      <div className="staff-detail-head"><h2>审计日志</h2>
        <select aria-label="操作类型" value={category} onChange={event => { setCategory(event.target.value); paging.reset() }}>
          <option value="">所有操作</option><option value="game">时长审核</option><option value="report">内容处置</option>
          <option value="member">发言限制</option><option value="setting">复核设置</option><option value="role">权限变更</option>
        </select></div>
      {events.error ? <QueryProblem error={events.error} retry={() => void events.refetch()} /> :
        events.isPending ? <p role="status">正在加载操作记录…</p> : <>
          {!events.data.length && <p className="staff-empty">暂无操作记录</p>}
          <div className="staff-run-list">{events.data.map(event => <details key={event.id}>
            <summary>{actionLabels[event.action] ?? event.action} · {dateTime(event.occurred_at)}</summary>
            <p>执行人 {event.actor ?? (event.actor_id ? '已注销账号' : '系统')} · 目标 {event.target}</p>
            {event.reason && <p>理由 {event.reason}</p>}
            <p>操作前 {describeState(event.before_state)}</p>
            <p>操作后 {describeState(event.after_state)}</p>
          </details>)}</div>
          <Pager paging={paging} rows={events.data} />
        </>}
    </section>
    <MemberRestriction />
  </div>
}

function describeState(state: Record<string, unknown>) {
  return Object.entries(state).filter(([key, value]) => key in fields && value !== null).map(([key, value]) => {
    const label = key === 'enabled' ? (value ? '开启' : '关闭')
      : key === 'restricted' ? (value ? '是' : '否')
      : values[String(value)] ?? String(value)
    return fields[key] + ' ' + label
  }).join(' · ')
}

function MemberRestriction() {
  const [input, setInput] = useState('')
  const [shortId, setShortId] = useState('')
  const member = useQuery({
    queryKey: ['staff', 'member', shortId],
    queryFn: () => rpc<Member | null>('admin_lookup_member', { p_short_id: shortId }),
    enabled: !!shortId,
  })
  return <section className="panel staff-detail">
    <h2>成员发言管理</h2>
    <form className="staff-lookup" onSubmit={event => {
      event.preventDefault()
      if (input.trim() === shortId) void member.refetch()
      else setShortId(input.trim())
    }}>
      <label className="field">公开短号<input required maxLength={32} placeholder="输入成员短号" value={input}
        onChange={event => setInput(event.target.value)} /></label>
      <button className="secondary" type="submit" disabled={!input.trim()}>查询</button>
    </form>
    {shortId && (member.error ? <QueryProblem error={member.error} retry={() => void member.refetch()} /> :
      member.isPending ? <p role="status">正在查找…</p> :
        member.data ? <MemberDecision key={member.data.short_id} member={member.data} /> : <p>找不到该短号的成员。</p>)}
  </section>
}

function MemberDecision({ member }: { member: Member }) {
  const action = useStaffMutation<Member>('admin_restrict_member')
  return <>
    <p><strong>{member.nickname}</strong> · {member.short_id} · {member.restricted ? '发言受限' : '可公开发言'}</p>
    {member.reason && <p className="muted">{member.reason}</p>}
    <DecisionForm key={String(member.restricted)} actions={[{
      value: 'change', label: member.restricted ? '解除禁言' : '限制公开发言',
      reasonRequired: true, className: member.restricted ? 'primary' : 'danger',
    }]} error={action.error} pending={action.isPending}
      onDecide={(_action, reason) => action.mutate({
        p_short_id: member.short_id, p_restricted: !member.restricted, p_reason: reason,
      })} />
  </>
}
