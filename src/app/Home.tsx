import { Link } from 'react-router-dom'
import { CalendarDays, ChevronRight, Gamepad2 } from 'lucide-react'
import CheckinCard from '../features/check-in/CheckinCard'
import { ChatPreview } from '../features/chat/ChatPage'
import { StoriesPreview } from '../features/stories/StoriesPage'
import { HomeRanking } from '../features/rankings/RankingsPage'

export function Home() {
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
