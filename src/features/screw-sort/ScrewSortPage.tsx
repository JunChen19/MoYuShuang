import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Check, CircleHelp, RotateCcw, Wrench } from 'lucide-react'
import { useViewer } from '../../app/viewer'
import { rpc } from '../../lib/api'
import { colors, getScrews, isCovered, isPlatePresent, levels, removeScrew, startGame, trayCapacity, type Color } from './model'
import './screw-sort.css'

function screwColor(color: Color): CSSProperties {
  return { '--ss-light': colors[color].light, '--ss-dark': colors[color].dark } as CSSProperties
}

function readLevel(key: string) {
  try {
    const index = Number(localStorage.getItem(key))
    return Number.isInteger(index) && index >= 0 && index < levels.length ? index : 0
  } catch {
    return 0
  }
}

const guestStorageKey = 'moyushuang:screw-sort:guest'
const progressKey = (userId: string) => ['screw-sort', userId]
type Progress = { completed: number }
type Settlement = Progress & { awarded: number }

function Workshop({ member }: { member?: { id: string; completed: number } }) {
  const cache = useQueryClient()
  const [levelIndex, setLevelIndex] = useState(() => member ? Math.min(member.completed, levels.length - 1) : readLevel(guestStorageKey))
  const [round, setRound] = useState(() => ({ game: startGame(levels[levelIndex]), moves: [] as string[] }))
  const [campaignComplete, setCampaignComplete] = useState(() => member?.completed === levels.length)
  const { game, moves } = round
  const settlement = useMutation({
    mutationFn: ({ level, moves }: { level: number; moves: string[] }) =>
      rpc<Settlement>('screw_sort_complete_v3', { p_level: level, p_moves: moves }),
    onSuccess: data => {
      if (member) cache.setQueryData(progressKey(member.id), data)
      if (member && data.awarded > 0) {
        void cache.invalidateQueries({ queryKey: ['rankings'] })
        void cache.invalidateQueries({ queryKey: ['profile-points', member.id] })
        void cache.invalidateQueries({ queryKey: ['profile-history', member.id] })
      }
    },
  })
  const { data: receipt, isPending: settling, isError: settlementFailed, mutate: settle, reset: resetSettlement } = settlement
  const board = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)
  const level = levels[levelIndex]
  const total = getScrews(level).length
  const removed = total - game.remaining.length

  useLayoutEffect(() => {
    if (!restoreFocus.current) return
    const target = board.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')
    if (!target) return
    restoreFocus.current = false
    target.focus()
  }, [game, settling, settlementFailed, receipt])

  function openLevel(index: number, keyboard: boolean) {
    restoreFocus.current = keyboard
    setLevelIndex(index)
    setRound({ game: startGame(levels[index]), moves: [] })
    setCampaignComplete(false)
    resetSettlement()
    if (member) return
    try {
      localStorage.setItem(guestStorageKey, String(index))
    } catch {
      // The game remains available when the browser restricts storage.
    }
  }

  function playScrew(id: string, keyboard: boolean) {
    const next = removeScrew(level, game, id)
    if (next === game) return
    const nextMoves = [...moves, id]
    restoreFocus.current = keyboard
    setRound({ game: next, moves: nextMoves })
    if (member && next.status === 'won') settle({ level: levelIndex + 1, moves: nextMoves })
  }

  if (campaignComplete) return (
    <ScrewSortNotice heading="全部关卡已完成" message="每关首次通关的奖励已记入账号。"
      action="再玩一轮" onAction={() => openLevel(0, false)} />
  )

  const awaitingSettlement = Boolean(member && game.status === 'won' && !receipt)

  return (
    <section className="ss-workshop" aria-label="拧螺丝">
      <header className="ss-heading">
        <div className="ss-title"><span className="ss-title-icon"><Wrench size={19} aria-hidden="true" /></span><div><h1>拧螺丝</h1><p>第 {levelIndex + 1} 关 · {level.name}</p></div></div>
        <button type="button" className="ss-action" disabled={awaitingSettlement} onClick={() => openLevel(levelIndex, false)}><RotateCcw size={15} aria-hidden="true" />重开</button>
      </header>
      <div className="ss-progress"><label htmlFor="ss-progress">拆卸进度</label><progress id="ss-progress" value={removed} max={total} /><span>{removed} / {total}</span></div>

      <div className="ss-boxes" aria-label="分类盒">
        {game.boxes.map((box, index) => (
          <div className={box ? 'ss-box' : 'ss-box ss-box-done'} key={index} style={box ? screwColor(box.color) : undefined}>
            <span className="ss-box-title">{box ? colors[box.color].name : '已装满'}<span>{box ? `${box.count}/3` : <Check size={14} aria-hidden="true" />}</span></span>
            <div className="ss-box-holes">{Array.from({ length: 3 }, (_, slot) => <span className={box && slot < box.count ? 'ss-hole ss-filled' : 'ss-hole'} key={slot} aria-hidden="true" />)}</div>
          </div>
        ))}
      </div>

      <div className="ss-board" key={levelIndex} ref={board} aria-label="拆卸台">
        {level.plates.map((plate, index) => {
          const present = isPlatePresent(game, plate)
          return <div key={index} className={present ? 'ss-plate' : 'ss-plate ss-plate-removed'} aria-hidden={!present || undefined} data-finish={plate.finish} style={{
            left: `${plate.x}%`, top: `${plate.y}%`, width: `${plate.w}%`, height: `${plate.h}%`,
            '--ss-angle': `${plate.angle}deg`,
            '--ss-plastic-face': plate.tint,
            '--ss-outline': `polygon(${plate.shape.map(([x, y]) => `${x}% ${y}%`).join(', ')})`,
          } as CSSProperties}>
            <span className="ss-plate-face" aria-hidden="true" />
            {plate.screws.map(screw => {
              const attached = game.remaining.includes(screw.id)
              const covered = attached && isCovered(level, game, screw)
              const position = { left: `${50 + screw.x / plate.w * 100}%`, top: `${50 + screw.y / plate.h * 100}%` }
              return attached ? <button
                type="button"
                key={screw.id}
                data-screw={screw.id}
                className="ss-screw"
                aria-label={`${colors[screw.color].name}螺丝${covered ? '（被遮挡）' : ''}`}
                hidden={covered}
                disabled={covered || game.status !== 'playing'}
                onClick={event => playScrew(screw.id, event.detail === 0)}
                style={{ ...position, ...screwColor(screw.color) }}
              /> : <span className="ss-empty-screw" key={screw.id} style={position} aria-hidden="true" />
            })}
          </div>
        })}
        {game.status !== 'playing' && <div className="ss-overlay">
          <div className="ss-result" role="status">
            <h2>{game.status === 'won' ? '拆卸完成' : '暂存位已满'}</h2>
            {awaitingSettlement ? <>
              <p>{settlementFailed ? '保存通关进度失败，请重试。' : '正在保存通关进度…'}</p>
              {settlementFailed && <button type="button" className="ss-action ss-primary" onClick={event => {
                restoreFocus.current = event.detail === 0
                settle({ level: levelIndex + 1, moves })
              }}>重试保存</button>}
            </> : <>
              <p>{game.status === 'lost' ? '优先拆能装盒的螺丝，给其他颜色留出空间。' : levelIndex === levels.length - 1 ? '全部关卡已完成。' : '所有螺丝均已归位。'}</p>
              {receipt && receipt.awarded > 0 && <p className="ss-reward">+{receipt.awarded} 小鱼干</p>}
              <button type="button" className="ss-action ss-primary" onClick={event => openLevel(game.status === 'lost' ? levelIndex : (levelIndex + 1) % levels.length, event.detail === 0)}>
                {game.status === 'lost' ? '重试本关' : levelIndex === levels.length - 1 ? '再玩一轮' : '下一关'}<ArrowRight size={16} aria-hidden="true" />
              </button>
            </>}
          </div>
        </div>}
      </div>

      <div className="ss-tray" data-full={game.tray.length >= trayCapacity}>
        <div><span>暂存位</span><strong aria-live="polite">{game.tray.length} / {trayCapacity}</strong></div>
        <div className="ss-tray-holes">
          {Array.from({ length: trayCapacity }, (_, index) => {
            const color = game.tray[index]
            return <span key={index} className={color ? 'ss-hole ss-filled' : 'ss-hole'} style={color ? screwColor(color) : undefined} aria-label={color ? colors[color].name : '空位'} />
          })}
        </div>
      </div>
      <details className="ss-help">
        <summary><CircleHelp size={15} aria-hidden="true" />玩法说明</summary>
        <p>点击露出的螺丝。同时开放三个分类盒。能配对的螺丝直接装盒，每盒装满三颗就会换盒。其他颜色先放进暂存位，匹配的盒子出现后会自动归位。拆完一块板上的螺丝，板就会掉落。第五个暂存位被占用时，本关结束。</p>
        <p>{member ? '每关首次通关可获得 3 个小鱼干。' : '登录后可按账号保存通关进度，并领取首次通关奖励。'}</p>
      </details>
    </section>
  )
}

function ScrewSortNotice({ heading, message, action, onAction }: { heading: string; message: string; action?: string; onAction?: () => void }) {
  return <section className="ss-workshop ss-notice" aria-label="拧螺丝">
    <div className="ss-result" role="status">
      <h1>{heading}</h1>
      <p>{message}</p>
      {action && <button type="button" className="ss-action ss-primary" onClick={onAction}>{action}</button>}
    </div>
  </section>
}

function MemberWorkshop({ userId }: { userId: string }) {
  const progress = useQuery({
    queryKey: progressKey(userId),
    queryFn: () => rpc<Progress>('screw_sort_state'),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
  })
  if (progress.isError) return <ScrewSortNotice heading="拧螺丝" message="读取账号进度失败。" action="重试读取" onAction={() => void progress.refetch()} />
  if (progress.isPending || (progress.isFetching && !progress.isFetchedAfterMount)) {
    return <ScrewSortNotice heading="拧螺丝" message="正在读取账号进度…" />
  }
  return <Workshop member={{ id: userId, completed: progress.data.completed }} />
}

export function ScrewSortPage() {
  const { user, loading } = useViewer()
  if (loading) return <ScrewSortNotice heading="拧螺丝" message="正在读取登录状态…" />
  return user ? <MemberWorkshop key={user.id} userId={user.id} /> : <Workshop key="guest" />
}
