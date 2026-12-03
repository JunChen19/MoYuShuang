import { useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Flag, MessageCircle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Avatar, useAvatarVersions } from '../../app/Avatar'
import { useViewer } from '../../app/viewer'
import { rpc } from '../../lib/api'
import { loadChatPage, STICKERS, useChatFeed, type Message, type StickerId } from './feed'
import './chat.css'

const DRAFT_KEY = 'moyushuang.chat.draft'
const loginState = { from: '/chat' }
const time = new Intl.DateTimeFormat('zh-CN', {
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Shanghai',
})
const stickers = Object.keys(STICKERS) as StickerId[]
const isSticker = (id: unknown): id is StickerId => stickers.includes(id as StickerId)
const errorText = (error: unknown, fallback: string) => error instanceof Error ? error.message : fallback
const hasText = (value: string) => /[^\s\u200b\u200c\u200d]/u.test(value)

type Draft = { text: string; sticker: StickerId | null; receipt?: { owner: string; request: string } }
const blank: Draft = { text: '', sticker: null }

function readDraft(): Draft {
  try {
    const saved = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null') as Partial<Draft> | null
    if (!saved || typeof saved.text !== 'string') return blank
    return {
      text: saved.text, sticker: isSticker(saved.sticker) ? saved.sticker : null,
      receipt: typeof saved.receipt?.owner === 'string' && typeof saved.receipt.request === 'string'
        ? saved.receipt : undefined,
    }
  } catch {
    return blank
  }
}

function saveDraft(draft: Draft) {
  try {
    if (draft.text || draft.sticker) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft))
    else localStorage.removeItem(DRAFT_KEY)
  } catch {
    // The in-memory draft is still usable with storage disabled.
  }
}

function Sticker({ id }: { id: StickerId }) {
  return <img className="chat-sticker" src={STICKERS[id].src} alt={STICKERS[id].label} />
}

function ChatMessage({ message, own, avatarVersion, onReport }: {
  message: Message; own: boolean; avatarVersion?: string; onReport?: () => void
}) {
  const color = (message.short_id.charCodeAt(message.short_id.length - 1) || 0) % 3
  return <li className={`chat-message${own ? ' chat-own' : ''}`}>
    <Avatar className={`chat-avatar chat-avatar-${color}`} nickname={message.nickname}
      shortId={message.short_id} version={avatarVersion} />
    <div className="chat-message-main">
      <div className="chat-message-head">
        <strong>{message.nickname}</strong>
        <time dateTime={message.created_at}>{time.format(new Date(message.created_at))}</time>
      </div>
      <div className="chat-bubble">{message.sticker_id ? <Sticker id={message.sticker_id} /> : message.body}</div>
    </div>
    {onReport && <button className="chat-report-icon" type="button" onClick={onReport}
      aria-label={`举报 ${message.nickname} 的消息`} title="举报"><Flag size={16} /></button>}
  </li>
}

function Report({ message, onClose, onDone }: { message: Message; onClose: () => void; onDone: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const working = useRef(false)

  useLayoutEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (working.current || !hasText(reason)) return
    working.current = true
    setSending(true)
    setError('')
    try {
      await rpc<string>('report_content', { p_kind: 'chat', p_target: message.id, p_reason: reason.trim() })
      onDone()
    } catch (failure) {
      setError(errorText(failure, '举报提交失败，请重试'))
      setSending(false)
    } finally {
      working.current = false
    }
  }

  return <dialog className="chat-report-dialog" ref={dialog} onCancel={event => {
    event.preventDefault()
    if (!working.current) onClose()
  }} aria-labelledby="chat-report-title">
    <form onSubmit={submit}>
      <h2 id="chat-report-title">举报消息</h2>
      <p className="muted">{message.nickname} 的消息</p>
      <label className="field">举报理由
        <textarea value={reason} onChange={event => setReason(event.target.value)} maxLength={500}
          rows={3} required disabled={sending} />
      </label>
      {error && <p role="alert">{error}</p>}
      <div className="chat-dialog-actions">
        <button type="button" className="secondary" disabled={sending} onClick={onClose}>取消</button>
        <button className="primary" disabled={sending || !hasText(reason)}>{sending ? '提交中…' : '提交举报'}</button>
      </div>
    </form>
  </dialog>
}

export default function ChatPage() {
  const { user, profile, loading } = useViewer()
  const feed = useChatFeed()
  const avatarVersions = useAvatarVersions(feed.messages.map(message => message.short_id), 30_000)
  const [draft, setDraft] = useState(readDraft)
  const [picker, setPicker] = useState(false)
  const [sending, setSending] = useState(false)
  const [sendError, setSendError] = useState('')
  const [reportId, setReportId] = useState<string | null>(null)
  const [reported, setReported] = useState('')
  const [newMessages, setNewMessages] = useState(0)
  const sendingRef = useRef(false)
  const viewport = useRef<HTMLDivElement>(null)
  const newest = useRef(0)
  const wasReady = useRef(false)
  const following = useRef(true)
  const historyAnchor = useRef<{ top: number; height: number } | null>(null)
  const report = feed.messages.find(message => message.id === reportId)
  const length = Array.from(draft.text).length
  const validDraft = !!draft.sticker || (hasText(draft.text) && length <= 500)

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element || !feed.ready) return
    const latest = feed.messages.at(-1)?.sequence ?? 0
    const arrived = feed.messages.filter(message => message.sequence > newest.current).length
    if (!wasReady.current || following.current) {
      element.scrollTop = element.scrollHeight
    } else if (historyAnchor.current && !feed.loadingOlder) {
      const { height, top } = historyAnchor.current
      element.scrollTop = top + element.scrollHeight - height
    }
    if (!wasReady.current || following.current) setNewMessages(0)
    else if (arrived) setNewMessages(count => count + arrived)
    if (!feed.loadingOlder) historyAnchor.current = null
    newest.current = Math.max(newest.current, latest)
    wasReady.current = true
  }, [feed.messages, feed.ready, feed.loadingOlder, picker])

  const atBottom = (element: HTMLDivElement) => element.scrollHeight - element.scrollTop - element.clientHeight < 34

  function scrollToLatest() {
    following.current = true
    if (viewport.current) viewport.current.scrollTop = viewport.current.scrollHeight
    setNewMessages(0)
  }

  function loadOlder() {
    const element = viewport.current
    if (!element) return
    following.current = false
    historyAnchor.current = { top: element.scrollTop, height: element.scrollHeight }
    feed.loadOlder()
  }

  function changeDraft(next: Draft) {
    setDraft(next)
    saveDraft(next)
    setSendError('')
  }

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!user || sendingRef.current || !validDraft) return
    sendingRef.current = true
    setSending(true)
    const request = draft.receipt?.owner === user.id ? draft.receipt.request : crypto.randomUUID()
    changeDraft({ ...draft, receipt: { owner: user.id, request } })
    try {
      await rpc('chat_send', {
        p_request_id: request, p_kind: draft.sticker ? 'sticker' : 'text',
        p_body: draft.sticker ? null : draft.text, p_sticker_id: draft.sticker,
      })
      changeDraft(draft.sticker ? { ...blank, text: draft.text } : blank)
      setPicker(false)
      scrollToLatest()
      feed.refresh()
    } catch (failure) {
      setSendError(errorText(failure, '消息发送失败，请重试'))
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  return <div className="chat-page">
    <Link to="/" className="chat-back"><ChevronLeft size={19} />摸鱼大厅</Link>
    <div className="section-head">
      <h1>公屏聊天</h1>
      <span className={`chat-connection${feed.live ? ' chat-live' : ''}`} role="status">
        {feed.live ? '已连接' : feed.ready || feed.error ? '正在重连' : '连接中'}
      </span>
    </div>
    <section className="chat-room" aria-label="公屏">
      <div className="chat-viewport" ref={viewport} tabIndex={0} aria-label="公屏消息" onScroll={event => {
        if (historyAnchor.current) return
        following.current = atBottom(event.currentTarget)
        if (following.current) setNewMessages(0)
      }}>
        {feed.more && <button className="chat-history secondary" onClick={loadOlder} disabled={feed.loadingOlder}>
          {feed.loadingOlder ? '正在加载…' : '加载更早消息'}
        </button>}
        {!feed.ready && !feed.error && <p className="chat-empty" role="status">正在加载消息…</p>}
        {feed.ready && !feed.more && !feed.messages.length && <p className="chat-empty">公屏还没有消息</p>}
        <ul className="chat-messages">
          {feed.messages.map(message => <ChatMessage key={message.id} message={message} avatarVersion={avatarVersions[message.short_id]}
            own={!!profile && message.short_id === profile.short_id}
            onReport={user && (!profile || message.short_id !== profile.short_id)
              ? () => { setReportId(message.id); setReported('') } : undefined} />)}
        </ul>
      </div>
      {newMessages > 0 && <button className="chat-new primary" type="button" onClick={scrollToLatest}>
        {newMessages} 条新消息
      </button>}
      {feed.error && <div className="chat-feedback" role="alert">{feed.error}
        <button type="button" className="secondary" onClick={feed.refresh}>重试同步</button></div>}
      {reported && <p className="chat-feedback" role="status">{reported}</p>}
      <form className="chat-composer" onSubmit={send}>
        {picker && <div className="chat-picker" id="chat-picker">
          <div className="chat-picker-head">
            <h2>内置表情包</h2>
            <button type="button" className="secondary" onClick={() => setPicker(false)}>关闭</button>
          </div>
          <div className="chat-sticker-options">
            {stickers.map(id => <button type="button" key={id} aria-pressed={draft.sticker === id}
              disabled={sending} onClick={() => {
                if (draft.sticker !== id) changeDraft({ text: draft.text, sticker: id })
              }}>
              <img src={STICKERS[id].src} alt="" />{STICKERS[id].label}
            </button>)}
          </div>
        </div>}
        <div className="chat-compose-row">
          <button className="secondary chat-picker-toggle" type="button" onClick={() => setPicker(open => !open)}
            aria-label="内置表情包" aria-expanded={picker} aria-controls={picker ? 'chat-picker' : undefined}
            disabled={sending}><span aria-hidden="true">🙂</span></button>
          {draft.sticker
            ? <div className="chat-selection"><img src={STICKERS[draft.sticker].src} alt="" />
              <span>{STICKERS[draft.sticker].label}</span>
              <button type="button" className="chat-remove" aria-label="取消选择表情包" disabled={sending}
                onClick={() => changeDraft({ text: draft.text, sticker: null })}>×</button></div>
            : <textarea aria-label="消息正文" rows={1} placeholder="说点什么…（Enter 发送，Shift+Enter 换行）" value={draft.text}
              disabled={sending} onChange={event => changeDraft({ text: event.target.value, sticker: null })}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
                event.preventDefault()
                event.currentTarget.form?.requestSubmit()
              }} />}
          {user || loading
            ? <button className="primary" disabled={loading || !validDraft || sending}>
              {sending ? '发送中…' : sendError ? '重试发送' : '发送'}</button>
            : <Link className="primary" to="/login" state={loginState}>登录后发送</Link>}
        </div>
        {sendError && <p className="chat-send-error" role="alert">{sendError}</p>}
        {!draft.sticker && length > 500 && <p className="chat-send-error" role="status">消息最多 500 字（当前 {length} 字）</p>}
      </form>
    </section>
    {report && user && <Report message={report} onClose={() => setReportId(null)} onDone={() => {
      setReportId(null)
      setReported('举报已受理')
    }} />}
  </div>
}

export function ChatPreview() {
  const preview = useQuery({
    queryKey: ['chat', 'preview'],
    queryFn: () => loadChatPage(undefined, 3),
    refetchInterval: 8000,
  })
  const messages = preview.data?.messages ?? []
  const avatarVersions = useAvatarVersions(messages.map(message => message.short_id), 30_000)
  return <section className="panel chat-preview" aria-label="公屏预览">
    <div className="chat-preview-head">
      <h2><MessageCircle size={20} />公屏聊天</h2>
      <Link to="/chat">进入公屏<ChevronRight size={17} /></Link>
    </div>
    {preview.isPending && <p className="muted" role="status">正在加载消息…</p>}
    {preview.isError && <p className="muted" role="status">公屏暂时无法加载</p>}
    {!preview.isError && preview.data && !messages.length && <p className="muted">公屏还没有消息</p>}
    {!preview.isError && <ul className="chat-messages">
      {messages.map(message => <ChatMessage key={message.id} message={message}
        avatarVersion={avatarVersions[message.short_id]} own={false} />)}
    </ul>}
  </section>
}
