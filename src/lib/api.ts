import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL || 'https://ywslskrhthjevzplyiov.supabase.co'
const publicKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_iGeuMYcgIWnxA5QHiB-mjA_vE0Kxxhs'
export const db = createClient(url, publicKey)

export async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await db.rpc(name, args)
  if (error) throw new Error(error.message)
  return data as T
}

export function shanghaiDay(date = new Date()): string {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Shanghai' }).format(date)
}
