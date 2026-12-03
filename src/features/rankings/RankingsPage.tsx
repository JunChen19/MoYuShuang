import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { Avatar, useAvatarVersions } from '../../app/Avatar'
import { useViewer } from '../../app/viewer'
import { rpc, shanghaiDay } from '../../lib/api'
import './rankings.css'

const boards = {
  total: { title: '小鱼干', entry: '/stories', action: '去吃瓜' },
  checkin: { title: '签到', entry: '/', action: '去签到' },
  story: { title: '吃瓜', entry: '/stories', action: '去吃瓜' },
  game: { title: '游戏', entry: '/game-time', action: '去申报' },
} as const

const periods = {
  day: '日榜',
  week: '周榜',
  month: '月榜',
  all: '总榜',
} as const

type PointsBoard = keyof typeof boards
type GameBoard = 'gomoku' | 'fishing'
type Board = PointsBoard | GameBoard
const boardLabels: Record<Board, string> = {
  total: boards.total.title,
  checkin: boards.checkin.title,
  story: boards.story.title,
  game: boards.game.title,
  gomoku: '五子棋',
  fishing: '钓鱼收藏',
}
const boardKeys = Object.keys(boardLabels) as Board[]

type Period = keyof typeof periods
type RankingCursor = {
  sort_key: number
  short_id: string
  day: string | null
  board: PointsBoard
  period: Period
  start_day: string | null
}
type PublicPlayer = { nickname: string; short_id: string }
type GomokuRankingRow = PublicPlayer & { best: number }
type FishingRankingRow = PublicPlayer & { points: number; species_count: number }
type RankingListRow = PublicPlayer & { rank: number; points: number; details?: string }
type RankingRow = PublicPlayer & {
  rank: number
  points: number
  checkin: number
  story: number
  game: number
  checkin_days: number
  checkin_time: string | null
  post_points: number
  like_points: number
  minutes: number
}

type RankingResult = {
  day: string | null
  start_day: string | null
  end_day: string | null
  as_of: string
  rows: RankingRow[]
  mine: RankingRow | null
  next_cursor: RankingCursor | null
}

const shanghaiTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
})

function rankingDetails(board: PointsBoard, row: RankingRow, period: Period) {
  switch (board) {
    case 'total': return `签到 ${row.checkin} · 吃瓜 ${row.story} · 游戏 ${row.game}`
    case 'checkin': return period === 'day'
      ? (row.checkin_time ? shanghaiTime.format(new Date(row.checkin_time)) : '')
      : `签到 ${row.checkin_days} 天`
    case 'story': return `发帖 ${row.post_points} · 获赞 ${row.like_points}`
    case 'game': return `${row.minutes} 分钟`
  }
}

function RankingList({ rows, metric }: { rows: RankingListRow[]; metric: string }) {
  const avatarVersions = useAvatarVersions(rows.map(row => row.short_id))
  if (!rows.length) return <p className="rankings-empty muted">还无人入榜</p>

  return (
    <>
      <div className="rankings-list-header muted">
        <span>名次 / 昵称</span><span>{metric}</span>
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
                {row.details && <small className="muted">{row.details}</small>}
              </div>
            </div>
            <strong className="rankings-points">{row.points}</strong>
          </li>
        ))}
      </ol>
    </>
  )
}

function PointsRankingList({ board, rows, period }: { board: PointsBoard; rows: RankingRow[]; period: Period }) {
  return <RankingList metric="小鱼干" rows={rows.map(row => ({
    ...row, details: rankingDetails(board, row, period),
  }))} />
}

async function readGameRanking(board: GameBoard): Promise<RankingListRow[]> {
  const players = board === 'gomoku'
    ? (await rpc<GomokuRankingRow[]>('gomoku_rankings')).map(player => ({ ...player, points: player.best }))
    : (await rpc<FishingRankingRow[]>('fishing_rankings')).map(player => ({
      ...player, details: `已收藏 ${player.species_count} / 24 种`,
    }))
  players.sort((a, b) => b.points - a.points || a.short_id.localeCompare(b.short_id))
  let rank = 0
  return players.map((player, index) => {
    if (!index || player.points !== players[index - 1].points) rank = index + 1
    return { ...player, rank }
  })
}

function GameRanking({ board }: { board: GameBoard }) {
  const fishing = board === 'fishing'
  const query = useQuery({
    queryKey: ['rankings', board],
    queryFn: () => readGameRanking(board),
  })

  return (
    <section className="panel rankings-panel">
      <div className="rankings-section-header">
        <h2>{fishing ? '钓鱼收藏榜' : '五子棋历史最高连胜榜'}</h2>
        <Link to={fishing ? '/games/fishing' : '/games'}>{fishing ? '去钓鱼' : '去对弈'}</Link>
      </div>
      <p className="muted">{fishing
        ? '每种鱼首次计入云图鉴时得分。普通 1 分，稀有 3 分，史诗 5 分，传说 10 分。集齐 24 种共 100 分。'
        : '登录后战胜 AI 即可上榜，按历史最高连胜排名。'}</p>
      {query.isPending && <p className="muted" role="status">正在加载榜单…</p>}
      {query.isError && (
        <p className="notice" role="alert">榜单加载失败。 <button onClick={() => void query.refetch()}>重试</button></p>
      )}
      {query.data && <RankingList metric={fishing ? '收藏分' : '最高连胜（局）'} rows={query.data} />}
    </section>
  )
}

function readRankings(board: PointsBoard, period: Period, day: string | null, cursor: RankingCursor | null, limit: number) {
  return rpc<RankingResult>('get_rankings', {
    p_board: board, p_period: period, p_day: day, p_cursor: cursor, p_limit: limit,
  })
}

export function HomeRanking() {
  const query = useQuery({
    queryKey: ['rankings', 'home'],
    queryFn: () => rpc<Pick<RankingResult, 'rows'>>('get_rankings', { p_board: 'total', p_limit: 3 }),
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
      {query.data && <PointsRankingList board="total" rows={query.data.rows} period="all" />}
    </section>
  )
}

export default function RankingsPage() {
  const today = shanghaiDay()
  const { user } = useViewer()
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedBoard = searchParams.get('board')
  const board = boardKeys.find(key => key === requestedBoard) ?? 'total'
  const isPointsBoard = board !== 'gomoku' && board !== 'fishing'
  const pointsBoard = isPointsBoard ? board : 'total'
  const [period, setPeriod] = useState<Period>('all')
  const [day, setDay] = useState<string | null>(null)
  const [selection, setSelection] = useState(0)
  const rankingDay = period === 'all' ? null : day
  const dateLabel = period === 'week' ? '周内日期' : period === 'month' ? '月内日期' : '日期'
  const query = useInfiniteQuery({
    queryKey: ['rankings', board, period, rankingDay, user?.id ?? null, selection],
    queryFn: ({ pageParam }) => readRankings(pointsBoard, period, rankingDay, pageParam, 20),
    enabled: isPointsBoard,
    initialPageParam: null as RankingCursor | null,
    getNextPageParam: last => last.next_cursor ?? undefined,
  })
  const first = query.data?.pages[0]
  const rows = query.data?.pages.flatMap(page => page.rows) ?? []
  const mine = first?.mine
  const dateRange = period === 'all' ? '全部时间' : first?.start_day
    ? (period === 'day' ? first.start_day : `${first.start_day} 至 ${first.end_day}`)
    : null

  return (
    <section className="rankings-page">
      <div className="rankings-section-header">
        <h1 className="page-title">排行榜</h1>
      </div>

      <div className="rankings-switch rankings-board-switch" role="group" aria-label="榜单类型">
        {boardKeys.map(key => (
          <button key={key} type="button" aria-pressed={board === key} onClick={() => {
            if (key === board) return
            const params = new URLSearchParams(searchParams)
            if (key === 'total') params.delete('board')
            else params.set('board', key)
            setSearchParams(params)
            setSelection(value => value + 1)
          }}>
            {boardLabels[key]}
          </button>
        ))}
      </div>

      {!isPointsBoard ? <GameRanking board={board} /> : (
        <>
          <div className="rankings-filters">
            <div className="rankings-switch" role="group" aria-label="统计周期">
              {(Object.keys(periods) as Period[]).map(key => (
                <button key={key} type="button" aria-pressed={period === key} onClick={() => {
                  if (key === period) return
                  setPeriod(key)
                  setSelection(value => value + 1)
                }}>
                  {periods[key]}
                </button>
              ))}
            </div>
            {period !== 'all' && (
              <label className="rankings-date">
                <span>{dateLabel}</span>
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

          {user && first && (
            <section className="rankings-my" aria-label="我的位置">
              <h2>{board === 'total' && period === 'all' ? '我的历史累计' : '我的位置'}</h2>
              {mine ? (
                <>
                  <div className="rankings-my-values">
                    <strong>第 {mine.rank} 名</strong>
                    <strong>{mine.points} 个小鱼干</strong>
                  </div>
                  <p>{rankingDetails(board, mine, period)}</p>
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
              <h2>{boards[board].title}{periods[period]}</h2>
              {dateRange && <small className="muted">{dateRange}</small>}
            </div>
            {query.isPending && <p className="muted" role="status">正在加载榜单…</p>}
            {query.isError && !query.isFetchNextPageError && (
              <p className="notice" role="alert">榜单加载失败。 <button onClick={() => void query.refetch()}>重试</button></p>
            )}
            {first && <PointsRankingList board={board} rows={rows} period={period} />}
            {query.hasNextPage && (
              <div className="rankings-more">
                {query.isFetchNextPageError && <span role="alert">加载下一页失败。</span>}
                <button type="button" disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()}>
                  {query.isFetchingNextPage ? '加载中…' : query.isFetchNextPageError ? '重试' : '加载更多'}
                </button>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}
