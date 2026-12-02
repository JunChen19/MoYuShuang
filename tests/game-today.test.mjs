import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'

test('游戏申报只接受上海当天，历史可查阅', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const scalar = async (sql, args = []) => (await db.query('select ' + sql + ' as result', args)).rows[0].result
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_app_meta_data jsonb, encrypted_password text);
    create table auth.sessions(id uuid primary key, user_id uuid, created_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$ select (auth.jwt()->>'sub')::uuid $$;
    create table storage.buckets(id text primary key, name text, public bool, file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(bucket_id text, name text, owner_id text, metadata jsonb, version text);
    alter table storage.objects enable row level security;
    grant usage on schema public, auth, storage to anon, authenticated, service_role;
    grant select, insert on storage.objects to authenticated;
  `)
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
  const user = randomUUID()
  await db.query('insert into auth.users(id) values ($1)', [user])
  await scalar('public.account_ensure_profile($1)', [user])
  const login = async (role, id) => {
    await db.exec('reset role')
    await scalar("set_config('request.jwt.claims', $1, false)", [JSON.stringify(id ? { sub: id } : {})])
    await db.exec('set role ' + role)
  }

  const day = "(clock_timestamp() at time zone 'Asia/Shanghai')::date"
  const dates = await scalar(`jsonb_build_object('today', ${day}, 'yesterday', ${day} - 1, 'tomorrow', ${day} + 1)`)
  await db.exec("set timezone = 'Pacific/Honolulu'")
  if ((await scalar('current_date::text')) === dates.today) await db.exec("set timezone = 'Pacific/Kiritimati'")
  assert.notEqual(await scalar('current_date::text'), dates.today)
  await login('authenticated', user)
  const [path] = await scalar(`public.prepare_game_upload('[{"type":"image/png","size":500}]')`)
  await db.query("insert into storage.objects (bucket_id,name,owner_id,metadata) values ('game-evidence', $1, $2, '{\"size\":500,\"mimetype\":\"image/png\"}')", [path, user])
  await login('service_role')
  assert.equal(await scalar("public.verify_game_object($1, $2, 'image/png', 500)", [user, path]), true)

  await login('authenticated', user)
  const dateError = /只可申报或修改上海时间当天/
  const submit = (date, version = null, request = randomUUID()) =>
    scalar('public.submit_game_claim($1, 66, $2::text[], $3, $4)', [date, [path], request, version])
  await assert.rejects(submit(dates.yesterday), dateError)
  await assert.rejects(submit(dates.tomorrow), dateError)
  const request = randomUUID()
  const today = await submit(dates.today, null, request)
  assert.equal(today.usage_day, dates.today)
  assert.equal((await submit(dates.today, null, request)).id, today.id)
  const revised = await submit(dates.today, 1)
  assert.equal(revised.version, 2)

  await db.exec('reset role')
  // Model a valid rejected claim on a page that was open before midnight.
  await db.query("update public.game_claims set usage_day = $1, status = 'rejected', decision_at = clock_timestamp() where id = $2",
    [dates.yesterday, today.id])
  assert.equal(await scalar("has_function_privilege('authenticated', 'private.submit_game_claim(date,integer,text[],uuid,integer)', 'execute')"), false)
  await login('authenticated', user)
  await assert.rejects(submit(dates.yesterday, 2), dateError)
  const history = (await db.query('select id, usage_day::text, status, version from public.game_claims')).rows
  assert.deepEqual(history, [{ id: today.id, usage_day: dates.yesterday, status: 'rejected', version: 2 }])
})
