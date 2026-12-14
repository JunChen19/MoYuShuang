import { NavLink, Outlet } from 'react-router-dom'
import { Fish, Grid2X2, Compass, Brush, Wrench, Mountain, Cat } from 'lucide-react'
import './games.css'

export function GameTabs() {
  return <>
    <nav className="game-choice" aria-label="切换小游戏">
      <NavLink to="/games" end><Grid2X2 size={16} />五子棋</NavLink>
      <NavLink to="/games/fishing"><Fish size={18} />指尖钓鱼</NavLink>
      <NavLink to="/games/deep-sea"><Compass size={18} />深海打捞</NavLink>
      <NavLink to="/games/carpet"><Brush size={18} />地毯清洗</NavLink>
      <NavLink to="/games/screw-sort"><Wrench size={17} />拧螺丝</NavLink>
      <NavLink to="/games/sect"><Mountain size={18} />山门守阵</NavLink>
      <NavLink to="/games/cat"><Cat size={18} />数字猫咪</NavLink>
    </nav>
    <Outlet />
  </>
}
