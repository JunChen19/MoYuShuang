import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Avatar, useAvatarVersions } from '../../app/Avatar'
import { useViewer } from '../../app/viewer'
import { db, rpc, shanghaiDay } from '../../lib/api'
import { AvatarEditor } from './AvatarEditor'
import { FeedbackForm } from './FeedbackForm'
import './profile.css'

const categories = { checkin: '签到', story: '吃瓜', game: '游戏' } as const
type Category = keyof typeof categories
type Points = Record<Category | 'total', number>
type Profile = { nickname: string; short_id: string }
type History = {
  totals: Points
  rows: { id: number; category: Category; day: string; amount: number; reason: string; created_at: string }[]
  next_cursor: number | null
}
type GameClaim = {
  minutes: number
  status: 'pending' | 'approved' | 'rejected'
  decision_reason: string | null
  updated_at: string
}

const statuses = { pending: '待审核', approved: '已通过', rejected: '未通过' }
const clock = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Shanghai',
})
const segmenter = new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
const countCharacters = (name: string) => Array.from(segmenter.segment(name)).length

function PublicProfileCard({ profile, userId }: { profile: Profile; userId: string }) {
  const cache = useQueryClient()
  const { refresh } = useViewer()
  const avatarVersions = useAvatarVersions([profile.short_id])
  const [editingAvatar, setEditingAvatar] = useState(false)
  const [avatarSaved, setAvatarSaved] = useState(false)
  const avatarButton = useRef<HTMLButtonElement>(null)
  const restoreAvatarFocus = useRef(false)
  const [draft, setDraft] = useState<string | null>(null)
  const nickname = (draft ?? '').trim().normalize()
  const length = countCharacters(nickname)
  const feedback = /[\u0000-\u001f\u007f-\u009f\u00ad\u034f\u061c\u180e\u200b\u200c\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/.test(nickname)
    ? '昵称不能包含控制字符'
    : /管理员|审核员|官方|客服|系统|admin|moderator|official|support|system/i.test(nickname.normalize('NFKC'))
      ? '昵称不能使用官方保留称谓'
      : length > 16 || countCharacters(nickname.replace(/\s/g, '')) < 2
        ? '昵称须为 2–16 个可见字符'
        : ''
  const save = useMutation({
    mutationFn: (value: string) => rpc<Profile>('update_my_nickname', { p_nickname: value }),
    onSuccess: async (value) => {
      cache.setQueryData<{ profile: Profile; role: string }>(['viewer', userId], previous =>
        previous ? { ...previous, profile: value } : undefined,
      )
      setDraft(null)
      await refresh()
    },
  })

  useEffect(() => {
    if (editingAvatar || !restoreAvatarFocus.current) return
    restoreAvatarFocus.current = false
    avatarButton.current?.focus()
  }, [editingAvatar])

  function closeAvatarEditor() {
    restoreAvatarFocus.current = true
    setEditingAvatar(false)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!feedback && !save.isPending) save.mutate(nickname)
  }

  return <section className="panel profile-card" aria-label="公开资料">
    <div className="profile-card-head">
      <button ref={avatarButton} type="button" className="secondary profile-avatar-button" aria-expanded={editingAvatar}
        aria-controls={editingAvatar ? 'profile-avatar-editor' : undefined}
        disabled={draft !== null || editingAvatar} onClick={() => {
          setAvatarSaved(false)
          setEditingAvatar(true)
        }}>
        <span className="profile-avatar-photo">
          <Avatar className="avatar profile-avatar" nickname={profile.nickname} shortId={profile.short_id}
            version={avatarVersions[profile.short_id]} />
          <span className="profile-avatar-camera" aria-hidden="true"><Camera size={15} /></span>
        </span>
        更换头像
      </button>
      <div className="profile-identity">
        <strong>{profile.nickname}</strong>
        <small>公开短号 #{profile.short_id}</small>
        {draft === null && !editingAvatar && <button type="button" className="secondary profile-nickname-button" onClick={() => {
          setAvatarSaved(false)
          save.reset()
          setDraft(profile.nickname)
        }}>修改昵称</button>}
      </div>
    </div>
    {editingAvatar && <AvatarEditor shortId={profile.short_id} onClose={closeAvatarEditor} onSaved={() => {
      closeAvatarEditor()
      setAvatarSaved(true)
    }} />}
    {avatarSaved && <small className="profile-avatar-status" role="status">头像已更新。</small>}
    {draft !== null && <form className="profile-edit" onSubmit={submit}>
      <label className="field" htmlFor="profile-nickname">
        <span className="profile-row">修改昵称 <small>{length} / 16</small></span>
        <input autoFocus id="profile-nickname" autoComplete="off" value={draft}
          maxLength={512} disabled={save.isPending} aria-invalid={!!feedback || save.isError}
          aria-describedby="profile-nickname-help" onChange={event => {
            save.reset()
            setDraft(event.target.value)
          }} />
      </label>
      <small id="profile-nickname-help" className={feedback ? 'profile-validation' : 'muted'}>
        {feedback || '昵称将在公屏、吃瓜广场和榜单公开显示。'}
      </small>
      {save.isError && <p className="notice" role="alert">{save.error.message}</p>}
      <div className="profile-actions">
        <button className="secondary" type="button" disabled={save.isPending} onClick={() => setDraft(null)}>取消</button>
        <button className="primary" type="submit" disabled={!!feedback || save.isPending}>
          {save.isPending ? '保存中…' : '保存昵称'}
        </button>
      </div>
    </form>}
  </section>
}

function MemberProfile({ userId, profile, role }: { userId: string; profile: Profile; role: string }) {
  const today = shanghaiDay()
  const [date, setDate] = useState('')
  const day = date || today
  const summary = useQuery({
    queryKey: ['profile-points', userId],
    queryFn: () => rpc<Points>('my_points_summary'),
  })
  const ranking = useQuery({
    queryKey: ['rankings', 'profile', userId],
    queryFn: () => rpc<{ mine: { rank: number } | null }>('get_rankings', { p_board: 'total', p_limit: 1 }),
  })
  const history = useInfiniteQuery({
    queryKey: ['profile-history', userId, day],
    initialPageParam: null as number | null,
    queryFn: ({ pageParam }) => rpc<History>('my_points_history', { p_day: day, p_cursor: pageParam }),
    getNextPageParam: last => last.next_cursor ?? undefined,
  })
  const game = useQuery({
    queryKey: ['profile-game', userId, day],
    queryFn: async ({ signal }) => {
      const { data, error } = await db.from('game_claims').select('minutes,status,decision_reason,updated_at')
        .eq('user_id', userId).eq('usage_day', day).abortSignal(signal).maybeSingle()
      if (error) throw new Error(error.message)
      return data as GameClaim | null
    },
  })
  const signOut = useMutation({
    mutationFn: async () => {
      const { error } = await db.auth.signOut({ scope: 'local' })
      if (error) throw new Error(error.message)
    },
  })
  const first = history.data?.pages[0]
  const rows = history.data?.pages.flatMap(page => page.rows) ?? []
  const claim = game.data

  return <>
    <header className="profile-title profile-row">
      <h1>个人专区</h1>
      {summary.data && <strong>累计 {summary.data.total} 个小鱼干</strong>}
    </header>
    <PublicProfileCard profile={profile} userId={userId} />
    <div className="profile-row profile-ranking">
      {summary.isPending && <small>正在加载累计小鱼干…</small>}
      {summary.isError && <small role="alert">累计小鱼干加载失败</small>}
      {summary.data && <small>签到 {summary.data.checkin} · 吃瓜 {summary.data.story} · 游戏 {summary.data.game}</small>}
      <Link to="/rankings">
        {ranking.data?.mine
          ? `全站第 ${ranking.data.mine.rank} 名`
          : ranking.data ? '尚未上榜' : '查看小鱼干总榜'}
      </Link>
    </div>
    <section className="profile-sources" aria-labelledby="profile-sources-heading">
      <header className="profile-row">
        <h2 id="profile-sources-heading">{day === today ? '今日小鱼干' : '当日小鱼干'}</h2>
        <input type="date" aria-label="小鱼干记录日期" value={day} max={today}
          onChange={event => {
            const value = event.target.value
            if (!value || (/^\d{4}-\d{2}-\d{2}$/.test(value) && value <= today)) setDate(value)
          }} />
      </header>
      {history.isPending && <p className="muted" role="status">正在加载小鱼干记录…</p>}
      {history.isError && <p role="alert" className="notice">小鱼干记录加载失败。 <button type="button" onClick={() => void history.refetch()}>重试</button></p>}
      {first && <dl className="profile-scores">
        {(Object.keys(categories) as Category[]).map(category => <div key={category}>
          <dt>{categories[category]}</dt>
          <dd>{first.totals[category]}</dd>
        </div>)}
      </dl>}
    </section>
    <section className="panel profile-activity" aria-labelledby="profile-activity-heading">
      <h2 id="profile-activity-heading">{day === today ? '今日动态' : '当日动态'}</h2>
      {history.isSuccess && game.isSuccess && rows.length === 0 && !claim && <p className="muted">这一天还没有小鱼干记录。</p>}
      {rows.length > 0 && <ul className="profile-ledger">
        {rows.map(row => <li key={row.id}>
          <time dateTime={row.created_at}>{clock.format(new Date(row.created_at))}</time>
          <span>{row.reason || categories[row.category]}</span>
          <strong>{row.amount > 0 ? '+' : ''}{row.amount} 个小鱼干</strong>
        </li>)}
      </ul>}
      {history.hasNextPage && <button className="secondary" type="button" disabled={history.isFetching}
        onClick={() => void history.fetchNextPage()}>{history.isFetchingNextPage ? '加载中…' : '加载更多'}</button>}
      {game.isPending && <p className="muted" role="status">正在查询游戏申报…</p>}
      {game.isError && <p role="alert" className="notice">游戏申报加载失败。 <button type="button" onClick={() => void game.refetch()}>重试</button></p>}
      {claim && <div className="profile-claim">
        <time dateTime={claim.updated_at}>{clock.format(new Date(claim.updated_at))}</time>
        <div>
          <Link to={`/game-time?day=${day}`}>游戏时长 {claim.minutes} 分钟</Link>
          {claim.status === 'pending' && <small>通过后获得 {2 * Math.ceil(claim.minutes / 60)} 个小鱼干</small>}
          {claim.decision_reason && <small>{claim.decision_reason}</small>}
        </div>
        <span className="profile-status" data-status={claim.status}>
          {claim.status === 'rejected' && day !== today ? '已驳回' : statuses[claim.status]}
        </span>
      </div>}
    </section>
    <FeedbackForm />
    <div className="profile-actions profile-account-actions">
      {['moderator', 'admin'].includes(role) && <Link className="secondary" to="/admin">管理看台</Link>}
      <button className="secondary" type="button" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        {signOut.isPending ? '退出中…' : '退出登录'}
      </button>
    </div>
    {signOut.isError && <p role="alert" className="notice">退出登录失败，请重试。</p>}
  </>
}

export default function ProfilePage() {
  const { user, profile, role, loading } = useViewer()
  const location = useLocation()

  return <section className="profile-page">
    {loading ? <p role="status" className="muted">正在加载个人专区…</p>
      : !user ? <>
        <h1>个人专区</h1>
        <section className="panel profile-guest">
          <p>登录后可查看小鱼干、游戏申报和公开资料。</p>
          <Link className="primary" to="/login" state={{ from: location.pathname + location.search }}>登录 / 注册</Link>
        </section>
      </> : profile ? <MemberProfile key={user.id} userId={user.id} profile={profile} role={role} />
        : <p className="notice" role="alert">个人资料暂时无法读取。</p>}
  </section>
}
