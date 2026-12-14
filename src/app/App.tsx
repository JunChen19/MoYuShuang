import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { GameTabs } from './GameTabs'
import { Layout } from './Layout'
import { Home } from './Home'
import Chat from '../features/chat/ChatPage'
import Stories from '../features/stories/StoriesPage'
import Rankings from '../features/rankings/RankingsPage'

const Sect = lazy(() => import('../features/sect/SectPage'))
const Cat = lazy(() => import('../features/cat/CatPage'))
const Carpet = lazy(() => import('../features/carpet/CarpetPage'))
const DeepSea = lazy(() => import('../features/deep-sea/DeepSeaPage'))
const Fishing = lazy(() => import('../features/fishing/FishingPage'))
const Gomoku = lazy(() => import('../features/gomoku/GomokuPage'))
const ScrewSort = lazy(() => import('../features/screw-sort/ScrewSortPage').then(module => ({ default: module.ScrewSortPage })))
const Login = lazy(() => import('../features/identity/LoginPage'))
const Profile = lazy(() => import('../features/profile/ProfilePage'))
const Game = lazy(() => import('../features/game-time/GamePage'))
const Admin = lazy(() => import('../features/admin/AdminPage'))

export function App() {
  return <Suspense fallback={<div className="route-loading" role="status">正在加载…</div>}>
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<Home />} />
        <Route path="chat" element={<Chat />} />
        <Route path="stories/*" element={<Stories />} />
        <Route path="rankings" element={<Rankings />} />
        <Route path="games" element={<GameTabs />}>
          <Route index element={<Gomoku />} />
          <Route path="fishing" element={<Fishing />} />
          <Route path="deep-sea" element={<DeepSea />} />
          <Route path="sect" element={<Sect />} />
          <Route path="carpet" element={<Carpet />} />
          <Route path="cat" element={<Cat />} />
          <Route path="screw-sort" element={<ScrewSort />} />
        </Route>
        <Route path="game-time" element={<Game />} />
        <Route path="profile" element={<Profile />} />
        <Route path="login" element={<Login />} />
        <Route path="admin/*" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  </Suspense>
}
