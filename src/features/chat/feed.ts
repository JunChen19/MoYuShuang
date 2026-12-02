import { useEffect, useRef, useState } from 'react'
import { db, rpc } from '../../lib/api'

export const STICKERS = {
  received: { label: '收到', src: `${import.meta.env.BASE_URL}stickers/received.svg` },
  refill: { label: '续杯', src: `${import.meta.env.BASE_URL}stickers/refill.svg` },
  melon: { label: '吃瓜', src: `${import.meta.env.BASE_URL}stickers/melon.svg` },
  nap: { label: '再眯会儿', src: `${import.meta.env.BASE_URL}stickers/nap.svg` },
  game_on: { label: '上号', src: `${import.meta.env.BASE_URL}stickers/game-on.svg` },
  cheer: { label: '加油', src: `${import.meta.env.BASE_URL}stickers/cheer.svg` },
  slacking: { label: '摸鱼', src: `${import.meta.env.BASE_URL}stickers/slacking.svg` },
  clock_out: { label: '下班啦', src: `${import.meta.env.BASE_URL}stickers/clock-out.svg` },
}
export type StickerId = keyof typeof STICKERS

export type Message = {
  id: string
  sequence: number
  kind: 'text' | 'sticker'
  body: string | null
  sticker_id: StickerId | null
  nickname: string
  short_id: string
  created_at: string
}

type Page = { messages: Message[]; revision: number; more: boolean }
type Delta = { id: string; sequence: number; message: Message | null }
type Sync = { changes: Delta[]; revision: number; more: boolean }

export const loadChatPage = (before?: number, limit = 50) =>
  rpc<Page>('chat_page', { p_before: before ?? null, p_limit: limit })

type Feed = { messages: Message[]; ready: boolean; more: boolean; loadingOlder: boolean; error: string }
const initial: Feed = { messages: [], ready: false, more: false, loadingOlder: false, error: '' }
const ordered = (messages: Map<string, Message>) =>
  [...messages.values()].sort((left, right) => left.sequence - right.sequence)
let channelInstance = 0

export function useChatFeed() {
  const [feed, setFeed] = useState(initial)
  const [live, setLive] = useState(false)
  const actions = useRef({ refresh: () => {}, older: () => {} })

  useEffect(() => {
    const messages = new Map<string, Message>()
    let revision: number | undefined
    let floor: number | undefined
    let more = false
    let disposed = false
    let busy = false
    let dirty = false
    let olderQueued = false
    let connected = false

    const update = (patch: Partial<Feed>) => {
      if (!disposed) setFeed(current => ({ ...current, ...patch }))
    }

    async function refresh() {
      if (disposed) return
      if (busy) {
        dirty = true
        return
      }
      busy = true
      try {
        if (revision === undefined) {
          const page = await loadChatPage()
          revision = page.revision
          floor = page.messages[0]?.sequence
          more = page.more
          page.messages.forEach(message => messages.set(message.id, message))
          update({ messages: ordered(messages), more, ready: true, error: '' })
        }
        let chunk: Sync
        do {
          chunk = await rpc<Sync>('chat_sync', { p_after: revision })
          revision = chunk.revision
          chunk.changes.forEach(({ id, message, sequence }) => {
            if (!message) messages.delete(id)
            else if (more && floor !== undefined && sequence < floor) return
            else messages.set(id, message)
          })
          update(chunk.changes.length ? { messages: ordered(messages), error: '' } : { error: '' })
        } while (chunk.more && !disposed)
        if (!disposed) setLive(connected && navigator.onLine)
      } catch {
        update({ error: revision === undefined ? '消息加载失败' : '消息同步失败' })
        if (!disposed) setLive(false)
      } finally {
        busy = false
        if (olderQueued && !disposed) {
          olderQueued = false
          void older()
        } else if (dirty && !disposed) {
          dirty = false
          void refresh()
        }
      }
    }

    async function older() {
      if (disposed || !more || floor === undefined) return
      update({ loadingOlder: true })
      if (busy) {
        olderQueued = true
        return
      }
      busy = true
      try {
        const page = await loadChatPage(floor)
        page.messages.forEach(message => messages.set(message.id, message))
        floor = page.messages[0]?.sequence ?? floor
        more = page.more
        update({ messages: ordered(messages), more, error: '' })
      } catch {
        update({ error: '历史消息加载失败，请再次加载' })
      } finally {
        busy = false
        update({ loadingOlder: false })
        if (dirty && !disposed) {
          dirty = false
          void refresh()
        }
      }
    }

    actions.current = { refresh: () => void refresh(), older: () => void older() }
    // Each mount owns its channel while Supabase finishes unsubscribing the previous one.
    const channel = db.channel(`chat-public-changes-${++channelInstance}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_signal' }, () => void refresh())
      .subscribe(status => {
        connected = status === 'SUBSCRIBED'
        if (!disposed) {
          if (!connected) setLive(false)
          void refresh()
        }
      })
    const offline = () => { setLive(false) }
    const online = () => void refresh()
    const poll = window.setInterval(() => void refresh(), 8000)
    window.addEventListener('offline', offline)
    window.addEventListener('online', online)
    window.addEventListener('focus', online)
    void refresh()
    return () => {
      disposed = true
      window.clearInterval(poll)
      window.removeEventListener('offline', offline)
      window.removeEventListener('online', online)
      window.removeEventListener('focus', online)
      void db.removeChannel(channel)
    }
  }, [])

  return {
    ...feed,
    live,
    refresh: () => actions.current.refresh(),
    loadOlder: () => actions.current.older(),
  }
}
