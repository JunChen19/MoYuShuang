import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

test('用户反馈提交、重试、分页和管理员权限', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key,raw_app_meta_data jsonb,encrypted_password text);
    create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,owner_id text,metadata jsonb,version text);
    alter table storage.objects enable row level security;
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
    grant select,insert on storage.objects to authenticated;
  `)
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  for (const file of (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort()) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
  const scalar = async (expression, args = []) => (await db.query(`select ${expression} as result`, args)).rows[0].result
  const login = async (role, id) => {
    await db.exec('reset role')
    await scalar("set_config('request.jwt.claims', $1, false)", [JSON.stringify(id ? { sub: id } : {})])
    await db.exec('set role ' + role)
  }
  const member = randomUUID()
  const moderator = randomUUID()
  const admin = randomUUID()
  for (const id of [member, moderator, admin]) {
    await db.query('insert into auth.users(id) values ($1)', [id])
    await scalar('public.account_ensure_profile($1)', [id])
  }
  await db.query("insert into private.member_roles(user_id,role) values ($1,'moderator'), ($2,'admin')", [moderator, admin])
  const profile = (await db.query('select nickname, short_id from public.profiles where id = $1', [member])).rows[0]
  const send = (content, requestId = randomUUID()) => scalar('public.submit_feedback($1, $2)', [content, requestId])
  const inbox = () => scalar('public.admin_feedback()')

  await login('anon')
  await assert.rejects(send('游客反馈'), /permission denied/)
  await assert.rejects(inbox(), /permission denied/)
  await login('authenticated')
  await assert.rejects(send('无用户的会话'), /请登录/)

  await login('authenticated', member)
  for (const invalid of ['', ' \n\t　', null, '鱼'.repeat(1001)]) {
    await assert.rejects(send(invalid), /1–1000/)
  }
  await assert.rejects(send('无请求标识', null), /反馈请求无效/)
  const requestId = randomUUID()
  const first = await send('　希望增加反馈入口\n谢谢！\t', requestId)
  assert.equal(await send('希望增加反馈入口\n谢谢！', requestId), first)
  await assert.rejects(send('不同的反馈', requestId), /已用于其他内容/)
  const second = await send('🐟'.repeat(1000))
  await assert.rejects(inbox(), /无权访问站务数据/)
  await assert.rejects(db.query('select * from private.user_feedback'), /permission denied/)

  await login('authenticated', moderator)
  await assert.rejects(inbox(), /无权访问站务数据/)
  await login('authenticated', admin)
  const [latest] = await scalar('public.admin_feedback(1)')
  assert.deepEqual({ nickname: latest.nickname, short_id: latest.short_id }, profile)
  assert.equal(latest.queue_id, second)
  assert.equal(latest.content, '🐟'.repeat(1000))
  const [older] = await scalar('public.admin_feedback(1, $1, $2)', [latest.queue_time, latest.queue_id])
  assert.equal(older.queue_id, first)
  assert.equal(older.content, '希望增加反馈入口\n谢谢！')
  assert.deepEqual(await scalar('public.admin_feedback(1, $1, $2)', [older.queue_time, older.queue_id]), [])
  assert.deepEqual(Object.keys(older).sort(), ['content', 'nickname', 'queue_id', 'queue_time', 'short_id'])
})
