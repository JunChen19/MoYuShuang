import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { User } from '@supabase/supabase-js'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { db, rpc } from '../lib/api'

type Profile = { nickname: string; short_id: string }
type Viewer = { user: User | null; profile: Profile | null; role: string; loading: boolean; refresh: () => Promise<void> }
const ViewerContext = createContext<Viewer | null>(null)

export function ViewerProvider({ children }: { children: ReactNode }) {
  const cache = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [starting, setStarting] = useState(true)
  useEffect(() => {
    let identity: string | null = null
    const { data: { subscription } } = db.auth.onAuthStateChange((_event, session) => {
      const next = session?.user ?? null
      if (identity !== (next?.id ?? null)) cache.clear()
      identity = next?.id ?? null
      setUser(next)
      setStarting(false)
    })
    return () => subscription.unsubscribe()
  }, [cache])
  const { data, isLoading } = useQuery({
    queryKey: ['viewer', user?.id], enabled: !!user,
    queryFn: async () => {
      const [result, role] = await Promise.all([
        db.from('profiles').select('nickname,short_id').eq('id', user!.id).single(),
        rpc<string>('my_role'),
      ])
      if (result.error) throw new Error(result.error.message)
      return { profile: result.data as Profile, role }
    },
  })
  const refresh = useCallback(async () => { await cache.invalidateQueries() }, [cache])
  return <ViewerContext.Provider value={{ user, profile: data?.profile ?? null, role: data?.role ?? 'member', loading: starting || (!!user && isLoading), refresh }}>{children}</ViewerContext.Provider>
}
export function useViewer() {
  const value = useContext(ViewerContext)
  if (!value) throw new Error('应用身份状态未加载')
  return value
}
