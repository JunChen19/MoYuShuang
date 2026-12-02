import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { Avatar, useAvatarVersions } from '../../app/Avatar'
import { useViewer } from '../../app/viewer'
import { rpc } from '../../lib/api'
import './rankings.css'

const boards = {
  total: { tab: '总榜', title: '历史总榜', entry: '/stories', action: '去吃瓜' },
  checkin: { tab: '签到日榜', title: '签到日榜', entry: '/', action: '去签到' },
  story: { tab: '吃瓜日榜', title: '吃瓜日榜', entry: '/stories', action: '去吃瓜' },
  game: { tab: '游戏日榜', title: '游戏时长日榜', entry: '/game-time', action: '去申报' },
} as const

type Board = keyof typeof boards
type RankingCursor = { sort_key: number; short_id: string; day: string | null }
type RankingRow = {
  rank: number
  nickname: string
  short_id: string
  points: number
  checkin: number
  story: number
  game: number
  checkin_time: string | null
  post_points: number
  like_points: number
  minutes: number
}

type RankingResult = {
  day: string | null
  as_of: string
  rows: RankingRow[]
  mine: RankingRow | null
  next_cursor: RankingCursor | null
}

const shanghaiDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' })
const shanghaiTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function rankingDetails(board: Board, row: RankingRow, day: string | null) {
  switch (board) {
    case 'total': return `签到 ${row.checkin} · 吃瓜 ${row.story} · 游戏 ${row.game}`
    case 'checkin': return row.checkin_time ? shanghaiTime.format(new Date(row.checkin_time)) : ''
    case 'story': return `发帖 ${row.post_points} · 获赞 ${row.like_points}`
    case 'game': return `${day ?? ''} · ${row.minutes} 分钟`
  }
}

function RankingList({ board, rows, day }: { board: Board; rows: RankingRow[]; day: string | null }) {
  const avatarVersions = useAvatarVersions(rows.map(row => row.short_id))
  if (!rows.length) return <p className="rankings-empty muted">还无人入榜</p>

  return (
    <>
      <div className="rankings-list-header muted">
        <span>名次 / 昵称</span><span>小鱼干</span>
      </div>
      <ol className="rankings-list">
        {rows.map(row => (
          <li key={row.short_id}>
            <span className="rankings-position" data-leading={row.rank === 1} aria-label={`第 ${row.rank} 名`}>
              {String(row.rank).padStart(2, '0')}
            </span>
            <div className="rankings-person">
              <Avatar nickname={row.nickname} shortId={row.short_id} version={avatarVersions[row.short_id]} />
              <div>
                <div><strong>{row.nickname}</strong> <span className="muted">#{row.short_id}</span></div>
                <small className="muted">{rankingDetails(board, row, day)}</small>
              </div>
            </div>
            <strong className="rankings-points">{row.points}</strong>
          </li>
        ))}
      </ol>
    </>
  )
}

function readRankings(board: Board, day: string | null, cursor: RankingCursor | null, limit: number) {
  return rpc<RankingResult>('get_rankings', {
    p_board: board, p_day: day, p_cursor: cursor, p_limit: limit,
  })
}

export function HomeRanking() {
  const query = useQuery({
    queryKey: ['rankings', 'home'],
    queryFn: () => readRankings('total', null, null, 3),
  })

  return (
    <section className="panel rankings-panel rankings-home" aria-label="小鱼干总榜">
      <div className="rankings-section-header">
        <h2>小鱼干总榜</h2>
        <Link to="/rankings">查看榜单</Link>
      </div>
      {query.isPending && <p className="muted" role="status">正在加载榜单…</p>}
      {query.isError && (
        <p className="notice" role="alert">榜单加载失败。 <button onClick={() => void query.refetch()}>重试</button></p>
      )}
      {query.data && <RankingList board="total" rows={query.data.rows} day={null} />}
    </section>
  )
}

export default function RankingsPage() {
  const today = shanghaiDay.format(new Date())
  const { user } = useViewer()
  const [board, setBoard] = useState<Board>('total')
  const [day, setDay] = useState<string | null>(null)
  const [selection, setSelection] = useState(0)
  const rankingDay = board === 'total' ? null : day
  const query = useInfiniteQuery({
    queryKey: ['rankings', board, rankingDay, user?.id ?? null, selection],
    queryFn: ({ pageParam }) => readRankings(board, rankingDay, pageParam, 20),
    initialPageParam: null as RankingCursor | null,
    getNextPageParam: last => last.next_cursor ?? undefined,
  })
  const first = query.data?.pages[0]
  const rows = query.data?.pages.flatMap(page => page.rows) ?? []
  const mine = first?.mine

  return (
    <section className="rankings-page">
      <div className="rankings-section-header">
        <h1 className="page-title">排行榜</h1>
        {board === 'total' ? <span className="muted">全部时间</span> : (
          <label className="rankings-date">
            <span>日期</span>
            <input
              type="date" value={day ?? first?.day ?? today} max={today}
              onChange={event => {
                setDay(event.target.value || null)
                setSelection(value => value + 1)
              }}
            />
          </label>
        )}
      </div>

      <div className="rankings-switch" role="group" aria-label="榜单">
        {(Object.keys(boards) as Board[]).map(key => (
          <button key={key} type="button" aria-pressed={board === key} onClick={() => {
            if (key === board) return
            setBoard(key)
            setSelection(value => value + 1)
          }}>
            {boards[key].tab}
          </button>
        ))}
      </div>

      {user && first && (
        <section className="rankings-my" aria-label="我的位置">
          <h2>{board === 'total' ? '我的历史累计' : '我的位置'}</h2>
          {mine ? (
            <>
              <div className="rankings-my-values">
                <strong>第 {mine.rank} 名</strong>
                <strong>{mine.points} 个小鱼干</strong>
              </div>
              <p>{rankingDetails(board, mine, first.day)}</p>
            </>
          ) : (
            <div className="rankings-my-values">
              <strong>尚未上榜</strong>
              <Link to={boards[board].entry}>{boards[board].action}</Link>
            </div>
          )}
        </section>
      )}

      <section className="panel rankings-panel">
        <div className="rankings-section-header">
          <h2>{boards[board].title}</h2>
          {board === 'total' && <small className="muted">按三项累计小鱼干</small>}
        </div>
        {query.isPending && <p className="muted" role="status">正在加载榜单…</p>}
        {query.isError && !query.isFetchNextPageError && (
          <p className="notice" role="alert">榜单加载失败。 <button onClick={() => void query.refetch()}>重试</button></p>
        )}
        {first && <RankingList board={board} rows={rows} day={first.day} />}
        {query.hasNextPage && (
          <div className="rankings-more">
            {query.isFetchNextPageError && <span role="alert">加载下一页失败。</span>}
            <button type="button" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
              {query.isFetchingNextPage ? '加载中…' : query.isFetchNextPageError ? '重试' : '加载更多'}
            </button>
          </div>
        )}
      </section>
    </section>
  )
}
