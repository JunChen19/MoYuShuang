import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Anchor, ArrowDown, ArrowUpRight, Coins, Compass, Crosshair, Pause, Play, RotateCcw, Shield, Sparkles, Waves, Wrench, Zap } from 'lucide-react'
import { useViewer } from '../../app/viewer'
import Scene from './Scene'
import {
  EQUIPMENT, MAX_DEPTH, TICK_MS, chooseEvent, chooseRoute, chooseUpgrade, isRun, newRun, returnHome, step, useSkill,
  type Route, type Run, type Skill,
} from './engine'
import './deep-sea.css'

type Archive = { version: 1; revision: number; coins: number; deepest: number; run: Run }
type SaveState = { archive: Archive; notice: string }

function isArchive(value: unknown): value is Archive {
  if (typeof value !== 'object' || value === null) return false
  const slot = value as Partial<Archive>
  return slot.version === 1 && typeof slot.revision === 'number' && Number.isSafeInteger(slot.revision) && slot.revision >= 0
    && typeof slot.coins === 'number' && Number.isSafeInteger(slot.coins) && slot.coins >= 0
    && typeof slot.deepest === 'number' && Number.isInteger(slot.deepest) && slot.deepest >= 0 && slot.deepest <= MAX_DEPTH
    && isRun(slot.run)
}

function decodeArchive(raw: string | null): Archive | null {
  if (raw === null) return null
  const archive: unknown = JSON.parse(raw)
  if (!isArchive(archive)) throw new Error('Invalid deep sea archive')
  return archive
}

function firstArchive(): Archive {
  return { version: 1, revision: 0, coins: 0, deepest: 0, run: newRun() }
}

const saveFailed = '本机存档暂时不可用。本次仍可游玩，关闭或刷新页面会丢失未保存的进度。'

function loadArchive(key: string): SaveState {
  let raw
  try {
    raw = localStorage.getItem(key)
  } catch {
    return { archive: firstArchive(), notice: saveFailed }
  }
  try {
    return { archive: decodeArchive(raw) ?? firstArchive(), notice: '' }
  } catch {
    return { archive: firstArchive(), notice: '本机存档已损坏，已开启新远征。' }
  }
}

function useExpedition(owner: string) {
  const key = `moyushuang:deep-sea:v1:${owner}`
  const [saved, setSaved] = useState(() => loadArchive(key))
  const current = useRef(saved)
  const [paused, setPaused] = useState(false)

  const publish = useCallback((next: SaveState) => {
    current.current = next
    setSaved(next)
    if (next.archive.run.phase !== 'combat') setPaused(false)
  }, [])

  useEffect(() => {
    function sync(event: StorageEvent) {
      if (event.key !== key) return
      try {
        const stored = decodeArchive(localStorage.getItem(key))
        if (stored && stored.revision >= current.current.archive.revision) publish({ archive: stored, notice: '' })
      } catch {
        // Keep the active expedition available when storage becomes unreadable.
      }
    }

    try {
      if (localStorage.getItem(key) === null) {
        localStorage.setItem(key, JSON.stringify(current.current.archive))
        if (current.current.notice) publish({ ...current.current, notice: '' })
      }
    } catch {
      publish({ ...current.current, notice: saveFailed })
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [key, publish])

  const change = useCallback((transition: (run: Run) => Run, entering = false) => {
    const active = current.current.archive
    let stored: Archive | null = null
    try {
      stored = decodeArchive(localStorage.getItem(key))
    } catch {
      // A later successful write can save the in-memory expedition again.
    }
    if (stored && stored.revision > active.revision) {
      publish({ archive: stored, notice: '' })
      return
    }

    const nextRun = transition(active.run)
    if (nextRun === active.run) return
    const ended = active.run.phase !== 'ended' && nextRun.phase === 'ended'
    const archive: Archive = {
      ...active,
      revision: active.revision + 1,
      coins: active.coins + (ended ? nextRun.banked : 0),
      deepest: entering ? Math.max(active.deepest, active.run.depth) : active.deepest,
      run: nextRun,
    }

    let notice = ''
    try {
      localStorage.setItem(key, JSON.stringify(archive))
    } catch {
      notice = saveFailed
    }
    publish({ archive, notice })
  }, [key, publish])

  useEffect(() => {
    if (saved.archive.run.phase !== 'combat' || paused) return
    let timer: number | undefined
    function schedule() {
      window.clearInterval(timer)
      if (!document.hidden) timer = window.setInterval(() => change(step), TICK_MS)
    }
    schedule()
    document.addEventListener('visibilitychange', schedule)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', schedule)
    }
  }, [change, paused, saved.archive.run.phase])

  return { ...saved, change, paused, setPaused }
}

const routeStyles = {
  combat: { label: '遭遇', icon: Crosshair },
  repair: { label: '修整', icon: Wrench },
  treasure: { label: '打捞', icon: Coins },
  market: { label: '交易', icon: Anchor },
  boss: { label: '首领', icon: Crosshair },
} satisfies Record<Route['kind'], { label: string; icon: typeof Anchor }>

const skills = [
  { id: 'shield', label: '强化护盾', description: '吸收接下来的伤害', icon: Shield },
  { id: 'burst', label: '鱼雷齐射', description: '立即造成额外伤害', icon: Zap },
  { id: 'escape', label: '紧急脱离', description: '', icon: ArrowUpRight },
] satisfies { id: Skill; label: string; description: string; icon: typeof Anchor }[]

const results = {
  returned: { title: '安全返航', description: '本次货物已运回码头。' },
  lost: { title: '潜艇沉没', description: '本次未运回任何货物。' },
  cleared: { title: '征服深渊', description: '已通过全部 15 层，货物已运回码头。' },
}

function Vital({ label, health, maxHealth, shield, attack, enemy = false }: {
  label: string; health: number; maxHealth: number; shield: number; attack: number; enemy?: boolean
}) {
  return <div className="deepsea-vital" data-enemy={enemy}>
    <div className="deepsea-vital-heading"><strong>{label}</strong><span>耐久 {Math.max(0, health)} / {maxHealth}</span></div>
    <progress max={maxHealth} value={Math.max(0, health)} aria-label={`${label}耐久`} />
    <div className="deepsea-vital-values">
      <span><Shield size={14} aria-hidden="true" /> 护盾 {shield}</span>
      <span><Crosshair size={14} aria-hidden="true" /> 火力 {attack}</span>
    </div>
  </div>
}

function Option({ icon, title, detail, label, onClick, disabled }: {
  icon: ReactNode; title: string; detail: string; label?: string; onClick: () => void; disabled?: boolean
}) {
  return <button type="button" className="deepsea-option" onClick={onClick} disabled={disabled}>
    <span className="deepsea-option-icon">{icon}</span>
    <span className="deepsea-option-text"><strong>{title}</strong><small>{detail}</small></span>
    {label ? <span className="deepsea-option-tag">{label}</span> : <ArrowUpRight size={15} aria-hidden="true" />}
  </button>
}

export default function DeepSeaPage() {
  const { loading, user } = useViewer()
  if (loading && !user) return <p role="status">正在读取远征档案…</p>
  const owner = user?.id ?? 'guest'
  return <Expedition key={owner} owner={owner} />
}

function Expedition({ owner }: { owner: string }) {
  const { archive, notice, change, paused, setPaused } = useExpedition(owner)
  const { run } = archive
  const combat = run.phase === 'combat'
  const ended = run.phase === 'ended'
  const result = run.result ? results[run.result] : null
  const gear = run.equipment.map(id => EQUIPMENT.find(item => item.id === id)).filter(item => item !== undefined)
  const recentEvents = run.log.slice(-3).reverse()

  return <section className="deepsea" aria-labelledby="deepsea-title">
    <header className="deepsea-heading">
      <div className="deepsea-title-icon"><Anchor size={27} aria-hidden="true" /></div>
      <div className="deepsea-title">
        <h1 id="deepsea-title">深海打捞</h1>
        <p>下潜 15 层，选择合适的时机带着货物返航。</p>
      </div>
      <div className="deepsea-records" aria-label="远征档案">
        <div><Coins size={19} aria-hidden="true" /><span>累计带回金币<strong>{archive.coins}</strong></span></div>
        <div><ArrowDown size={19} aria-hidden="true" /><span>最深记录<strong>{archive.deepest > 0 ? `第 ${archive.deepest} 层` : '—'}</strong></span></div>
      </div>
    </header>
    {notice && <p className="deepsea-notice" role="status">{notice}</p>}
    <div className="deepsea-deck">
      <section className="deepsea-viewport" aria-label="潜艇视窗">
        <div className="deepsea-depth">
          <div><Waves size={18} aria-hidden="true" /><strong>第 {run.depth} 层</strong><span>/ {MAX_DEPTH}</span></div>
          <div className="deepsea-depth-track" aria-hidden="true">
            {Array.from({ length: MAX_DEPTH }, (_, index) => <i key={index} data-level={
              index + 1 === run.depth ? 'current' : index + 1 < run.depth ? 'passed' : 'ahead'
            } />)}
          </div>
        </div>
        <Scene floor={run.depth} combat={combat} enemyKind={run.enemy?.id} enemyName={run.enemy?.name}
          enemyHp={run.enemy?.hp} hp={run.player.hp} tick={run.tick} ended={ended || paused} />
        <div className="deepsea-instruments">
          <Vital label="打捞潜艇" health={run.player.hp} maxHealth={run.player.maxHp} shield={run.player.shield} attack={run.player.attack} />
          {combat && run.enemy
            ? <Vital label={run.enemy.name} health={run.enemy.hp} maxHealth={run.enemy.maxHp}
                shield={run.enemy.shield} attack={run.enemy.attack} enemy />
            : <div className="deepsea-cargo">
                <Coins size={20} aria-hidden="true" />
                <div><span>{ended ? '已带回金币' : '未结算货物'}</span><strong>{ended ? run.banked : run.salvage}</strong></div>
              </div>}
        </div>
        {gear.length > 0 && <div className="deepsea-equipment" aria-label="已装配装备">
          <Wrench size={15} aria-hidden="true" />
          {gear.map(item => <details key={item.id}><summary>{item.name}</summary><p>{item.description}</p></details>)}
        </div>}
      </section>

      <div className="deepsea-side">
        <section className="deepsea-orders" aria-label="远征操作">
          {run.phase === 'route' && <>
            <h2><Compass size={21} aria-hidden="true" />选择航线</h2>
            <p>选定航线后进入第 {run.depth} 层。</p>
            <div className="deepsea-options">
              {run.routes.map(route => {
                const { label, icon: Icon } = routeStyles[route.kind]
                return <Option key={route.id} icon={<Icon size={19} aria-hidden="true" />} title={route.name}
                  detail={route.description} label={label} onClick={() => change(active => chooseRoute(active, route.id), true)} />
              })}
            </div>
          </>}
          {combat && <>
            <div className="deepsea-combat-heading">
              <h2><Crosshair size={21} aria-hidden="true" />{paused ? '交战已暂停' : '自动交战中'}</h2>
              <button type="button" className="deepsea-pause" onClick={() => setPaused(active => !active)}>
                {paused ? <Play size={14} aria-hidden="true" /> : <Pause size={14} aria-hidden="true" />}
                {paused ? '继续' : '暂停'}
              </button>
            </div>
            <p>{paused ? '恢复交战后可使用技能。' : '潜艇每 0.6 秒交战一次。择机使用技能。'}</p>
            <div className="deepsea-options">
              {skills.map(({ id, label, description, icon: Icon }) => {
                const remaining = run.cooldowns[id]
                const blocked = id === 'escape' && run.depth % 5 === 0
                const cargoLost = Math.ceil(run.salvage / (run.equipment.includes('jet') ? 6 : 3))
                const escapeDetail = `遗失 ${cargoLost} 件货物，潜入下一层`
                const detail = blocked ? '首领战无法脱离' : id === 'escape' ? escapeDetail : description
                return <Option key={id} icon={<Icon size={19} aria-hidden="true" />} title={label} detail={detail}
                  label={blocked ? '禁用' : remaining > 0 ? `${(remaining * TICK_MS / 1000).toFixed(1)} 秒` : paused ? '暂停' : '可用'}
                  disabled={paused || remaining > 0 || blocked} onClick={() => change(active => useSkill(active, id))} />
              })}
            </div>
            <div className="deepsea-combat-cargo"><Coins size={16} aria-hidden="true" />未结算货物 <strong>{run.salvage}</strong></div>
          </>}
          {run.phase === 'reward' && <>
            <h2><Sparkles size={21} aria-hidden="true" />选择一件装备</h2>
            <p>装配后立即生效，随后继续下潜。</p>
            <div className="deepsea-options">
              {run.upgrades.map(upgrade => <Option key={upgrade.id} icon={<Wrench size={19} aria-hidden="true" />}
                title={upgrade.name} detail={upgrade.description} onClick={() => change(active => chooseUpgrade(active, upgrade.id))} />)}
            </div>
          </>}
          {run.phase === 'event' && run.event && <>
            <h2><Compass size={21} aria-hidden="true" />{run.event.name}</h2>
            <p>{run.event.description}</p>
            <div className="deepsea-options">
              {run.event.options.map(option => <Option key={option.id} icon={<ArrowUpRight size={19} aria-hidden="true" />}
                title={option.name} detail={option.description} label={option.cost > 0 ? `${option.cost} 件货物` : undefined}
                disabled={option.cost > run.salvage} onClick={() => change(active => chooseEvent(active, option.id))} />)}
            </div>
          </>}
          {ended && result && <>
            <h2><Anchor size={21} aria-hidden="true" />{result.title}</h2>
            <p>{result.description}</p>
            <div className="deepsea-result"><Coins size={20} aria-hidden="true" /><strong>{run.banked}</strong> 金币</div>
            <button className="deepsea-restart" type="button" onClick={() => change(active => active.phase === 'ended' ? newRun() : active)}>
              <RotateCcw size={17} aria-hidden="true" />开启新远征
            </button>
          </>}
          {!combat && !ended && <button className="deepsea-return" type="button" onClick={() => change(returnHome)}>
            <Anchor size={17} aria-hidden="true" />返航结算 <span>{run.salvage} 金币</span>
          </button>}
        </section>
        <section className="deepsea-log" aria-label="航行日志">
          <h2>航行日志</h2>
          {recentEvents.length > 0
            ? <ul>{recentEvents.map((entry, index) => <li key={`${entry}-${index}`}>{entry}</li>)}</ul>
            : <p>潜艇待命，选择一条航线开始下潜。</p>}
        </section>
      </div>
    </div>
    <p className="deepsea-save">进度和金币存于当前浏览器，游客与登录账号分别存档。切换标签页时暂停交战。</p>
  </section>
}
