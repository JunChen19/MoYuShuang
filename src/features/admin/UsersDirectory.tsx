import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { rpc } from '../../lib/api'
import { DecisionForm, pageSize, QueryProblem, useStaffMutation } from './shared'
import './users.css'

const roleLabels = { member: '普通成员', moderator: '审核员', admin: '管理员' }
type Role = keyof typeof roleLabels

interface Account {
  username: string
  nickname: string | null
  short_id: string | null
  role: Role
  is_self: boolean
  is_reserved: boolean
}

export function UsersDirectory({ userId }: { userId: string }) {
  const [input, setInput] = useState('')
  const [search, setSearch] = useState('')
  const [cursors, setCursors] = useState<string[]>([])
  const [selected, setSelected] = useState<Account | null>(null)
  const [notice, setNotice] = useState('')
  const cursor = cursors.at(-1) ?? null
  const users = useQuery({
    queryKey: ['staff', 'users', userId, search, cursor],
    queryFn: () => rpc<Account[]>('admin_users', { p_search: search, p_after_username: cursor }),
  })
  const action = useStaffMutation<{ role: Role }>('admin_set_user_admin')
  const rows = users.data?.slice(0, pageSize) ?? []
  const lastRow = rows.at(-1)
  const hasNext = (users.data?.length ?? 0) > pageSize

  function clearSelection() {
    setSelected(null)
    action.reset()
  }

  return <section className="panel" aria-label="已注册用户">
    <form className="staff-lookup staff-users-search" onSubmit={event => {
      event.preventDefault()
      const term = input.trim()
      if (term === search && !cursors.length) void users.refetch()
      setSearch(term)
      setCursors([])
      clearSelection()
      setNotice('')
    }}>
      <label className="field">查找用户
        <input type="search" maxLength={64} value={input} placeholder="登录账号、昵称或公开短号"
          onChange={event => setInput(event.target.value)} />
      </label>
      <button type="submit" className="secondary" disabled={action.isPending}>搜索</button>
    </form>
    {notice && <p className="staff-users-notice" role="status">{notice}</p>}
    {users.error ? <QueryProblem error={users.error} retry={() => void users.refetch()} /> :
      users.isPending ? <p role="status">正在加载用户列表…</p> : <>
        {!rows.length && <p className="staff-empty">没有匹配的用户。</p>}
        <ul className="staff-users-list">{rows.map(account => <li key={account.username}>
          <div className="staff-users-row">
            <div className="staff-users-identity">
              <strong>{account.nickname ?? '尚未生成昵称'}</strong>
              <small>账号 {account.username}{account.short_id && <> · 短号 {account.short_id}</>}</small>
            </div>
            <span className="staff-pill">{roleLabels[account.role]}</span>
            {account.is_self || account.is_reserved
              ? <small>{account.is_reserved ? '保留账号' : '当前账号'}</small>
              : <button type="button" className="secondary" disabled={action.isPending}
                aria-expanded={selected?.username === account.username}
                onClick={() => {
                  if (selected?.username === account.username) clearSelection()
                  else { action.reset(); setSelected(account); setNotice('') }
                }}>{account.role === 'admin' ? '撤销权限' : '授予权限'}</button>}
          </div>
          {selected?.username === account.username && <div className="staff-users-decision">
            {selected.role !== account.role ? <>
              <p role="alert">该用户的角色已变化，请重新选择操作。</p>
              <button type="button" className="secondary" onClick={clearSelection}>关闭</button>
            </> : <>
              <DecisionForm actions={[{
                value: 'change', label: account.role === 'admin' ? '确认撤销管理员权限' : '确认授予管理员权限',
                className: account.role === 'admin' ? 'danger' : 'primary', reasonRequired: true,
              }]} error={action.error} pending={action.isPending}
                onDecide={(_decision, reason) => action.mutate({
                  p_username: selected.username, p_expected_role: selected.role,
                  p_grant: selected.role !== 'admin', p_reason: reason,
                }, {
                  onSuccess: result => {
                    setNotice(`账号 ${selected.username} 的角色已更新为${roleLabels[result.role]}。`)
                    clearSelection()
                  },
                })} />
              <button type="button" className="secondary" onClick={clearSelection} disabled={action.isPending}>取消</button>
            </>}
          </div>}
        </li>)}</ul>
        {(cursors.length > 0 || hasNext) && <div className="staff-pager" aria-label="用户列表分页">
          <button className="secondary" disabled={!cursors.length || action.isPending} onClick={() => {
            clearSelection()
            setCursors(previous => previous.slice(0, -1))
          }}>上一页</button>
          <span>第 {cursors.length + 1} 页</span>
          <button className="secondary" disabled={!hasNext || action.isPending} onClick={() => {
            if (!lastRow) return
            clearSelection()
            setCursors(previous => [...previous, lastRow.username])
          }}>下一页</button>
        </div>}
      </>}
  </section>
}
