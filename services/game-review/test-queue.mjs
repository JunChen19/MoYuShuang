import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

const db = new PGlite()
const admin = '00000000-0000-0000-0000-000000000001'
const user = '00000000-0000-0000-0000-000000000002'
const usageDay = '2026-12-01'
const emptyEvidencePath = [user + '/00000000-0000-0000-0000-000000000009.png']
const scalar = async (sql, params = []) => (await db.query(sql, params)).rows[0]?.value
const role = async (name, uid = '') => {
  await db.exec('reset role')
  await db.query("select set_config('request.jwt.claim.sub', $1, false)", [uid])
  if (name !== 'postgres') await db.exec('set role ' + name)
}
const setting = (enabled, version) =>
  scalar('select public.set_auto_review_settings($1, $2) as value', [enabled, version])
const retry = (task) => submit(task, 'retry', 'ocr_unavailable', null)
const submit = (task, outcome = 'approve', reason = null, minutes = 66) =>
  scalar('select public.submit_auto_review_result($1,$2,$3,$4,$5) as value',
    [task.id, task.lease_token, outcome, reason, minutes])
const claimTask = () => scalar('select public.claim_auto_review_task() as value')
const startNewHour = async () => {
  // Move the prior runs and switch timestamp backward to exercise the next hourly tick.
  await db.exec("update private.auto_review_settings set updated_at = clock_timestamp() - interval '2 hours'")
  await db.exec("update private.auto_review_runs set scheduled_at = scheduled_at - make_interval(hours => 1)")
}
const claim = async (day) => scalar(
  "insert into public.game_claims(user_id, usage_day, minutes, evidence_paths, updated_at) values ($1,$2,66,$3,clock_timestamp() - interval '2 hours') returning id as value",
  [user, day, emptyEvidencePath],
)

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create schema storage;
    create table auth.users(id uuid primary key, raw_app_meta_data jsonb, encrypted_password text);
    create table auth.sessions(id uuid, user_id uuid, created_at timestamptz);
    create table storage.buckets(id text, name text, public boolean, file_size_limit integer, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text, owner_id text, metadata jsonb);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
    $$;
    create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
  `)
  for (const migration of ['001_identity', '002_points', '006_games', '007_auto_review', '018_auto_review_settings']) {
    await db.exec(await readFile(new URL('../../supabase/migrations/202612020' + migration + '.sql', import.meta.url), 'utf8'))
  }
  // PGlite does not load Supabase's safeupdate guard. Inspect the installed RPC for its required WHERE clause.
  const settingsFunction = await scalar(
    "select pg_get_functiondef('public.set_auto_review_settings(boolean,integer)'::regprocedure) as value",
  )
  assert.match(settingsFunction, /update private\.auto_review_settings set[^;]+\bwhere singleton = true;/i)
  await db.exec(`
    insert into auth.users(id) values ('${admin}'), ('${user}');
    insert into public.profiles values ('${admin}', '站务', 'D0001'), ('${user}', '成员', 'D0002');
    insert into private.member_roles(user_id, role) values ('${admin}', 'admin');
  `)
  const firstClaim = await claim(usageDay)

  await role('authenticated', user)
  await assert.rejects(() => scalar('select public.get_auto_review_settings() as value'), { code: '42501' })
  await assert.rejects(() => setting(true, 1), { code: '42501' })
  await assert.rejects(claimTask, { code: '42501' })
  assert.equal((await scalar('select public.get_game_auto_review_status($1) as value', [firstClaim])).status, 'pending')
  await role('service_role')
  assert.equal(await claimTask(), null)

  await role('authenticated', admin)
  const enabled = await setting(true, 1)
  assert.equal(enabled.version, 2)
  assert.equal(enabled.enabled, true)
  assert.equal(enabled.updated_by, admin)
  assert.equal((await setting(false, 1)).conflict, true)
  const unchanged = await setting(true, 2)
  assert.equal(unchanged.conflict, false)
  assert.equal(unchanged.version, 2)
  assert.equal(unchanged.updated_at, enabled.updated_at)
  await role('service_role')
  assert.equal(await claimTask(), null)

  await role('postgres')
  assert.deepEqual((await db.query(
    'select version, old_enabled, new_enabled, actor_id from private.auto_review_setting_events',
  )).rows, [{ version: 2, old_enabled: false, new_enabled: true, actor_id: admin }])
  await startNewHour()
  await role('service_role')
  const firstTask = await claimTask()
  assert.equal(firstTask.usage_day, usageDay)
  assert.equal(firstTask.minutes, 66)
  assert.equal(await claimTask(), null)
  assert.deepEqual(await scalar('select public.auto_review_evidence_paths($1,$2) as value', [firstTask.id, firstTask.lease_token]), emptyEvidencePath)
  assert.equal(await scalar('select public.auto_review_evidence_paths($1,$2) as value', [firstTask.id, firstTask.id]), null)
  assert.equal((await submit(firstTask)).status, 'approved')
  assert.equal((await submit(firstTask)).status, 'approved')
  await role('postgres')
  assert.equal(await scalar('select sum(amount)::int as value from private.points_ledger where business_day = $1', [usageDay]), 4)
  assert.equal(await scalar('select count(*)::int as value from public.game_claim_decisions'), 1)

  const haltedClaim = await claim('2026-11-30')
  await startNewHour()
  await role('service_role')
  const haltedTask = await claimTask()
  await role('authenticated', admin)
  await setting(false, 2)
  await setting(true, 3)
  await role('service_role')
  assert.deepEqual(await submit(haltedTask), { reason: 'settings_changed', status: 'skipped' })

  await role('postgres')
  await startNewHour()
  await role('service_role')
  const manualRacingTask = await claimTask()
  await role('authenticated', admin)
  await scalar("select public.review_game_claim($1, 1, 'reject', '补日期', gen_random_uuid()) as value", [haltedClaim])
  await role('service_role')
  assert.deepEqual(await submit(manualRacingTask), { reason: 'claim_changed', status: 'skipped' })

  await role('postgres')
  const amendedClaim = await claim('2026-11-28')
  await startNewHour()
  await role('service_role')
  const staleTask = await claimTask()
  await role('postgres')
  await db.query('update public.game_claims set version = version + 1 where id = $1', [amendedClaim])
  await role('service_role')
  assert.deepEqual(await submit(staleTask), { reason: 'claim_changed', status: 'skipped' })

  await role('postgres')
  await startNewHour()
  await role('service_role')
  const abandoned = await claimTask()
  await role('postgres')
  await db.exec("update private.auto_review_tasks set lease_until = clock_timestamp() - interval '1 second' where status = 'leased'")
  await role('service_role')
  const recovered = await claimTask()
  assert.equal(recovered.id, abandoned.id)
  assert.notEqual(recovered.lease_token, abandoned.lease_token)
  assert.equal((await submit(abandoned)).reason, 'lease_invalid')
  assert.equal((await retry(recovered)).status, 'pending')
  assert.equal(await claimTask(), null)
  await role('postgres')
  await db.exec("update private.auto_review_tasks set available_at = clock_timestamp() where status = 'pending'")
  await role('service_role')
  assert.deepEqual(await retry(await claimTask()), { reason: 'ocr_unavailable', status: 'manual' })

  await role('authenticated', user)
  assert.deepEqual(await scalar('select public.get_game_auto_review_status($1) as value', [amendedClaim]), { status: 'manual', reason: null })
  await role('authenticated', admin)
  assert.deepEqual(await scalar('select public.get_game_auto_review_status($1) as value', [amendedClaim]), { status: 'manual', reason: 'ocr_unavailable' })
  const runs = await scalar('select public.list_auto_review_runs() as value')
  assert.equal(runs[0].status, 'partial_failure')
  assert.equal(runs[0].manual_count, 1)
  assert.equal(runs[0].error_count, 1)
  const tasks = await scalar('select public.list_auto_review_tasks($1) as value', [runs[0].id])
  assert.equal(tasks[0].attempts, 3)
  assert.equal(runs.filter(run => run.approved_count === 1).length, 1)
  console.log('Game auto-review scheduler, authorization, leases, competition, and points passed.')
} finally {
  await db.close()
}
