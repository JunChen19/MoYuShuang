import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { imageSize } from 'npm:image-size@2.3.0'

const url = Deno.env.get('SUPABASE_URL')!
const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}
const reply = (status: number, body: object) => Response.json(body, { status, headers: cors })
const imageTypes: Record<string,string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' }

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, {headers: cors})
  if (req.method !== 'POST') return reply(405, {error:'method'})
  const token = req.headers.get('Authorization')?.match(/^Bearer ([^ ]+)$/i)?.[1]
  if (!token) return reply(401, {error:'login_required'})
  const {data: {user}, error: authError} = await admin.auth.getUser(token)
  if (authError || !user) return reply(401, {error:'login_required'})
  const payload = await req.json().catch(() => null)
  const paths = payload?.paths
  if (!Array.isArray(paths) || paths.length < 1 || paths.length > 3) return reply(400,{error:'invalid_files'})
  for (const path of paths) {
    if (typeof path !== 'string' || !path.startsWith(user.id + '/') ||
      !/^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/.test(path)) return reply(400,{error:'invalid_file'})
    const {data: file, error} = await admin.storage.from('game-evidence').download(path)
    if (error || !file || !file.size || file.size > 5*1024*1024) return reply(422,{error:'invalid_file'})
    let mime: string
    try {
      const dims = imageSize(new Uint8Array(await file.arrayBuffer()))
      mime = imageTypes[dims.type ?? '']
      if (!mime || !dims.width || !dims.height || dims.width*dims.height > 50_000_000) throw new Error()
    } catch { return reply(422,{error:'invalid_image'}) }
    const result = await admin.rpc('verify_game_object', {
      p_user: user.id, p_path: path, p_type: mime, p_size: file.size,
    })
    if (result.error || !result.data) return reply(422,{error:'file_mismatch'})
  }
  return reply(200,{verified:true})
})
