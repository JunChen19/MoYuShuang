import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

test('管理员用户列表、角色调整及审计', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  // The application migrations run against Supabase-provided auth and storage schemas.
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_app_meta_data jsonb, encrypted_password text);
    create table auth.sessions(id uuid primary key, user_id uuid, created_at timestamptz);
    create function auth.jwt() returns jsonb language sql stable as $$
      select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb
    $$;
    create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text,owner_id text,metadata jsonb,version text,unique(bucket_id,name));
    alter table storage.objects enable row level security;
    grant usage on schema public,auth,storage to anon,authenticated,service_role;
  `)
  const scalar = async (sql, args = []) => (await db.query('select ' + sql + ' as result', args)).rows[0].result
  const login = async (id, role = 'authenticated') => {
    await db.exec('reset role')
    await scalar("set_config('request.jwt.claims', $1, false)", [JSON.stringify(id ? { sub: id } : {})])
    await db.exec('set role ' + role)
  }
  const register = async username => {
    const id = randomUUID()
    await db.query('insert into auth.users values ($1,$2,$3)', [id, {
      moyu_username: username, moyu_mapping_version: 'v1',
    }, 'test password hash'])
    await scalar('public.account_ensure_profile($1)', [id])
    return id
  }
  const migrate = name => readFile(new URL(name, migrations), 'utf8').then(sql => db.exec(sql))
  const migrations = new URL('../supabase/migrations/', import.meta.url)
  const permissions = '202612020017_admin_permissions.sql'
  for (const file of (await readdir(migrations)).filter(f => f.endsWith('.sql') && f !== permissions).sort()) {
    await migrate(file)
  }
  await register('admin')
  const promoted = await register('ml1453724')
  const member = await register('moyu_member')
  const moderator = await register('moyu_reviewer')
  await db.query("insert into private.member_roles(user_id,role) values ($1,'moderator')", [moderator])
  await migrate(permissions)
  await migrate(permissions)
  await db.query("update public.profiles set nickname = '海獭评审员' where id = $1", [moderator])
  for (let i = 0; i < 27; i++) await register('user_' + String(i).padStart(2, '0'))

  const setAdmin = (username, previousRole, grant, request = randomUUID(), reason = '权限调整测试') =>
    scalar('public.admin_set_user_admin($1,$2,$3,$4,$5)', [username, previousRole, grant, reason, request])
  const list = (search = null, cursor = null) => scalar('public.admin_users($1,$2)', [search, cursor])

  for (const [id, role] of [[null, 'anon'], [member, 'authenticated'], [moderator, 'authenticated']]) {
    await login(id, role)
    await assert.rejects(list(), /无权|permission denied/)
    await assert.rejects(setAdmin('moyu_member', 'member', true), /无权|permission denied/)
  }
  await login(promoted)
  assert.equal(await scalar('public.my_role()'), 'admin')
  const firstPage = await list()
  assert.equal(firstPage.length, 26)
  const nextPage = await list(null, firstPage[24].username)
  assert.equal(nextPage[0].username, firstPage[25].username)
  const [reviewer] = await list('海獭')
  assert.deepEqual(Object.keys(reviewer).sort(), ['is_reserved', 'is_self', 'nickname', 'role', 'short_id', 'username'])
  assert.deepEqual(await list(reviewer.short_id.toUpperCase()), [reviewer])
  assert.deepEqual(await list(' MOYU_REVIEWER '), [reviewer])
  assert.equal(reviewer.role, 'moderator')
  await assert.rejects(setAdmin('ml1453724', 'admin', false), /自己的管理员权限/)
  await assert.rejects(setAdmin('admin', 'admin', false), /保留管理员账号/)
  await assert.rejects(setAdmin('moyu_member', 'admin', false), /角色已变化/)
  await assert.rejects(setAdmin('moyu_member', 'member', true, randomUUID(), ' '), /填写/)

  const request = randomUUID()
  assert.deepEqual(await setAdmin('moyu_member', 'member', true, request), { role: 'admin' })
  assert.deepEqual(await setAdmin('moyu_member', 'member', true, request), { role: 'admin' })
  await assert.rejects(setAdmin('moyu_reviewer', 'moderator', true, request), /另一项站务操作/)
  await login(member)
  assert.equal(await scalar('public.my_role()'), 'admin')
  assert.equal((await list('moyu_member'))[0].is_self, true)
  await login(promoted)
  assert.deepEqual(await setAdmin('moyu_reviewer', 'moderator', true), { role: 'admin' })
  assert.deepEqual(await setAdmin('moyu_reviewer', 'admin', false), { role: 'moderator' })
  const audit = await scalar("public.admin_audit('role')")
  assert.equal(audit.length, 3)
  assert.equal(audit[0].action, 'role.revoke_admin')
  assert.equal(audit[0].target, 'moyu_reviewer')
  assert.equal(audit[0].reason, '权限调整测试')
  assert.deepEqual(audit[0].before_state, { role: 'admin' })
  assert.deepEqual(audit[0].after_state, { role: 'moderator' })

  await login(member)
  assert.deepEqual(await setAdmin('ml1453724', 'admin', false), { role: 'member' })
  await login(promoted)
  assert.equal(await scalar('public.my_role()'), 'member')
  await assert.rejects(list(), /无权/)
  await assert.rejects(setAdmin('moyu_member', 'admin', false), /无权/)
  await db.exec('reset role')
  await migrate(permissions)
  assert.equal(await scalar('public.my_role()'), 'member')
})
