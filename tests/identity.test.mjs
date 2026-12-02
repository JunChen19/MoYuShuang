import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PGlite } from '@electric-sql/pglite'

const migration = await readFile(new URL('../supabase/migrations/202612020001_identity.sql', import.meta.url), 'utf8')
const adminId = '72a6aa4c-569a-4420-97d6-607c44a14a30'
const oldSession = '82a6aa4c-569a-4420-97d6-607c44a14a30'
const newSession = '82a6aa4c-569a-4420-97d6-607c44a14a31'
const generation = 'c7172246-de36-4042-9147-8bf7efdb5444'
const originalMetadata = '{"moyu_username":"admin","moyu_mapping_version":"1","provider":"email"}'

async function makeDb(t) {
  const db = new PGlite()
  t.after(() => db.close())
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    create schema auth;
    create table auth.users (id uuid primary key, raw_app_meta_data jsonb, encrypted_password text);
    create table auth.sessions (id uuid primary key, user_id uuid, created_at timestamptz);
    create function auth.jwt() returns jsonb language sql as $$
      select nullif(current_setting('test.jwt', true), '')::jsonb
    $$;
    create function auth.uid() returns uuid language sql as $$ select (auth.jwt()->>'sub')::uuid $$;
  `)
  await db.exec(migration)
  return db
}

async function setMetadata(db, metadata) {
  return db.query('update auth.users set raw_app_meta_data = $2::jsonb where id = $1 returning raw_app_meta_data',
    [adminId, metadata])
}

async function setPassword(db, passwordHash) {
  return db.query('update auth.users set encrypted_password = $2 where id = $1', [adminId, passwordHash])
}

async function lookupAdmin(db) {
  return (await db.query("select * from public.account_lookup('admin')")).rows
}

async function roleFor(db, session_id, app_metadata) {
  await db.query("select set_config('test.jwt', $1, false)", [
    JSON.stringify({ sub: adminId, session_id, app_metadata }),
  ])
  return (await db.query('select public.my_role() as role')).rows[0].role
}

test('GoTrue can bind an identity after INSERT and replay the original app metadata', async (t) => {
  const db = await makeDb(t)
  await db.query("insert into auth.users (id, encrypted_password) values ($1, 'initial-hash')", [adminId])
  assert.deepEqual(await lookupAdmin(db), [])
  for (let replay = 0; replay < 2; replay++) {
    const updated = await setMetadata(db, originalMetadata)
    assert.deepEqual(updated.rows[0].raw_app_meta_data, { provider: 'email' })
    assert.deepEqual(await lookupAdmin(db), [{ user_id: adminId, mapping_version: '1', admin_ready: false }])
  }
  await assert.rejects(setMetadata(db, '{"moyu_username":"different","moyu_mapping_version":"1"}'), /cannot be changed/)
  await assert.rejects(setMetadata(db, '{"moyu_username":"admin","moyu_mapping_version":"2"}'), /cannot be changed/)
  await assert.rejects(db.query(
    "insert into auth.users (id, encrypted_password, raw_app_meta_data) values (gen_random_uuid(), 'other-hash', $1::jsonb)",
    [originalMetadata],
  ), /duplicate key/)
})

test('GoTrue can rotate a password then update app metadata in one transaction', async (t) => {
  const db = await makeDb(t)
  await db.query("insert into auth.users values ($1, $2::jsonb, 'initial-hash')", [adminId, originalMetadata])
  await setMetadata(db, originalMetadata)
  await db.query("insert into auth.sessions values ($1, $2, clock_timestamp() - interval '1 minute')", [oldSession, adminId])
  const newMetadata = JSON.stringify({ provider: 'email', moyu_admin_generation: generation })
  await assert.rejects(setMetadata(db, newMetadata), /handover unavailable/)

  await setPassword(db, 'intermediate-hash')
  await assert.rejects(setMetadata(db, newMetadata), /handover unavailable/)
  await assert.rejects(db.transaction(async (tx) => {
    await setPassword(tx, 'initial-hash')
    await setMetadata(tx, newMetadata)
  }), /handover unavailable/)
  assert.equal((await lookupAdmin(db))[0].admin_ready, false)

  await db.transaction(async (tx) => {
    await setPassword(tx, 'new-hash')
    await setMetadata(tx, newMetadata)
  })
  await setMetadata(db, newMetadata)
  assert.equal((await lookupAdmin(db))[0].admin_ready, true)
  await db.query("insert into auth.sessions values ($1, $2, clock_timestamp() + interval '1 minute')", [newSession, adminId])
  const claims = { moyu_admin_generation: generation }
  assert.equal(await roleFor(db, oldSession, claims), 'member')
  assert.equal(await roleFor(db, newSession, {}), 'member')
  assert.equal(await roleFor(db, newSession, claims), 'admin')
  await assert.rejects(db.transaction(async (tx) => {
    await setPassword(tx, 'different-hash')
    await setMetadata(tx, '{"moyu_admin_generation":"c7172246-de36-4042-9147-8bf7efdb5455"}')
  }), /handover unavailable/)
  assert.equal((await db.query('select encrypted_password from auth.users')).rows[0].encrypted_password, 'new-hash')
})

test('a combined UPDATE can rotate the password and finish the handover', async (t) => {
  const db = await makeDb(t)
  await db.query("insert into auth.users values ($1, $2::jsonb, 'initial-hash')", [adminId, originalMetadata])
  const metadata = JSON.stringify({ ...JSON.parse(originalMetadata), moyu_admin_generation: generation })
  const result = await db.query(
    "update auth.users set encrypted_password = 'new-hash', raw_app_meta_data = $2::jsonb where id = $1 returning raw_app_meta_data",
    [adminId, metadata],
  )
  assert.deepEqual(result.rows[0].raw_app_meta_data, { provider: 'email', moyu_admin_generation: generation })
  assert.equal((await lookupAdmin(db))[0].admin_ready, true)
})
