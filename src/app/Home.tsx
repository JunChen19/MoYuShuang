import { Link } from 'react-router-dom'
import { ArrowRight, CalendarDays, ChevronRight, Gamepad2 } from 'lucide-react'
import CheckinCard from '../features/check-in/CheckinCard'
import { ChatPreview } from '../features/chat/ChatPage'
import { StoriesPreview } from '../features/stories/StoriesPage'
import { HomeRanking } from '../features/rankings/RankingsPage'
import { useViewer } from './viewer'
import './guest-home.css'

function GuestHome() {
  return <div className="home">
    <section className="panel guest-welcome" aria-labelledby="guest-title">
      <div>
        <h1 id="guest-title">摸鱼大厅</h1>
        <p>欢迎来摸鱼。公屏消息、吃瓜故事和排行榜都可以直接浏览。</p>
        <div className="guest-actions">
          <Link className="primary" to="/login" state={{ from: '/' }}>登录 / 注册<ArrowRight size={18} aria-hidden="true" /></Link>
          <small>登录后可签到领小鱼干、发消息、分享故事和申报游戏时长。</small>
        </div>
      </div>
      <img src={`${import.meta.env.BASE_URL}fish.svg`} width={112} height={112} alt="" />
    </section>
    <div className="guest-previews">
      <div className="guest-feed">
        <ChatPreview />
        <StoriesPreview />
      </div>
      <div className="guest-feed">
        <HomeRanking />
        <CheckinCard />
      </div>
    </div>
  </div>
}

export function Home() {
  const { user, loading } = useViewer()
  if (!user) return loading
    ? <p className="muted" role="status">正在加载大厅…</p>
    : <GuestHome />

  const date = new Intl.DateTimeFormat('zh-CN',{ timeZone:'Asia/Shanghai', month:'long', day:'numeric', weekday:'long' }).format(new Date())
  return <div className="home">
    <div className="section-head"><h1>摸鱼大厅</h1><span className="home-date"><CalendarDays size={18}/>{date}</span></div>
    <div className="lobby-grid">
      <div className="lobby-check"><CheckinCard /></div>
      <Link className="lobby-game panel" to="/game-time"><span className="icon-tile"><Gamepad2 size={22}/></span>申报游戏时长<ChevronRight size={18}/></Link>
      <div className="lobby-chat"><ChatPreview /></div>
      <div className="lobby-rank"><HomeRanking /></div>
      <div className="lobby-stories"><StoriesPreview /></div>
    </div>
  </div>
}
