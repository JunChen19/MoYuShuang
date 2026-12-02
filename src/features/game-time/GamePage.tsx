import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { useViewer } from '../../app/viewer'
import { db, rpc, shanghaiDay } from '../../lib/api'
import './game-time.css'

const bucket = 'game-evidence'
const mimeTypes = ['image/jpeg', 'image/png', 'image/webp']
const dateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', dateStyle: 'medium', timeStyle: 'short',
})

type GameClaim = {
  id: string
  minutes: number
  version: number
  status: 'pending' | 'approved' | 'rejected'
  evidence_paths: string[]
  decision_at: string | null
  decision_reason: string | null
  actor_kind: 'user' | 'system' | null
}
type Evidence = {
  file?: File
  path?: string
  url?: string
  upload?: 'sending' | 'uploaded' | 'failed'
  stored?: boolean
  uploadError?: string
}
type DurationDraft = { hours: string; minutes: string }
type Submission = {
  p_usage_day: string
  p_minutes: number
  p_paths: string[]
  p_request_id: string
  p_version: number | null
}

async function validateImage(file: File) {
  if (!mimeTypes.includes(file.type) || file.size === 0 || file.size > 5 * 1024 * 1024) {
    throw new Error('截图需为 JPEG、PNG 或 WebP，每张最多 5 MiB')
  }
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const startsWith = (signature: number[], offset = 0) => signature.every((value, i) => bytes[offset + i] === value)
  const valid = {
    'image/jpeg': startsWith([255, 216, 255]),
    'image/png': startsWith([137, 80, 78, 71, 13, 10, 26, 10]),
    'image/webp': startsWith([82, 73, 70, 70]) && startsWith([87, 69, 66, 80], 8),
  }[file.type]
  if (!valid) throw new Error('截图内容与所选文件格式不符')
  const image = await createImageBitmap(file).catch(() => { throw new Error('截图无法读取，请重新选择') })
  image.close()
}

function readDraft(key: string): DurationDraft | null {
  try {
    const draft = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (typeof draft?.hours === 'string' && typeof draft.minutes === 'string') return draft
  } catch {
    // The form still works when session storage is unavailable.
  }
  return null
}

function writeDraft(key: string, draft?: DurationDraft) {
  try {
    if (draft) sessionStorage.setItem(key, JSON.stringify(draft))
    else sessionStorage.removeItem(key)
  } catch {
    // The current tab keeps inputs in memory even if storage is unavailable.
  }
}

function EvidenceCard({ item, index, remove, retry }: {
  item: Evidence
  index: number
  remove?: () => void
  retry?: () => void
}) {
  const [url, setUrl] = useState(item.url)
  const [error, setError] = useState<string>()
  const [loading, setLoading] = useState(false)

  async function preview() {
    if (item.url) return
    setLoading(true)
    setError(undefined)
    try {
      const { data, error: storageError } = await db.storage.from(bucket).createSignedUrl(item.path!, 300)
      if (storageError) throw storageError
      setUrl(data.signedUrl)
    } catch {
      setError('截图无法读取，可能已过保留期限')
    } finally {
      setLoading(false)
    }
  }

  const label = `截图 ${index + 1}`
  return <li className="game-evidence-card">
    {url && <img src={url} alt={label} referrerPolicy="no-referrer" />}
    <div className="game-evidence-actions">
      <span>{label}</span>
      {url && <a href={url} target="_blank" rel="noopener noreferrer">查看大图</a>}
      {item.path && !item.file && <button type="button" onClick={() => void preview()} disabled={loading}>
        {loading ? '正在取得预览…' : url ? '刷新预览' : '查看截图'}
      </button>}
      {remove && <button type="button" onClick={remove} aria-label={`移除${label}`}>移除</button>}
    </div>
    {item.file && <div className="game-upload-status" aria-live="polite">
      <span data-state={item.upload}>{item.upload === 'sending' ? '上传校验中…'
        : item.upload === 'uploaded' ? '上传成功'
          : item.upload === 'failed' ? item.uploadError : '待上传'}</span>
      {item.upload === 'failed' && retry && <button type="button" onClick={retry}>重试{label}</button>}
    </div>}
    {error && <p role="alert" className="muted">{error}</p>}
  </li>
}

function ClaimStatus({ claim, today }: { claim: GameClaim; today: boolean }) {
  const review = useQuery({
    queryKey: ['game-auto-status', claim.id, claim.version],
    queryFn: () => rpc<{status: string | null}>('get_game_auto_review_status', {p_claim_id: claim.id}),
    enabled: claim.status === 'pending',
    refetchInterval: 30_000,
  })
  const status = claim.status === 'pending' ? (review.data?.status === 'manual' ? '待人工复核' : '待审核')
    : claim.status === 'approved' ? (claim.actor_kind === 'system' ? '系统自动通过' : '人工通过')
      : today ? '驳回待修改' : '已驳回'
  const score = claim.status === 'approved' ? 2 * Math.ceil(claim.minutes / 60) : 0
  return <section className="panel game-status">
    <div className="game-section-heading">
      <h2>{status}</h2>
      <span className="muted">第 {claim.version} 版</span>
    </div>
    <p>已申报 {claim.minutes} 分钟 · 已获得 {score} 个小鱼干</p>
    {claim.decision_at && <p className="muted">决定时间 {dateTime.format(new Date(claim.decision_at))}</p>}
    {claim.decision_reason && <p>{claim.decision_reason}</p>}
  </section>
}

function ClaimForm({ day, today, claim, userId }: { day: string; today: string; claim?: GameClaim; userId: string }) {
  const cache = useQueryClient()
  const draftKey = `game-duration:${userId}:${day}:${claim?.version ?? 0}`
  const [restored] = useState(() => readDraft(draftKey))
  const [hours, setHours] = useState(restored?.hours ?? (claim ? String(Math.floor(claim.minutes / 60)) : ''))
  const [minutes, setMinutes] = useState(restored?.minutes ?? (claim ? String(claim.minutes % 60) : ''))
  const [evidence, setEvidence] = useState<Evidence[]>(() => claim?.evidence_paths.map(path => ({ path })) ?? [])
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)
  const [editing, setEditing] = useState(!claim || !!restored)
  const localUrls = useRef(new Set<string>())
  const submission = useRef<Submission | null>(null)
  const total = Number(hours) * 60 + Number(minutes)
  const valid = /^\d*$/.test(hours) && /^\d*$/.test(minutes)
    && Number(minutes) < 60 && total >= 1 && total <= 1440
  const roundedHours = valid ? Math.ceil(total / 60) : 0
  const canEdit = day === today && claim?.status !== 'approved'
  const uploading = evidence.some(item => item.upload === 'sending')

  useEffect(() => {
    const urls = localUrls.current
    return () => urls.forEach(url => URL.revokeObjectURL(url))
  }, [])

  async function upload(item: Evidence): Promise<string | undefined> {
    const { file } = item
    if (!file || item.upload === 'uploaded') return item.path
    let { path, stored } = item
    const update = (next: Partial<Evidence>) => {
      setEvidence(items => items.map(current => current.url === item.url ? { ...current, ...next } : current))
    }
    update({ upload: 'sending', uploadError: undefined })
    try {
      if (!path) {
        [path] = await rpc<string[]>('prepare_game_upload', { p_files: [{ type: file.type, size: file.size }] })
      }
      if (!stored) {
        const { error } = await db.storage.from(bucket).upload(path, file, { contentType: file.type, upsert: false })
        // A previous attempt can store the object even if its response is lost.
        if (error && (!('statusCode' in error) || String(error.statusCode) !== '409')) throw error
        stored = true
      }
      const checked = await db.functions.invoke('verify-game-files', { body: { paths: [path] } })
      if (checked.error) throw new Error('校验失败，可以重试或重新选择截图')
      update({ path, stored, upload: 'uploaded' })
      return path
    } catch (error) {
      update({ path, stored, upload: 'failed', uploadError: error instanceof Error && error.message.startsWith('校验失败')
        ? error.message : '上传失败，请重试' })
      return undefined
    }
  }

  const save = useMutation({
    mutationFn: async () => {
      if (day !== shanghaiDay()) throw new Error('使用日期已变更，请填写今天的申报。')
      if (!submission.current) {
        const paths = await Promise.all(evidence.map(upload))
        if (!paths.every((path): path is string => !!path)) throw new Error('请重试上传失败的截图。')
        submission.current = {
          p_usage_day: day, p_minutes: total, p_paths: paths,
          p_request_id: crypto.randomUUID(), p_version: claim?.version ?? null,
        }
      }
      if (day !== shanghaiDay()) throw new Error('使用日期已变更，请填写今天的申报。')
      return rpc<GameClaim>('submit_game_claim', submission.current)
    },
    onSuccess: async result => {
      writeDraft(draftKey)
      cache.setQueryData(['game-claim', userId, day], result)
      await cache.invalidateQueries()
    },
  })

  function resetSubmission() {
    submission.current = null
    save.reset()
    setError('')
  }

  async function addFiles(files: File[]) {
    if (!files.length) return
    resetSubmission()
    if (evidence.length + files.length > 3) {
      setError('每份申报最多上传 3 张截图')
      return
    }
    setChecking(true)
    try {
      await Promise.all(files.map(validateImage))
      setEvidence(current => [...current, ...files.map(file => {
        const url = URL.createObjectURL(file)
        localUrls.current.add(url)
        return { file, url }
      })])
    } catch (err) {
      setError(err instanceof Error ? err.message : '截图无法读取')
    } finally {
      setChecking(false)
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || !evidence.length || uploading || checking || save.isPending) return
    save.mutate()
  }

  return <>
    {claim && <ClaimStatus claim={claim} today={day === today} />}
    {claim?.status === 'rejected' && <p className="muted">
      {canEdit ? '请在上海时间今天结束前修改这份申报。' : '历史申报可查阅。申报和修改仅限使用当天。'}
    </p>}
    {claim && !editing && canEdit && <button type="button" className="primary" onClick={() => setEditing(true)}>修改申报</button>}
    {!claim && !canEdit && <p className="notice">这一天没有申报。新申报只能填写今天的使用时长。</p>}
    {(!canEdit || !editing) && claim && <section className="game-section">
      <h2>屏幕时间截图</h2>
      <ul className="game-evidence">{claim.evidence_paths.map((path, index) => <EvidenceCard key={path} item={{ path }} index={index} />)}</ul>
    </section>}
    {canEdit && editing && <form className="game-section" onSubmit={submit}>
      <p className="muted">请在当天最后一次游玩后提交，多款游戏的时长合并填写。</p>
      <fieldset className="game-section game-form" disabled={save.isPending || checking}>
        <legend>当日游戏总时长</legend>
        <div className="game-duration">
          <label className="field"><input inputMode="numeric" type="number" min="0" max="24" step="1" placeholder="0"
            value={hours} onChange={event => {
              resetSubmission()
              setHours(event.target.value)
              writeDraft(draftKey, { hours: event.target.value, minutes })
            }} />小时</label>
          <label className="field"><input inputMode="numeric" type="number" min="0" max="59" step="1" placeholder="00"
            value={minutes} onChange={event => {
              resetSubmission()
              setMinutes(event.target.value)
              writeDraft(draftKey, { hours, minutes: event.target.value })
            }} />分钟</label>
        </div>
        {restored && !evidence.length && <p className="muted">已恢复时长草稿，请重新选择截图。</p>}
        <div className="game-section-heading"><h2>屏幕时间截图</h2><span className="muted">已选择 {evidence.length} 张</span></div>
        <p className="muted">请保留日期、游戏名称和对应时长，裁掉通知、帐号等个人信息。每张最多 5 MiB。</p>
        {!!evidence.length && <ul className="game-evidence">
          {evidence.map((item, index) => <EvidenceCard key={item.url ?? item.path} item={item} index={index}
            retry={() => { resetSubmission(); void upload(item) }} remove={item.upload === 'sending' ? undefined : () => {
            resetSubmission()
            if (item.url) {
              URL.revokeObjectURL(item.url)
              localUrls.current.delete(item.url)
            }
            setEvidence(current => current.filter((_, i) => i !== index))
          }} />)}
        </ul>}
        <label className="game-picker">从相册添加
          <input type="file" accept={mimeTypes.join(',')} multiple disabled={evidence.length >= 3} onChange={event => {
            const input = event.currentTarget
            void addFiles(Array.from(input.files ?? []))
            input.value = ''
          }} />
        </label>
        <div className="game-estimate">
          <div className="game-section-heading"><h2>预计获得</h2><strong>{roundedHours * 2} 个小鱼干</strong></div>
          <p>{valid ? `总计 ${total} 分钟，按 ${roundedHours} 小时计分。` : '请填写 1 至 1440 分钟。'}</p>
          <p className="muted">审核通过后计入游戏日榜和历史总榜。</p>
        </div>
        <p className="muted">截图仅向本人、有权限的审核人员及处理本次申报的后台开放。</p>
        {(error || save.error) && <p role="alert" className="notice">{error || save.error?.message}</p>}
        <button className="primary" type="submit" disabled={!valid || !evidence.length || uploading}>
          {checking ? '检查截图中…' : uploading ? '上传截图中…' : save.isPending ? '提交中…' : '提交审核'}
        </button>
      </fieldset>
    </form>}
  </>
}

export default function GamePage() {
  const { user, profile, loading } = useViewer()
  const [today, setToday] = useState(shanghaiDay)
  const [search] = useSearchParams()
  const selectedDay = search.get('day')
  const day = selectedDay && /^\d{4}-\d{2}-\d{2}$/.test(selectedDay)
    && new Date(selectedDay).toJSON()?.slice(0, 10) === selectedDay && selectedDay <= today ? selectedDay : today
  useEffect(() => {
    const updateDay = () => setToday(shanghaiDay())
    const timer = window.setInterval(updateDay, 1000)
    document.addEventListener('visibilitychange', updateDay)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', updateDay)
    }
  }, [])
  const claim = useQuery({
    queryKey: ['game-claim', user?.id, day],
    enabled: !!user && !!profile && !!day,
    refetchInterval: query => query.state.data?.status === 'pending' ? 20_000 : false,
    queryFn: async () => {
      const { data, error } = await db.from('game_claims')
        .select('id,minutes,version,status,evidence_paths,decision_at,decision_reason,actor_kind')
        .eq('user_id', user!.id).eq('usage_day', day).maybeSingle()
      if (error) throw new Error(error.message)
      return data as GameClaim | null
    },
  })

  return <div className="game-page">
    <Link className="game-back" to="/">‹ 返回大厅</Link>
    <h1 className="page-title">{day === today ? '申报游戏时长' : '游戏时长记录'}</h1>
    {loading && <p className="muted">正在加载…</p>}
    {!loading && !user && <p className="notice"><Link to="/login" state={{from: day === today ? '/game-time' : '/game-time?day=' + day}}>
      {day === today ? '登录后申报游戏时长' : '登录后查看历史申报'}
    </Link></p>}
    {!loading && user && !profile && <p className="notice">完成个人资料后即可申报游戏时长。</p>}
    {user && profile && <>
      <div className="panel game-date">
        <span>使用日期</span>
        <time dateTime={day}>{day === today ? '今天 · ' : ''}{day}</time>
      </div>
      {claim.isPending && <p className="muted">正在载入申报…</p>}
      {claim.isError && <p className="notice" role="alert">{claim.error.message} <button type="button" onClick={() => void claim.refetch()}>重新加载</button></p>}
      {claim.data !== undefined && <ClaimForm key={`${user.id}:${day}:${claim.data?.version}:${claim.data?.status}`}
        day={day} today={today} userId={user.id} claim={claim.data ?? undefined} />}
    </>}
  </div>
}
