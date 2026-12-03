import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Brush, Droplets, Fan, Sparkles, SprayCan, Volume2, VolumeX, Wind } from 'lucide-react'
import { useViewer } from '../../app/viewer'
import CarpetScene from './CarpetScene'
import { createCarpetTexture } from './carpet-stage'
import { applyStroke, createCarpet, isCarpetState, PATTERNS, progress, type CarpetState, type Point, type Tool } from './model'
import './carpet.css'

const tools = [
  { id: 'vacuum', name: '吸尘', hint: '吸走碎屑', icon: Wind },
  { id: 'foam', name: '喷泡', hint: '覆盖清洁泡沫', icon: SprayCan },
  { id: 'brush', name: '刷洗', hint: '刷开泡沫下的积垢', icon: Brush },
  { id: 'extract', name: '抽洗', hint: '吸走泡沫与脏水', icon: Droplets },
  { id: 'dry', name: '烘干', hint: '恢复蓬松绒面', icon: Fan },
] as const
type Archive = { version: 1; selected: string; carpets: Record<string, CarpetState>; completed: string[]; muted: boolean }
const ids = new Set(PATTERNS.map(item => item.id))
function fresh(): Archive {
  const first = PATTERNS[0].id
  return { version: 1, selected: first, carpets: { [first]: createCarpet(first) }, completed: [], muted: false }
}
function read(key: string): { archive: Archive; warning: string } {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return { archive: fresh(), warning: '' }
    const data = JSON.parse(raw)
    if (data?.version !== 1 || !ids.has(data.selected) || typeof data.muted !== 'boolean'
      || !data.carpets || typeof data.carpets !== 'object' || Array.isArray(data.carpets)
      || !Object.entries(data.carpets).every(([id, value]) => ids.has(id) && isCarpetState(value) && value.patternId === id)
      || !data.carpets[data.selected] || !Array.isArray(data.completed)
      || !data.completed.every((id: unknown) => typeof id === 'string' && ids.has(id))) throw new Error('Invalid archive')
    return { archive: data, warning: '' }
  } catch {
    return { archive: fresh(), warning: '未能读取本机进度，本次可以继续清洗。' }
  }
}

function Comparison({ carpet, before }: { carpet: CarpetState; before: boolean }) {
  const output = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const artwork = createCarpetTexture()
    artwork.paintState(before ? createCarpet(carpet.patternId) : carpet)
    output.current?.getContext('2d')?.drawImage(artwork.surface, 0, 0, 256, 312)
  }, [carpet, before])
  return <figure><canvas ref={output} width={256} height={312} aria-label={before ? '清洗前的地毯' : '清洗后的地毯'} /><figcaption>{before ? '清洗前' : '清洗后'}</figcaption></figure>
}

export default function CarpetPage() {
  const { user, loading } = useViewer()
  if (loading && !user) return <p role="status">正在打开清洗工坊…</p>
  return <Workshop key={user?.id ?? 'guest'} owner={user?.id ?? 'guest'} />
}

function Workshop({ owner }: { owner: string }) {
  const key = 'moyushuang:carpet:v1:' + owner
  const [saved, setSaved] = useState(() => read(key))
  const current = useRef(saved.archive)
  const changed = useRef(false)
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const [tool, setTool] = useState<Tool>('vacuum')
  const carpet = saved.archive.carpets[saved.archive.selected]
  const status = progress(carpet)
  const pattern = PATTERNS.find(item => item.id === carpet.patternId)!
  const selectedTool = tools.find(item => item.id === tool)!
  const suggested = status.debris < .98 ? '先吸走表面的碎屑，再喷泡沫。'
    : status.dirt < .98 ? '在有泡沫的区域刷洗，让图案显露出来。'
      : status.foam < .98 ? '用抽洗机吸走泡沫和脏水。'
        : '最后烘干，恢复地毯的颜色和蓬松。'

  function flush() {
    if (!changed.current) return
    try {
      localStorage.setItem(key, JSON.stringify(current.current))
      changed.current = false
      setSaved(previous => previous.warning ? { ...previous, warning: '' } : previous)
    } catch {
      setSaved(previous => ({ ...previous, warning: '本机存储暂时不可用，关闭页面可能丢失进度。' }))
    }
  }
  function update(next: Archive) {
    current.current = next
    changed.current = true
    setSaved(previous => ({ ...previous, archive: next }))
    clearTimeout(saveTimer.current)
    saveTimer.current = setTimeout(flush, 500)
  }
  useEffect(() => {
    const hide = () => { if (document.hidden) flush() }
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hide)
    return () => {
      clearTimeout(saveTimer.current)
      flush()
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hide)
    }
  }, [key])
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.target instanceof HTMLInputElement
        || event.target instanceof HTMLTextAreaElement || (event.target instanceof HTMLElement && event.target.isContentEditable)) return
      const index = Number(event.key) - 1
      if (index >= 0 && index < tools.length && Number.isInteger(index)) {
        event.preventDefault()
        setTool(tools[index].id)
      }
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])

  function stroke(from: Point, to: Point) {
    const active = current.current
    const before = active.carpets[active.selected]
    if (progress(before).complete) return
    const next = applyStroke(before, tool, from, to)
    if (next === before) return
    const complete = progress(next).complete
    update({ ...active, carpets: { ...active.carpets, [active.selected]: next },
      completed: complete && !active.completed.includes(active.selected) ? [...active.completed, active.selected] : active.completed })
  }
  function select(id: string) {
    const active = current.current
    update({ ...active, selected: id, carpets: { ...active.carpets, [id]: active.carpets[id] ?? createCarpet(id) } })
    setTool('vacuum')
  }
  function next() {
    const active = current.current
    const nextPattern = PATTERNS.find(item => !active.completed.includes(item.id))
      ?? PATTERNS[(PATTERNS.findIndex(item => item.id === active.selected) + 1) % PATTERNS.length]
    select(nextPattern.id)
  }

  return <section className="carpet-page">
    <header className="carpet-heading">
      <div><h1>地毯清洗</h1><p>慢慢洗，漂亮的图案就在下面。</p></div>
      <button type="button" className="carpet-sound" aria-label={saved.archive.muted ? '开启清洗音效' : '关闭清洗音效'}
        aria-pressed={!saved.archive.muted} onClick={() => update({ ...current.current, muted: !current.current.muted })}>
        {saved.archive.muted ? <VolumeX size={19} /> : <Volume2 size={19} />}
      </button>
    </header>
    {saved.warning && <p className="notice" role="status">{saved.warning}</p>}
    <div className="carpet-bench">
      <div className="carpet-job">
        <div><strong>{pattern.name}</strong><span>{status.complete ? '已焕新' : selectedTool.hint}</span></div>
        <div className="carpet-progress"><span aria-live="off">清洁度 {Math.floor(status.overall * 100)}%</span>
          <progress aria-label="地毯清洁度" max={100} value={status.overall * 100} /></div>
      </div>
      <CarpetScene carpet={carpet} tool={tool} muted={saved.archive.muted} onStroke={stroke} />
      <div className="carpet-tools" role="group" aria-label="清洗工具">
        {tools.map(({ id, name, hint, icon: Icon }, index) => <button type="button" key={id} aria-pressed={tool === id}
          aria-label={name} onClick={() => setTool(id)} title={hint}>
          <Icon size={23} /><span>{name}</span><kbd>{index + 1}</kbd>
        </button>)}
      </div>
    </div>
    <p className="carpet-guidance" role="status">{status.complete ? '洗好了。看看这块地毯原来的颜色。' : suggested}</p>
    {status.complete && <section className="carpet-finished" aria-label="清洗完成">
      <div className="carpet-finished-copy"><Sparkles size={22} /><h2>又一块地毯，焕然一新。</h2>
        <p>{pattern.description}</p><button type="button" className="primary" onClick={next}>清洗下一张</button>
        <button type="button" className="secondary" onClick={() => {
          const active = current.current
          update({ ...active, carpets: { ...active.carpets, [active.selected]: createCarpet(active.selected) } })
          setTool('vacuum')
        }}>再洗一次</button></div>
      <div className="carpet-comparison"><Comparison carpet={carpet} before /><Comparison carpet={carpet} before={false} /></div>
    </section>}
    <details className="carpet-collection">
      <summary>选择地毯 <span>已洗净 {saved.archive.completed.length} / {PATTERNS.length}</span></summary>
      <div className="carpet-patterns">{PATTERNS.map(item => <button type="button" key={item.id} aria-pressed={item.id === carpet.patternId}
        onClick={() => select(item.id)} style={{ '--pattern-color': item.palette[0] } as CSSProperties}>
        <span className="carpet-swatch" aria-hidden="true" /><strong>{item.name}</strong><small>{saved.archive.completed.includes(item.id) ? '已洗净' : '等待焕新'}</small>
      </button>)}</div>
    </details>
    <p className="carpet-save">清洗进度自动保存在当前浏览器，游客与登录账号分别存档。</p>
  </section>
}
