import { useEffect } from 'react'
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom'
import { BarChart3, CalendarClock, CircleUserRound, Gamepad2, Home, LayoutDashboard, MessagesSquare, Newspaper, ShieldCheck, Users } from 'lucide-react'
import { useViewer } from './viewer'
import { Avatar, useAvatarVersions } from './Avatar'

const pages = [
  { to: '/', title: '摸鱼大厅', mobile: '大厅', icon: Home },
  { to: '/chat', title: '公屏聊天', guestMobile: '公屏', icon: MessagesSquare },
  { to: '/stories', title: '吃瓜广场', mobile: '吃瓜', icon: Newspaper },
  { to: '/rankings', title: '排行榜', mobile: '榜单', icon: BarChart3 },
  { to: '/games', title: '小游戏', mobile: '游戏', icon: Gamepad2 },
  { to: '/game-time', title: '游戏时长', member: true, icon: CalendarClock },
  { to: '/profile', title: '个人专区', mobile: '我的', member: true, icon: CircleUserRound },
]

export function Layout() {
  const { pathname, search } = useLocation()
  const { user, profile, role } = useViewer()
  const avatarVersions = useAvatarVersions([profile?.short_id])
  const avatarVersion = profile ? avatarVersions[profile.short_id] : undefined
  const adminRoute = pathname === '/admin' || pathname.startsWith('/admin/')
  const staff = ['moderator','admin'].includes(role)
  const admin = adminRoute && staff
  const visiblePages = pages.filter(page => user || !page.member)
  const label = adminRoute ? '管理看台' : (pages.find(p => p.to !== '/' && pathname.startsWith(p.to))?.title ?? (pathname === '/login' ? '登录与注册' : '摸鱼大厅'))
  useEffect(() => {
    document.title = label + ' · 摸鱼爽'
    window.scrollTo(0,0)
  }, [pathname, label])
  return <div className={'shell' + (admin ? ' staff-shell' : '')}>
    <a className="skip" href="#main">跳到正文</a>
    <aside className="side">
      <Link to="/" className="wordmark"><img src={`${import.meta.env.BASE_URL}fish.svg`} alt="" />摸鱼爽</Link>
      <nav aria-label={admin ? '站务导航' : '社区导航'}>
        <div className="nav-label">{admin ? '站务工作区' : '社区'}</div>
        {admin ? <>
          <NavLink end to="/admin"><LayoutDashboard />管理看台</NavLink>
          <NavLink to="/admin/games"><Gamepad2 />游戏时长审核</NavLink>
          <NavLink to="/admin/reports"><ShieldCheck />内容举报</NavLink>
          {role === 'admin' && <>
            <NavLink to="/admin/users"><Users />用户列表</NavLink>
            <NavLink to="/admin/audit"><CalendarClock />操作记录</NavLink>
            <NavLink to="/admin/feedback"><MessagesSquare />用户反馈</NavLink>
          </>}
          <Link to="/"><Home />返回社区</Link>
        </> : visiblePages.map(({to,title,icon: Icon}) => <NavLink to={to} end={to === '/'} key={to}><Icon />{title}</NavLink>)}
        {!admin && staff && <NavLink to="/admin"><ShieldCheck />管理看台</NavLink>}
      </nav>
      <Link className="side-user" to={user ? '/profile' : '/login'} state={{from: pathname + search}}>
        <Avatar nickname={profile?.nickname} shortId={profile?.short_id} version={avatarVersion}
          fallback={profile ? undefined : <CircleUserRound size={20} />} />
        <span>{profile?.nickname || '游客'}<small>{user ? '个人专区' : '登录 / 注册'}</small></span>
      </Link>
    </aside>
    <div className="main-wrap">
      <header className="topbar">
        {admin ? <Link to="/" className="staff-mobile-home"><Home size={19} aria-hidden="true" />返回社区</Link>
          : <Link to="/" className="wordmark mobile-mark"><img src={`${import.meta.env.BASE_URL}fish.svg`} alt="" />摸鱼爽</Link>}
        <span className="crumb">{admin ? '站务' : '社区'} <b>/</b> {label}</span>
        <div className="top-actions">
          {staff && !admin && <Link to="/admin" aria-label="管理看台"><ShieldCheck size={20}/></Link>}
          <Link to={user ? '/profile' : '/login'} state={{from: pathname + search}}
            className={user ? 'top-profile-link' : 'login-link'}>{user
              ? <>
                <Avatar nickname={profile?.nickname} shortId={profile?.short_id} version={avatarVersion} fallback={profile ? undefined : '我'} />
                <span>个人专区</span>
              </>
              : '登录 / 注册'}</Link>
        </div>
      </header>
      <main id="main" className="main-content"><Outlet /></main>
    </div>
    {!admin && <nav className="bottom-nav" aria-label="手机主导航">{visiblePages.map(({to,mobile,guestMobile,icon:Icon}) => {
      const name = user ? mobile : guestMobile ?? mobile
      return name && <NavLink end={to === '/'} key={to} to={to}><Icon size={21}/>{name}</NavLink>
    })}</nav>}
  </div>
}
