import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { ArrowRight, Check, CircleHelp, RotateCcw, Wrench } from 'lucide-react'
import { useViewer } from '../../app/viewer'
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

function Workshop({ storageKey }: { storageKey: string }) {
  const [levelIndex, setLevelIndex] = useState(() => readLevel(storageKey))
  const [game, setGame] = useState(() => startGame(levels[levelIndex]))
  const board = useRef<HTMLDivElement>(null)
  const restoreFocus = useRef(false)
  const level = levels[levelIndex]
  const total = getScrews(level).length
  const removed = total - game.remaining.length

  useLayoutEffect(() => {
    if (!restoreFocus.current) return
    restoreFocus.current = false
    board.current?.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus()
  }, [game])

  function openLevel(index: number, keyboard: boolean) {
    restoreFocus.current = keyboard
    setLevelIndex(index)
    setGame(startGame(levels[index]))
    try {
      localStorage.setItem(storageKey, String(index))
    } catch {
      // The game remains available when the browser restricts storage.
    }
  }

  return (
    <section className="ss-workshop" aria-label="拧螺丝">
      <header className="ss-heading">
        <div className="ss-title"><span className="ss-title-icon"><Wrench size={19} aria-hidden="true" /></span><div><h1>拧螺丝</h1><p>第 {levelIndex + 1} 关 · {level.name}</p></div></div>
        <button type="button" className="ss-action" onClick={() => setGame(startGame(level))}><RotateCcw size={15} aria-hidden="true" />重开</button>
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
          return <div key={index} className={present ? 'ss-plate' : 'ss-plate ss-plate-removed'} aria-hidden={!present || undefined} style={{
            left: `${plate.x}%`, top: `${plate.y}%`, width: `${plate.w}%`, height: `${plate.h}%`,
            '--ss-angle': `${plate.angle}deg`, '--ss-tint': plate.tint,
          } as CSSProperties}>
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
                disabled={covered || game.status !== 'playing'}
                onClick={event => {
                  restoreFocus.current = event.detail === 0
                  setGame(previous => removeScrew(level, previous, screw.id))
                }}
                style={{ ...position, ...screwColor(screw.color) }}
              /> : <span className="ss-empty-screw" key={screw.id} style={position} aria-hidden="true" />
            })}
          </div>
        })}
        {game.status !== 'playing' && <div className="ss-overlay">
          <div className="ss-result" role="status">
            <h2>{game.status === 'won' ? '拆卸完成' : '暂存位已满'}</h2>
            <p>{game.status === 'lost' ? '优先拆能装盒的螺丝，给其他颜色留出空间。' : levelIndex === levels.length - 1 ? '全部关卡已完成。' : '所有螺丝均已归位。'}</p>
            <button type="button" className="ss-action ss-primary" onClick={event => openLevel(game.status === 'lost' ? levelIndex : (levelIndex + 1) % levels.length, event.detail === 0)}>
              {game.status === 'lost' ? '重试本关' : levelIndex === levels.length - 1 ? '再玩一轮' : '下一关'}<ArrowRight size={16} aria-hidden="true" />
            </button>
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
        <p>点击露出的螺丝。能配对的螺丝直接装盒，每盒装满三颗就会换盒。其他颜色先放进暂存位，匹配的盒子出现后会自动归位。拆完一块板上的螺丝，板就会掉落。第五个暂存位被占用时，本关结束。</p>
      </details>
    </section>
  )
}

export function ScrewSortPage() {
  const { user } = useViewer()
  const storageKey = `moyushuang:screw-sort:${user?.id ?? 'guest'}`
  return <Workshop key={storageKey} storageKey={storageKey} />
}
