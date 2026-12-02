import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link, NavLink, Route, Routes, useLocation } from 'react-router-dom'
import { CheckCircle2, Gamepad2, ShieldAlert } from 'lucide-react'
import { useViewer } from '../../app/viewer'
import { rpc } from '../../lib/api'
import { GameQueue } from './GameQueue'
import { ReportQueue } from './ReportQueue'
import { AutoReview } from './AutoReview'
import { Audit } from './Audit'
import { FeedbackInbox } from './FeedbackInbox'
import { UsersDirectory } from './UsersDirectory'
import { QueryProblem } from './shared'
import './admin.css'

const cards = [
  { key: 'games', link: '/admin/games', label: '待审时长', description: '等待核对游戏截图', Icon: Gamepad2 },
  { key: 'reports', link: '/admin/reports', label: '待处理举报', description: '涉及公屏和吃瓜内容', Icon: ShieldAlert },
  { key: 'handled', link: '/admin/games?today=1', label: '今日已处理', description: '时长审核与举报合计', Icon: CheckCircle2 },
] as const

function Dashboard({ administrator }: { administrator: boolean }) {
  const [reports, showReports] = useState(false)
  const overview = useQuery({
    queryKey: ['staff', 'overview'],
    queryFn: () => rpc<Record<(typeof cards)[number]['key'], number>>('admin_overview'),
    refetchInterval: 30_000,
  })
  const queueHeader = <>
    <div className="staff-queue-head"><h2>待办队列</h2><small>最早优先</small></div>
    <div className="staff-filters staff-dashboard-tabs" aria-label="待办类型">
      <button aria-pressed={!reports} onClick={() => showReports(false)}>游戏时长 {overview.data?.games}</button>
      <button aria-pressed={reports} onClick={() => showReports(true)}>内容举报 {overview.data?.reports}</button>
    </div>
  </>
  const queueFooter = administrator ? <AutoReview /> : undefined
  const Queue = reports ? ReportQueue : GameQueue
  return <>
    <div className="section-head staff-dashboard-heading"><h1>管理看台</h1>
      <div className="staff-dashboard-actions">
        <time className="home-date">{new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', weekday: 'long' }).format(new Date())}</time>
        {administrator && <>
          <Link className="secondary" to="/admin/users">用户列表</Link>
          <Link className="secondary" to="/admin/feedback">用户反馈</Link>
        </>}
      </div>
    </div>
    {overview.error ? <QueryProblem error={overview.error} retry={() => void overview.refetch()} /> :
      <div className="staff-cards">{cards.map(({ key, link, label, description, Icon }) => <Link to={link} key={key} className={'staff-tally staff-tally-' + key}>
        <span className="icon-tile"><Icon size={22} /></span>
        <span><strong>{label}</strong><small>{description}</small></span>
        <b>{overview.data?.[key] ?? '…'}</b>
      </Link>)}</div>}
    <Queue dashboard queueHeader={queueHeader} queueFooter={queueFooter} />
  </>
}

export default function AdminPage() {
  const { user, role, loading } = useViewer()
  const { search } = useLocation()
  if (loading) return <p role="status">正在验证站务身份…</p>
  if (role !== 'admin' && role !== 'moderator') return <section className="panel">
    <h1>管理看台</h1><p>此页面仅对站务人员开放。</p><Link to="/">返回摸鱼大厅</Link>
  </section>
  const administrator = role === 'admin'
  return <div className="staff-workspace">
    <nav className="staff-mobile-nav" aria-label="手机站务导航">
      <NavLink end to="/admin">总览</NavLink><NavLink to="/admin/games">时长审核</NavLink>
      <NavLink to="/admin/reports">内容举报</NavLink>{administrator && <>
        <NavLink to="/admin/users">用户列表</NavLink>
        <NavLink to="/admin/audit">操作记录</NavLink>
        <NavLink to="/admin/feedback">用户反馈</NavLink>
      </>}
    </nav>
    <Routes>
      <Route index element={<Dashboard administrator={administrator} />} />
      <Route path="games" element={<><h1>游戏时长审核</h1><GameQueue key={search} />{administrator && <AutoReview />}</>} />
      <Route path="reports" element={<><h1>内容举报</h1><ReportQueue key={search} /></>} />
      <Route path="audit" element={<><h1>操作记录</h1>{administrator ? <Audit /> : <p>此页面仅对管理员开放。</p>}</>} />
      <Route path="users" element={<><h1>用户列表</h1>{administrator && user ? <UsersDirectory key={user.id} userId={user.id} /> : <p>此页面仅对管理员开放。</p>}</>} />
      <Route path="feedback" element={<><h1>用户反馈</h1>{administrator ? <FeedbackInbox key={user?.id} userId={user?.id} /> : <p>此页面仅对管理员开放。</p>}</>} />
      <Route path="*" element={<section className="panel"><h1>页面不存在</h1><Link to="/admin">返回管理看台</Link></section>} />
    </Routes>
  </div>
}
