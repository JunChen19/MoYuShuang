import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db } from '../../lib/api'
import { discoveredFish } from './model'

const cacheKey = (owner: string) => `moyushuang:fishery:cloud:v1:${owner}`

function readCached(owner: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(cacheKey(owner)) ?? 'null')
    return Array.isArray(value) ? discoveredFish({}, value.filter((id): id is string => typeof id === 'string')) : []
  } catch {
    return []
  }
}

async function syncCollection(owner: string, species: string[], signal: AbortSignal) {
  const { data: { session }, error: sessionError } = await db.auth.getSession()
  signal.throwIfAborted()
  if (sessionError || session?.user.id !== owner) throw new Error('登录状态已变化')

  // Supabase keeps the explicit header even if its active session changes during dispatch.
  const { data, error } = await db.rpc('fishing_sync_collection', { p_species: species })
    .setHeader('Authorization', `Bearer ${session.access_token}`)
    .abortSignal(signal)
  signal.throwIfAborted()
  if (error) throw error
  if (!Array.isArray(data) || data.some(id => typeof id !== 'string')) throw new Error('无法读取云图鉴')
  return discoveredFish({}, data)
}

export function useCloudCollection(owner: string | undefined, ready: boolean, seen: Record<string, number>) {
  const cache = useQueryClient()
  const local = discoveredFish(seen)
  const enabled = Boolean(owner && ready)
  const query = useQuery<string[]>({
    queryKey: ['fishing-collection', owner, local],
    enabled,
    placeholderData: (previous, previousQuery) => previousQuery?.queryKey[1] === owner ? previous : undefined,
    retry: 1,
    queryFn: async ({ signal }) => {
      const remote = await syncCollection(owner!, local, signal)
      const previous = readCached(owner!)
      const ids = discoveredFish({}, [...previous, ...remote])
      try {
        localStorage.setItem(cacheKey(owner!), JSON.stringify(ids))
      } catch {
        // In-memory and server discovery still work without a device cache.
      }
      if (ids.join(',') !== previous.join(',')) void cache.invalidateQueries({ queryKey: ['rankings', 'fishing'] })
      return ids
    },
  })
  const confirmed = query.data ?? (owner ? readCached(owner) : [])
  return {
    discoveries: discoveredFish(seen, confirmed),
    confirmed,
    status: !owner ? 'local' : query.isPaused ? 'offline' : !enabled || query.isFetching ? 'syncing'
      : query.isError ? 'error' : 'synced',
    retry: () => void query.refetch(),
  } as const
}
