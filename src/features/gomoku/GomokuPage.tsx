import { useRef, useState, type KeyboardEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Flame, Grid2X2, Trophy } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useViewer } from '../../app/viewer'
import { rpc } from '../../lib/api'
import { center, emptyBoard, playPractice, size, winningLine, type Game } from './board'
import './gomoku.css'

const initial: Game = { id: null, board: emptyBoard(), status: 'idle', streak: 0, best: 0 }
const stars = new Set([48, 52, 56, 108, 112, 116, 168, 172, 176])
const columns = 'ABCDEFGHIJKLMNO'
const directions: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1],
}
type Action = { kind: 'start' } | { kind: 'move'; gameId: string; ply: number; cell: number }

function Board({ game, playable, onMove }: { game: Game; playable: boolean; onMove: (cell: number) => void }) {
  const [selected, setSelected] = useState(center)
  const buttons = useRef<Array<HTMLButtonElement | null>>([])
  const winner = game.status === 'win' ? 1 : game.status === 'loss' ? 2 : 0
  const line = winner ? game.board.flatMap((stone, cell) => stone === winner
    ? winningLine(game.board, cell, winner) : []) : []

  function navigate(event: KeyboardEvent<HTMLButtonElement>, cell: number) {
    const direction = directions[event.key]
    if (!direction) return
    event.preventDefault()
    const x = Math.max(0, Math.min(size - 1, cell % size + direction[0]))
    const y = Math.max(0, Math.min(size - 1, Math.floor(cell / size) + direction[1]))
    buttons.current[y * size + x]?.focus()
  }

  return <div className="gomoku-board-frame">
    <div className="gomoku-board" role="grid" aria-label="五子棋棋盘" aria-describedby="gomoku-help">
      {Array.from({ length: size }, (_, row) => <div key={row} className="gomoku-row" role="row">
        {Array.from({ length: size }, (_, col) => {
          const cell = row * size + col
          const stone = game.board[cell]
          const available = playable && stone === 0
          return <div key={cell} role="gridcell" className="gomoku-cell"
            data-row={row === 0 ? 'first' : row === size - 1 ? 'last' : undefined}
            data-col={col === 0 ? 'first' : col === size - 1 ? 'last' : undefined}>
            <button type="button" ref={element => { buttons.current[cell] = element }}
              aria-label={`${columns[col]}${row + 1}，${stone === 1 ? '黑子' : stone === 2 ? '白子' : '空位'}`}
              aria-disabled={!available} tabIndex={selected === cell ? 0 : -1}
              onFocus={() => setSelected(cell)} onKeyDown={event => navigate(event, cell)}
              onClick={() => { if (available) onMove(cell) }}>
              {!!stone && <span className="gomoku-stone" data-stone={stone} data-winning={line.includes(cell)} />}
              {!stone && stars.has(cell) && <span className="gomoku-star" />}
            </button>
          </div>
        })}
      </div>)}
    </div>
  </div>
}

export default function GomokuPage() {
  const viewer = useViewer()
  const [practiceOnly, setPracticeOnly] = useState(false)
  if (viewer.user && practiceOnly) return <>
    <p role="status">当前为本机练习，不计积分和排名。 <button className="secondary" onClick={() => setPracticeOnly(false)}>返回计分对局</button></p>
    <GomokuExperience key="offline" loading={false} memberPractice />
  </>
  return <GomokuExperience key={viewer.user?.id ?? 'guest'} userId={viewer.user?.id} loading={viewer.loading} onPractice={() => setPracticeOnly(true)} />
}

function GomokuExperience({ userId, loading, onPractice, memberPractice }: { userId?: string; loading: boolean; onPractice?: () => void; memberPractice?: boolean }) {
  const cache = useQueryClient()
  const [practice, setPractice] = useState(initial)
  const [error, setError] = useState('')
  const requestInFlight = useRef(false)
  const queryKey = ['gomoku-state', userId]
  const state = useQuery({
    queryKey, enabled: Boolean(userId),
    queryFn: () => rpc<Game>('gomoku_state'),
  })
  const game = (userId ? state.data : practice) ?? initial
  const mutation = useMutation({
    mutationFn: (action: Action) => action.kind === 'start'
      ? rpc<Game>('gomoku_start')
      : rpc<Game>('gomoku_move', { p_game: action.gameId, p_ply: action.ply, p_cell: action.cell }),
    onMutate: () => cache.cancelQueries({ queryKey }),
    onSuccess: (next, action) => {
      cache.setQueryData(queryKey, next)
      if (action.kind === 'move' && next.status === 'win') {
        void cache.invalidateQueries({ queryKey: ['rankings'] })
        void cache.invalidateQueries({ queryKey: ['profile-points', userId] })
        void cache.invalidateQueries({ queryKey: ['profile-history', userId] })
      }
    },
    onError: async (_failure, action) => {
      const refreshed = await state.refetch()
      const current = refreshed.data
      const applied = !refreshed.isError && (action.kind === 'start'
        ? current?.status === 'playing'
        : current?.id === action.gameId && current.board[action.cell] === 1)
      if (!applied) setError(action.kind === 'start' ? '开局失败，请重试。' : '落子未确认，请刷新棋局后继续。')
    },
    onSettled: () => { requestInFlight.current = false },
  })

  const busy = loading || (Boolean(userId) && (state.isPending || mutation.isPending))
  const unavailable = Boolean(userId) && state.isError
  const playable = !busy && !unavailable && !error && game.status === 'playing'
  const moves = game.board.reduce((count, stone) => count + Number(stone !== 0), 0)
  const title = busy ? (mutation.isPending ? '正在更新棋局…' : '正在载入棋局…')
    : unavailable ? '棋局暂时无法读取'
      : { idle: '准备好了吗？', playing: '轮到你落子', win: '你赢了！', loss: '白棋获胜', draw: '本局和棋' }[game.status]

  function send(action: Action) {
    if (requestInFlight.current) return
    requestInFlight.current = true
    setError('')
    mutation.mutate(action)
  }

  function start() {
    if (userId) send({ kind: 'start' })
    else setPractice(current => ({ ...current, status: 'playing', board: emptyBoard() }))
  }

  function move(cell: number) {
    if (!playable || game.board[cell] !== 0) return
    if (userId && game.id) send({ kind: 'move', gameId: game.id, ply: moves, cell })
    else if (!userId) setPractice(current => playPractice(current, cell))
  }

  async function refresh() {
    const result = await state.refetch()
    if (!result.isError) setError('')
  }

  return <div className="gomoku-page">
    <header className="gomoku-hero">
      <div className="gomoku-hero-icon"><Grid2X2 aria-hidden="true" size={25} /></div>
      <div><h1>五子棋</h1><p>执黑先行，率先连成五子即可获胜。</p></div>
      <Link className="gomoku-rank-link" to="/rankings?board=gomoku">
        <Trophy size={17} aria-hidden="true" /> <span>连胜榜</span> <ArrowUpRight size={15} aria-hidden="true" />
      </Link>
    </header>
    <div className="gomoku-layout">
      <aside className="gomoku-side" aria-label="棋局信息">
        <section className="gomoku-status">
          <span className="gomoku-mode">{loading ? '正在确认登录' : userId ? '计分对局' : memberPractice ? '本机练习' : '游客练习'}</span>
          <div role="status">
            <h2>{title}</h2>
            {!busy && !unavailable && game.status === 'win' && userId
              && <p className="gomoku-award">+5 个小鱼干</p>}
            {!busy && !unavailable && game.status === 'playing' && <p>已落 {moves} 子</p>}
          </div>
          {unavailable && <button className="primary" onClick={onPractice}>先玩本机练习</button>}
          {error && <p className="gomoku-error" role="alert">{error}</p>}
          {(unavailable || (error && game.status === 'playing')) &&
            <button className="secondary" disabled={busy || state.isFetching} onClick={() => void refresh()}>
              {state.isFetching ? '正在刷新…' : '刷新棋局'}
            </button>}
          {!unavailable && game.status !== 'playing' &&
            <button className="primary" disabled={busy} onClick={start}>
              {game.status === 'idle' ? '开始对局' : '再来一局'}
            </button>}
        </section>
        <section className="gomoku-record" aria-label="连胜记录">
          <div><Flame size={18} aria-hidden="true" /><span>当前连胜</span><strong>{busy || unavailable ? '—' : game.streak}</strong></div>
          <div><Trophy size={18} aria-hidden="true" /><span>最高连胜</span><strong>{busy || unavailable ? '—' : game.best}</strong></div>
        </section>
        {!loading && !userId && !memberPractice && <p className="gomoku-signin"><Link to="/login">登录</Link>后，每赢一局可获得 5 个小鱼干，连胜计入排行榜。</p>}
      </aside>
      <section className="gomoku-table" aria-label="对局">
        <header className="gomoku-table-header">
          <h2>对局棋盘</h2><span>15 × 15</span>
        </header>
        <div className="gomoku-players" aria-label="对局双方">
          <span><span className="gomoku-stone" data-stone="1" />你 · 黑棋</span>
          <span><span className="gomoku-stone" data-stone="2" />电脑 · 白棋</span>
        </div>
        <Board game={game} playable={playable} onMove={move} />
        <p id="gomoku-help" className="gomoku-help">用方向键在棋盘上移动，按回车或空格落子。</p>
      </section>
    </div>
  </div>
}
