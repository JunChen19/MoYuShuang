import { createClient } from 'npm:@supabase/supabase-js@2.120.0'

const authOptions = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }
const supabaseUrl = Deno.env.get('SUPABASE_URL')!
const service = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: authOptions })
const passwordClient = () => createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: authOptions })
const encoder = new TextEncoder()
const allowedUsername = /^[a-z0-9_]{3,32}$/
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

type Identity = { user_id: string; mapping_version: string; admin_ready: boolean }
type Body = {
  action?: unknown
  username?: unknown
  password?: unknown
  initialPassword?: unknown
  newPassword?: unknown
}

function reply(status: number, body: object) {
  return Response.json(body, { status, headers: corsHeaders })
}

function passwordLength(password: unknown, minimum: number): password is string {
  if (typeof password !== 'string') return false
  return [...password].length >= minimum && encoder.encode(password).length <= 72
}

async function readBody(request: Request): Promise<Body> {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('Missing body')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let totalBytes = 0
  let body = ''
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    totalBytes += value.byteLength
    if (totalBytes > 4096) {
      await reader.cancel()
      throw new Error('Body too large')
    }
    body += decoder.decode(value, { stream: true })
  }
  const parsed = JSON.parse(body + decoder.decode())
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body')
  return parsed
}

function currentVersion(): string {
  const version = Deno.env.get('ACCOUNT_HMAC_VERSION')
  if (!version || !/^[a-zA-Z0-9_-]{1,32}$/.test(version)) throw new Error('Missing HMAC version')
  return version
}

async function digest(value: string, version: string) {
  const keys = JSON.parse(Deno.env.get('ACCOUNT_HMAC_KEYS') ?? '{}')
  const secret = Object.hasOwn(keys, version) ? keys[version] : undefined
  if (typeof secret !== 'string' || encoder.encode(secret).length < 32) throw new Error('Missing HMAC key')
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)))
  return Array.from(signature, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

async function internalEmail(username: string, version: string) {
  const domain = Deno.env.get('ACCOUNT_EMAIL_DOMAIN')
  if (!domain || !/^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(domain)) throw new Error('Missing internal email domain')
  return `${await digest(`username:${username}`, version)}@${domain.toLowerCase()}`
}

async function lookup(username: string): Promise<Identity | null> {
  const { data, error } = await service.rpc('account_lookup', { login_name: username }).maybeSingle<Identity>()
  if (error) throw new Error('Identity lookup failed')
  return data
}

async function createAccount(username: string, password: string) {
  const version = currentVersion()
  const { error } = await service.auth.admin.createUser({
    email: await internalEmail(username, version),
    password,
    email_confirm: true,
    app_metadata: { moyu_username: username, moyu_mapping_version: version },
  })
  return error
}

async function signIn(username: string, password: string, identity: Identity) {
  return await passwordClient().auth.signInWithPassword({
    email: await internalEmail(username, identity.mapping_version),
    password,
  })
}

async function ensureProfile(userId: string) {
  const { data, error } = await service.rpc('account_ensure_profile', { account_id: userId })
  if (error || !data) throw new Error('Profile initialization failed')
  return data
}

async function bootstrapAllowed(request: Request) {
  const secret = Deno.env.get('ACCOUNT_BOOTSTRAP_TOKEN') ?? ''
  const supplied = request.headers.get('x-bootstrap-token') ?? ''
  if (encoder.encode(secret).length < 32 || supplied.length > 1024) return false
  const hash = async (input: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(input)))
  const [expected, actual] = await Promise.all([hash(secret), hash(supplied)])
  let mismatch = 0
  for (let index = 0; index < expected.length; index++) mismatch |= expected[index] ^ actual[index]
  return mismatch === 0
}

async function bootstrap(request: Request, body: Body) {
  if (!await bootstrapAllowed(request)) return reply(404, { error: 'not_found' })
  const username = 'admin'
  let identity = await lookup(username)
  if (identity?.admin_ready) return reply(200, { status: 'already_configured' })
  if (!passwordLength(body.initialPassword, 8) || !passwordLength(body.newPassword, 12)
      || body.initialPassword === body.newPassword) {
    return reply(400, { error: 'invalid_bootstrap_passwords' })
  }

  if (!identity) {
    await createAccount(username, body.initialPassword)
    identity = await lookup(username)
    if (!identity) throw new Error('Administrator creation failed')
    if (identity.admin_ready) return reply(200, { status: 'already_configured' })
  }

  const initial = await signIn(username, body.initialPassword, identity)
  if (!initial.data.session || initial.data.user?.id !== identity.user_id) {
    if ((await lookup(username))?.admin_ready) return reply(200, { status: 'already_configured' })
    return reply(403, { error: 'initial_password_rejected' })
  }

  // Revoke refresh tokens before handover. Old access tokens lack the new generation claim.
  const revoked = await service.auth.admin.signOut(initial.data.session.access_token, 'global')
  if (revoked.error) throw new Error('Initialization session revocation failed')
  const updated = await service.auth.admin.updateUserById(identity.user_id, {
    password: body.newPassword,
    app_metadata: { moyu_admin_generation: crypto.randomUUID() },
  })
  if (updated.error) {
    if ((await lookup(username))?.admin_ready) return reply(200, { status: 'already_configured' })
    throw new Error('Administrator handover failed')
  }

  const fresh = await signIn(username, body.newPassword, identity)
  if (!fresh.data.session || fresh.data.user?.id !== identity.user_id) throw new Error('New password sign-in failed')
  try {
    await ensureProfile(identity.user_id)
  } finally {
    const revokedFresh = await service.auth.admin.signOut(fresh.data.session.access_token, 'local')
    if (revokedFresh.error) throw new Error('Verification session revocation failed')
  }
  return reply(200, { status: 'configured' })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  let body: Body
  try {
    body = await readBody(request)
  } catch {
    return reply(400, { error: 'invalid_request' })
  }

  try {
    if (body.action === 'bootstrap') return await bootstrap(request, body)
    if (body.action !== 'register' && body.action !== 'login') return reply(400, { error: 'invalid_request' })
    const action = body.action
    const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : ''
    const registering = action === 'register'
    if (!allowedUsername.test(username)) {
      return reply(400, { error: registering ? 'invalid_username' : 'invalid_credentials' })
    }
    if (registering && username === 'admin') return reply(409, { error: 'username_unavailable' })
    if (!passwordLength(body.password, registering ? 12 : 1)) {
      return reply(400, { error: registering ? 'invalid_password' : 'invalid_credentials' })
    }

    const forwarded = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim()
    const sourceKey = forwarded && /^[\da-f.:]{3,64}$/i.test(forwarded)
      ? await digest(`source:${forwarded}`, currentVersion())
      : null
    const attempts = await service.rpc('account_consume_attempt', {
      action_name: action,
      login_name: username,
      source_key: sourceKey,
    })
    if (attempts.error) throw new Error('Rate limit unavailable')
    if (attempts.data !== true) return reply(429, { error: 'rate_limited' })

    let identity = await lookup(username)
    if (registering) {
      if (identity) return reply(409, { error: 'username_unavailable' })
      const error = await createAccount(username, body.password)
      identity = await lookup(username)
      if (error && identity) return reply(409, { error: 'username_unavailable' })
      if (error?.status === 429) return reply(429, { error: 'rate_limited' })
      if (error || !identity) throw new Error('Account creation failed')
    }
    if (!identity || (username === 'admin' && !identity.admin_ready)) {
      return reply(401, { error: 'invalid_credentials' })
    }

    const result = await signIn(username, body.password, identity)
    if (result.error?.status === 429) return reply(429, { error: 'rate_limited' })
    if (result.error?.status === 0 || (result.error?.status ?? 0) >= 500) throw new Error('Sign-in unavailable')
    if (!result.data.session || result.data.user?.id !== identity.user_id) {
      return reply(registering ? 503 : 401, { error: registering ? 'account_created' : 'invalid_credentials' })
    }

    try {
      const profile = await ensureProfile(identity.user_id)
      const { access_token, refresh_token } = result.data.session
      return reply(200, { access_token, refresh_token, profile })
    } catch {
      return reply(503, { error: registering ? 'account_created' : 'temporarily_unavailable' })
    }
  } catch {
    return reply(503, { error: 'temporarily_unavailable' })
  }
})
