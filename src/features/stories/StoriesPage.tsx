import { useRef, useState, type FormEvent } from 'react'
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom'
import { ChevronLeft, ChevronRight, Heart, PenLine } from 'lucide-react'
import { Avatar, useAvatarVersions } from '../../app/Avatar'
import { useViewer } from '../../app/viewer'
import { rpc } from '../../lib/api'
import './stories.css'

type Story = {
  id: string
  title: string
  body: string
  published_at: string
  nickname: string
  short_id: string
  is_author: boolean
  like_count: number
  liked: boolean
}
type Cursor = { at: string; id: string }
type Feed = { rows: Story[]; next_cursor: Cursor | null }
type Draft = { title: string; body: string }

const dateTime = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit',
})
const storyId = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i
const showDate = (value: string) => dateTime.format(new Date(value))
const count = (value: string) => Array.from(value.trim()).length
const newStory = '/stories/new'

function readDraft(key: string): Draft {
  try {
    const saved: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (saved && typeof saved === 'object' && 'title' in saved && 'body' in saved
      && typeof saved.title === 'string' && typeof saved.body === 'string') {
      return { title: saved.title, body: saved.body }
    }
  } catch {
    // The editor also works in browsers that block session storage.
  }
  return { title: '', body: '' }
}

function saveDraft(key: string, draft?: Draft) {
  try {
    if (draft && (draft.title || draft.body)) sessionStorage.setItem(key, JSON.stringify(draft))
    else sessionStorage.removeItem(key)
  } catch {
    // The open editor retains the current text when session storage is unavailable.
  }
}

function listStories(limit: number, cursor?: Cursor | null) {
  return rpc<Feed>('list_stories', {
    p_limit: limit,
    p_cursor_at: cursor?.at ?? null,
    p_cursor_id: cursor?.id ?? null,
  })
}

function StoryRows({ rows, compact = false }: { rows: Story[]; compact?: boolean }) {
  const avatarVersions = useAvatarVersions(rows.map(story => story.short_id))
  return <ul className={compact ? 'story-list story-list-compact' : 'story-list'}>
    {rows.map(story => <li key={story.id}>
      <Link className={compact ? 'story-row' : 'story-row panel'} to={`/stories/${story.id}`}>
        {compact ? <h3>{story.title}</h3> : <h2>{story.title}</h2>}
        {!compact && <p>{story.body}</p>}
        <div className="story-meta muted">
          <Avatar className="story-avatar story-avatar-small" nickname={story.nickname}
            shortId={story.short_id} version={avatarVersions[story.short_id]} />
          <span>{story.nickname}</span>
          {!compact && <time dateTime={story.published_at}>{showDate(story.published_at)}</time>}
          <span className="story-likes" aria-label={`${story.like_count} 个赞`}><Heart size={15} aria-hidden="true" /> {story.like_count}</span>
        </div>
      </Link>
    </li>)}
  </ul>
}

export function StoriesPreview() {
  const { user } = useViewer()
  const feed = useQuery({
    queryKey: ['stories', 'preview', user?.id],
    queryFn: () => listStories(3),
  })
  return <section className="panel stories-preview" aria-labelledby="stories-preview-heading">
    <div className="story-heading">
      <h2 id="stories-preview-heading">吃瓜广场</h2>
      <Link to="/stories">全部故事 <ChevronRight size={16} aria-hidden="true" /></Link>
    </div>
    {feed.isPending && <p className="muted" role="status">正在加载故事…</p>}
    {feed.isError && <p className="muted" role="alert">故事加载失败。 <button type="button" onClick={() => void feed.refetch()}>重试</button></p>}
    {feed.isSuccess && (feed.data.rows.length
      ? <StoryRows rows={feed.data.rows} compact />
      : <p className="muted">广场还没有故事。</p>)}
  </section>
}

function StoryFeed() {
  const { user, loading } = useViewer()
  const feed = useInfiniteQuery({
    queryKey: ['stories', 'feed', user?.id],
    initialPageParam: null as Cursor | null,
    queryFn: ({ pageParam }) => listStories(20, pageParam),
    getNextPageParam: page => page.next_cursor,
  })
  const rows = feed.data?.pages.flatMap(page => page.rows) ?? []
  return <section className="stories-page" aria-labelledby="stories-heading">
    <div className="story-heading">
      <h1 className="page-title" id="stories-heading">吃瓜广场</h1>
      {!loading && <Link className="primary story-button" to={user ? newStory : '/login'} state={user ? undefined : { from: newStory }}>
        <PenLine size={17} aria-hidden="true" /> {user ? '发故事' : '登录发故事'}
      </Link>}
    </div>
    {feed.isPending && <p className="muted" role="status">正在加载故事…</p>}
    {feed.isError && <p className="notice" role="alert">
      故事加载失败。 <button type="button" onClick={() => void (feed.isFetchNextPageError ? feed.fetchNextPage() : feed.refetch())}>重试</button>
    </p>}
    {feed.isSuccess && !rows.length && <p className="notice">广场还没有故事。</p>}
    {!!rows.length && <StoryRows rows={rows} />}
    {feed.hasNextPage && !feed.isFetchNextPageError && <button className="story-button" type="button"
      disabled={feed.isFetching} onClick={() => void feed.fetchNextPage()}>
      {feed.isFetchingNextPage ? '正在加载…' : '加载更多'}
    </button>}
  </section>
}

function StoryBack() {
  return <Link className="story-back" to="/stories"><ChevronLeft size={20} aria-hidden="true" />吃瓜广场</Link>
}

function StoryCompose() {
  const { user, profile, loading } = useViewer()
  return <section className="stories-page">
    <StoryBack />
    <h1 className="page-title">写个故事</h1>
    {loading && <p className="muted" role="status">正在加载…</p>}
    {!loading && !user && <p className="notice"><Link to="/login" state={{ from: newStory }}>登录</Link>后即可发故事。</p>}
    {!loading && user && !profile && <p className="notice">完成个人资料后即可发故事。</p>}
    {user && profile && <StoryEditor key={user.id} userId={user.id} />}
  </section>
}

function StoryEditor({ userId }: { userId: string }) {
  const cache = useQueryClient()
  const navigate = useNavigate()
  const storageKey = `moyu:story-draft:${userId}`
  const [draft, setDraft] = useState(() => readDraft(storageKey))
  const { title, body } = draft
  const request = useRef<string | null>(null)
  const titleCount = count(title)
  const bodyCount = count(body)
  const valid = titleCount >= 2 && titleCount <= 40 && bodyCount >= 10 && bodyCount <= 3000
  const publish = useMutation({
    mutationFn: () => rpc<{ id: string; points: number }>('publish_story', {
      p_title: title.trim(), p_body: body.trim(), p_request_id: request.current ??= crypto.randomUUID(),
    }),
    onSuccess: () => {
      const saved = readDraft(storageKey)
      if (saved.title === title && saved.body === body) saveDraft(storageKey)
      void cache.invalidateQueries()
    },
  })

  function edit(field: keyof Draft, value: string) {
    const next = { ...draft, [field]: value }
    setDraft(next)
    saveDraft(storageKey, next)
    request.current = null
    publish.reset()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (valid && !publish.isPending) publish.mutate(undefined, {
      onSuccess: result => {
        void navigate(`/stories/${result.id}`, { replace: true, state: { points: result.points } })
      },
    })
  }

  return <form className="panel story-form" onSubmit={submit}>
    <p className="muted">请避免公开可识别个人身份的信息。</p>
    <label className="field">
      <span className="story-heading"><strong>标题</strong><span className="muted">{titleCount} / 40</span></span>
      <input value={title} required aria-describedby="story-title-hint" disabled={publish.isPending}
        onChange={event => edit('title', event.target.value)} />
      <small className="muted" id="story-title-hint">2–40 字</small>
    </label>
    <label className="field">
      <span className="story-heading"><strong>正文</strong><span className="muted">{bodyCount} / 3000</span></span>
      <textarea rows={10} value={body} required aria-describedby="story-body-hint" disabled={publish.isPending}
        onChange={event => edit('body', event.target.value)} />
      <small className="muted" id="story-body-hint">10–3000 字</small>
    </label>
    {publish.error && <p className="notice" role="alert">{publish.error.message}</p>}
    <button className="primary story-button" type="submit" disabled={!valid || publish.isPending}>
      {publish.isPending ? '发布中…' : '发布故事'}
    </button>
  </form>
}

function StoryActions({ story }: { story: Story }) {
  const { user, loading } = useViewer()
  const loginReturn = { from: `/stories/${story.id}` }
  const cache = useQueryClient()
  const navigate = useNavigate()
  const [mode, setMode] = useState<'delete' | 'report' | null>(null)
  const [reason, setReason] = useState('')
  const [reported, setReported] = useState(false)
  const request = useRef<{ liked: boolean; id: string } | null>(null)
  const like = useMutation({
    mutationFn: (liked: boolean) => {
      if (request.current?.liked !== liked) request.current = { liked, id: crypto.randomUUID() }
      return rpc<Story>('set_story_like', { p_id: story.id, p_liked: liked, p_request_id: request.current.id })
    },
    onSuccess: result => {
      request.current = null
      cache.setQueryData(['stories', 'detail', story.id, user?.id], result)
      void cache.invalidateQueries()
    },
    onError: () => { void cache.invalidateQueries({ queryKey: ['stories'] }) },
  })
  const remove = useMutation({
    mutationFn: () => rpc<void>('delete_story', { p_id: story.id }),
    onSuccess: () => {
      cache.setQueryData(['stories', 'detail', story.id, user?.id], null)
      void cache.invalidateQueries()
      void navigate('/stories', { replace: true })
    },
  })
  const report = useMutation({
    mutationFn: () => rpc<string>('report_content', { p_kind: 'story', p_target: story.id, p_reason: reason.trim() }),
    onSuccess: () => { setReported(true); setMode(null); setReason('') },
  })
  const likes = <><Heart size={19} fill={story.liked ? 'currentColor' : 'none'} aria-hidden="true" />{story.liked ? '已赞' : '点赞'} {story.like_count}</>

  return <>
    <footer className="story-actions">
      {story.is_author
        ? <span className="story-likes"><Heart size={19} aria-hidden="true" /> 收到 {story.like_count} 个赞</span>
        : user
          ? <button type="button" className="story-button story-like" aria-pressed={story.liked} disabled={like.isPending}
            onClick={() => like.mutate(!story.liked)}>{likes}</button>
          : loading
            ? <span className="story-likes"><Heart size={19} aria-hidden="true" /> {story.like_count} 个赞</span>
            : <Link to="/login" state={loginReturn} className="story-button story-like" aria-label={`登录后点赞，当前 ${story.like_count} 个赞`}>{likes}</Link>}
      {story.is_author && <button className="story-button" type="button" onClick={() => setMode('delete')}>删除</button>}
      {user && !story.is_author && !reported && <button className="story-button" type="button" onClick={() => setMode('report')}>举报</button>}
      {!loading && !user && <Link to="/login" state={loginReturn} className="story-button" aria-label="登录后举报">举报</Link>}
    </footer>
    {like.error && <p className="notice" role="alert">{like.error.message}</p>}
    {reported && <p className="notice" role="status">举报已提交。</p>}
    {mode === 'delete' && <section className="story-action-form" aria-label="确认删除">
      <p>删除后无法恢复，发帖及点赞获得的小鱼干将扣回。</p>
      {remove.error && <p className="notice" role="alert">{remove.error.message}</p>}
      <div className="story-actions">
        <button className="story-button" type="button" disabled={remove.isPending} onClick={() => setMode(null)}>取消</button>
        <button className="primary story-button" type="button" disabled={remove.isPending} onClick={() => remove.mutate()}>
          {remove.isPending ? '删除中…' : '确认删除'}
        </button>
      </div>
    </section>}
    {mode === 'report' && <form className="story-action-form" onSubmit={event => {
      event.preventDefault()
      if (reason.trim() && !report.isPending) report.mutate()
    }}>
      <label className="field"><strong>举报原因</strong>
        <textarea rows={3} maxLength={300} value={reason} required disabled={report.isPending}
          onChange={event => { report.reset(); setReason(event.target.value) }} />
      </label>
      {report.error && <p className="notice" role="alert">{report.error.message}</p>}
      <div className="story-actions">
        <button className="story-button" type="button" disabled={report.isPending} onClick={() => setMode(null)}>取消</button>
        <button className="primary story-button" type="submit" disabled={!reason.trim() || report.isPending}>
          {report.isPending ? '提交中…' : '提交举报'}
        </button>
      </div>
    </form>}
  </>
}

function StoryDetail() {
  const { id = '' } = useParams()
  const { user } = useViewer()
  const { state } = useLocation()
  const valid = storyId.test(id)
  const detail = useQuery({
    queryKey: ['stories', 'detail', id, user?.id],
    queryFn: () => rpc<Story | null>('get_story', { p_id: id }),
    enabled: valid,
  })
  const story = detail.isSuccess ? detail.data : null
  const avatarVersions = useAvatarVersions([story?.short_id])
  return <div className="stories-page">
    <StoryBack />
    {!valid || (detail.isSuccess && !story)
      ? <p className="notice">这篇故事已不可见。</p>
      : detail.isPending && <p className="muted" role="status">正在加载故事…</p>}
    {detail.isError && <p className="notice" role="alert">故事加载失败。 <button type="button" onClick={() => void detail.refetch()}>重试</button></p>}
    {story?.is_author && state?.points === 5 && <p className="notice" role="status">故事已发布，获得 5 个小鱼干。</p>}
    {story && <article className="panel story-detail">
      <h1>{story.title}</h1>
      <div className="story-author">
        <Avatar className="story-avatar" nickname={story.nickname}
          shortId={story.short_id} version={avatarVersions[story.short_id]} />
        <div>
          <strong>{story.nickname}</strong>
          <time className="muted" dateTime={story.published_at}>{showDate(story.published_at)}</time>
        </div>
      </div>
      <div className="story-body">{story.body}</div>
      <StoryActions key={`${story.id}:${user?.id ?? 'guest'}`} story={story} />
    </article>}
  </div>
}

export default function StoriesPage() {
  return <Routes>
    <Route index element={<StoryFeed />} />
    <Route path="new" element={<StoryCompose />} />
    <Route path=":id" element={<StoryDetail />} />
    <Route path="*" element={<div className="stories-page"><StoryBack /><p className="notice">这篇故事已不可见。</p></div>} />
  </Routes>
}
