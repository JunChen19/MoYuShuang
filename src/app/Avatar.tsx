import { useQueries } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { db, rpc } from '../lib/api'
import './avatar.css'

export const avatarBucket = 'avatars'
export const avatarQueryKey = ['avatar-versions']
export const avatarPath = (shortId: string) => `${shortId}.jpg`

export function useAvatarVersions(shortIds: (string | undefined)[], refetchInterval?: number) {
  const ids = [...new Set(shortIds.filter((id): id is string => !!id))].sort()
  const groups: string[][] = []
  for (let start = 0; start < ids.length; start += 100) groups.push(ids.slice(start, start + 100))
  const results = useQueries({ queries: groups.map(group => ({
    queryKey: [...avatarQueryKey, group],
    queryFn: () => rpc<Record<string, string>>('get_avatar_versions', { p_short_ids: group }),
    staleTime: 30_000,
    refetchInterval,
  })) })
  return Object.assign({}, ...results.map(result => result.data)) as Record<string, string | undefined>
}

const graphemes = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter('zh-CN', { granularity: 'grapheme' })
  : undefined

function AvatarImage({ src, fallback }: { src: string; fallback: ReactNode }) {
  const [failed, setFailed] = useState(false)
  return failed ? fallback : <img src={src} alt="" decoding="async" onError={() => setFailed(true)} />
}

export function Avatar({ nickname, shortId, version, className = 'avatar', fallback }: {
  nickname?: string; shortId?: string; version?: string; className?: string; fallback?: ReactNode
}) {
  const name = nickname?.trim() ?? ''
  const initial = graphemes ? graphemes.segment(name).containing(0)?.segment : Array.from(name)[0]
  const mark = fallback ?? initial ?? '鱼'
  const src = shortId && version
    ? `${db.storage.from(avatarBucket).getPublicUrl(avatarPath(shortId)).data.publicUrl}?cacheNonce=${encodeURIComponent(version)}`
    : null

  return <span aria-hidden="true" className={`member-avatar ${className}`}>
    {src ? <AvatarImage key={src} src={src} fallback={mark} /> : mark}
  </span>
}
