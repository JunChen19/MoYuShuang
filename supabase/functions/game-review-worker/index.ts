import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import { timingSafeEqual } from 'node:crypto'
import { sweepGameEvidence } from '../_shared/game-retention.ts'

const secret = Deno.env.get('GAME_REVIEW_WORKER_SECRET') ?? ''
const service = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } },
)
const encoder = new TextEncoder()
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function reply(status: number, body: object) {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
}

async function readBody(request: Request): Promise<Record<string, unknown>> {
  const reader = request.body?.getReader()
  if (!reader) throw new Error('missing_body')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let body = ''
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > 2048) {
      await reader.cancel()
      throw new Error('invalid_body')
    }
    body += decoder.decode(value, { stream: true })
  }
  const parsed = JSON.parse(body + decoder.decode())
  if (!parsed || Array.isArray(parsed) || typeof parsed !== 'object') throw new Error('invalid_body')
  return parsed
}

function isUuid(value: unknown): value is string {
  return typeof value === 'string' && uuid.test(value)
}

Deno.serve(async (request) => {
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' })
  const supplied = encoder.encode(request.headers.get('x-game-review-key') ?? '')
  const expected = encoder.encode(secret)
  if (expected.length < 32 || supplied.length !== expected.length || !timingSafeEqual(expected, supplied)) {
    return reply(401, { error: 'unauthorized' })
  }

  let body: Record<string, unknown>
  try {
    body = await readBody(request)
  } catch {
    return reply(400, { error: 'invalid_request' })
  }
  try {
    if (body.action === 'claim') {
      try {
        await sweepGameEvidence(service)
      } catch {
        console.warn('game_evidence_retention_unavailable')
      }
      const { data, error } = await service.rpc('claim_auto_review_task')
      return error ? reply(503, { error: 'queue_unavailable' }) : reply(200, { task: data })
    }
    if (!isUuid(body.task_id) || !isUuid(body.lease_token)) {
      return reply(400, { error: 'invalid_task' })
    }
    const lease = { p_task_id: body.task_id, p_lease_token: body.lease_token }
    if (body.action === 'evidence') {
      const { data, error } = await service.rpc('auto_review_evidence_paths', lease)
      if (error) return reply(503, { error: 'queue_unavailable' })
      if (!Array.isArray(data) || data.length < 1 || data.length > 3) {
        return reply(409, { error: 'lease_unavailable' })
      }
      const { data: signed, error: failure } = await service.storage.from('game-evidence').createSignedUrls(data, 30)
      if (failure || !signed || signed.length !== data.length) return reply(503, { error: 'storage_unavailable' })
      const urls: string[] = []
      for (const item of signed) {
        if (item.error || !item.signedUrl) return reply(503, { error: 'storage_unavailable' })
        // The Storage URL may carry an internal project hostname. The worker uses the public gateway.
        const url = new URL(item.signedUrl)
        urls.push(url.pathname + url.search)
      }
      return reply(200, { urls })
    }
    if (body.action === 'submit') {
      const minutes = body.recognized_minutes ?? null
      if (!['approve', 'manual', 'retry'].includes(String(body.outcome)) ||
          (body.reason !== null && (typeof body.reason !== 'string' || body.reason.length > 40)) ||
          (minutes !== null && (!Number.isInteger(minutes) || Number(minutes) < 1 || Number(minutes) > 1440))) {
        return reply(400, { error: 'invalid_outcome' })
      }
      const { data, error } = await service.rpc('submit_auto_review_result', {
        ...lease, p_outcome: body.outcome, p_reason: body.reason, p_recognized_minutes: minutes,
      })
      return error ? reply(503, { error: 'queue_unavailable' }) : reply(200, { result: data })
    }
    return reply(400, { error: 'invalid_action' })
  } catch {
    return reply(503, { error: 'worker_gateway_unavailable' })
  }
})
