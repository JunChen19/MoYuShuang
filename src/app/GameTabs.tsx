import { NavLink, Outlet } from 'react-router-dom'
import { Fish, Grid2X2 } from 'lucide-react'
import './games.css'

export function GameTabs() {
  return <>
    <nav className="game-choice" aria-label="切换小游戏">
      <NavLink to="/games" end><Grid2X2 size={16} />五子棋</NavLink>
      <NavLink to="/games/fishing"><Fish size={18} />指尖钓鱼</NavLink>
    </nav>
    <Outlet />
  </>
}
