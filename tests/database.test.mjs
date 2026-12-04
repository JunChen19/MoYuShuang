import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'
import { getScrews, isCovered, levels, removeScrew, startGame } from '../src/features/screw-sort/model.ts'

// Supabase supplies these schemas and roles in production. All application DDL below is the real migration set.
const platform = `
  create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema storage;
  create table auth.users(id uuid primary key,raw_app_meta_data jsonb,encrypted_password text);
  create table auth.sessions(id uuid primary key,user_id uuid,created_at timestamptz);
  create function auth.jwt() returns jsonb language sql stable as $$select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb$$;
  create function auth.uid() returns uuid language sql stable as $$select (auth.jwt()->>'sub')::uuid$$;
  create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
  create table storage.objects(bucket_id text,name text,owner_id text,metadata jsonb,version text,
    unique (bucket_id,name));
  alter table storage.objects enable row level security;
  grant usage on schema public,auth,storage to anon,authenticated,service_role;
  grant select,insert,update on storage.objects to authenticated;
`

test('全量迁移、社区交易、权限与纠错', async t => {
  const db = new PGlite()
  t.after(() => db.close())
  const scalar = async (sql, args = []) => (await db.query('select '+sql+' as result',args)).rows[0].result
  const user = randomUUID(), second = randomUUID(), admin = randomUUID()
  const login = async (role, id) => {
    await db.exec('reset role')
    await scalar("set_config('request.jwt.claims',$1,false)",[JSON.stringify(id ? {sub:id} : {})])
    if (role !== 'postgres') await db.exec('set role '+role)
  }
  await db.exec(platform)
  const migrations = new URL('../supabase/migrations/',import.meta.url)
  const migrationFiles = (await readdir(migrations)).filter(file => file.endsWith('.sql')).sort()
  const upgradeFile = '202612020023_screw_sort_three_boxes.sql'
  const geometryFile = '202612020024_screw_sort_geometry.sql'
  const campaignFile = '202612020025_screw_sort_campaign.sql'
  const upgradeIndex = migrationFiles.indexOf(upgradeFile)
  const geometryIndex = migrationFiles.indexOf(geometryFile)
  const campaignIndex = migrationFiles.indexOf(campaignFile)
  assert.ok(upgradeIndex >= 0 && geometryIndex > upgradeIndex && campaignIndex > geometryIndex)
  async function applyMigration(file) {
    await db.exec(await readFile(new URL(file, migrations), 'utf8'))
  }
  for (const file of migrationFiles.slice(0, upgradeIndex)) await applyMigration(file)
  for (const id of [user,second,admin]) {
    await db.query('insert into auth.users(id) values ($1)',[id])
    await scalar('public.account_ensure_profile($1)',[id])
  }
  await db.query("insert into private.member_roles(user_id,role) values ($1,'admin')",[admin])

  const legacySolutions = [
    'a3 a4 b1 b3 b4 c1 c2 c3 c4 a1 a2 b2',
    'b2 b3 b4 c1 c2 c3 c4 a2 a3 b1 a1 a4',
    'a1 a3 c1 c3 d1 d2 d3 b3 c2 a2 b1 b2',
    'a1 c1 d1 d3 e1 e2 e3 d2 a3 b3 c2 c3 a2 b1 b2',
    'b3 c3 d1 e1 e2 f1 f2 f3 b1 e3 c2 d2 d3 a1 c1 a2 a3 b2',
  ].map(solution => solution.split(' '))

  await t.test('拆螺丝验证盘面、按账号保留进度并按关卡结算鱼干', async () => {
    const state = () => scalar('public.screw_sort_state()')
    const complete = (level, moves) => scalar('public.screw_sort_complete($1,$2)', [level, moves])
    const solutions = legacySolutions

    await login('anon')
    await assert.rejects(state(), /permission denied/)
    await assert.rejects(complete(1, solutions[0]), /permission denied/)

    await login('authenticated', user)
    assert.deepEqual(await state(), { completed: 0 })
    await assert.rejects(complete(2, solutions[1]), /请先完成前一关/)
    await assert.rejects(complete(6, []), /关卡不存在/)
    await assert.rejects(complete(1, null), /通关记录无效/)
    await assert.rejects(complete(1, [...solutions[0].slice(0, -1), 'a3']), /通关记录无效/)
    await assert.rejects(complete(1, ['a1', ...solutions[0].filter(id => id !== 'a1')]), /通关记录无效/)
    await assert.rejects(complete(1, 'a3 a4 b1 b4 c1 c2 c3 c4 a1 b3 a2 b2'.split(' ')), /通关记录无效/)
    await assert.rejects(db.query('select * from private.screw_sort_players'), /permission denied/)
    assert.deepEqual(await state(), { completed: 0 })
    assert.equal((await scalar('public.my_points_summary()')).game, 0)

    await db.exec('begin')
    try {
      for (const [index, sequence] of solutions.entries()) {
        const level = index + 1
        assert.deepEqual(await complete(level, sequence), { completed: level, awarded: 3 })
        assert.deepEqual(await complete(level, sequence), { completed: level, awarded: 0 })
        assert.deepEqual(await state(), { completed: level })
      }
      assert.deepEqual(await complete(1, solutions[0]), { completed: 5, awarded: 0 })
      assert.equal((await scalar('public.my_points_summary()')).game, 15)

      await login('authenticated', second)
      assert.deepEqual(await state(), { completed: 0 })
      assert.equal((await scalar('public.my_points_summary()')).game, 0)
      assert.deepEqual(await complete(1, solutions[0]), { completed: 1, awarded: 3 })

      await login('postgres')
      const { rows } = await db.query(`
        select user_id, category, amount, reason, detail->>'kind' as kind,
          (detail->>'level')::int as level, business_day = (now() at time zone 'Asia/Shanghai')::date as shanghai_day
        from private.points_ledger where event like 'screw-sort:%' order by id
      `)
      const expected = [...Array(5)].map((_, index) => [user, index + 1]).concat([[second, 1]])
      assert.deepEqual(rows, expected.map(([user_id, level]) => ({
        user_id, category: 'game', amount: 3, reason: '拆螺丝通关', kind: 'screw-sort', level, shanghai_day: true,
      })))
    } finally {
      await db.exec('rollback')
      await login('postgres')
    }
  })

  const threeBoxSolutions = [
    'a1 a2 a3 a4 b1 b2 b3 c1 c2',
    'a3 b1 b3 c1 c2 d1 c3 b2 a1 a2 d2 d3',
    'b1 b2 c3 c4 d2 e2 d1 c1 c2 e3 a3 b3 a1 a2 e1',
    'c1 d3 d4 e1 f3 f1 a3 c2 b1 b2 b3 e2 a2 a1 f2 d1 d2 f4',
    'b3 c2 d3 g1 e1 f3 f4 g2 f2 a3 c1 b2 b1 a1 a2 d4 e2 f1 d1 d2 g3',
    'b3 d3 d4 e1 f3 h4 g2 g3 h3 a3 c1 c2 b2 e2 b1 a2 a1 d1 d2 h1 h2 g1 f1 f2',
    'a3 b3 g2 g3 h3 i1 d2 c2 e3 f1 d1 f2 g1 e1 i3 e2 j1 j3 j2 c1 b1 b2 a1 a2 e4 i2 h1 g4 h2 j4',
    'a3 b3 c2 d1 e4 g4 e3 f1 j1 h1 d2 g3 c1 f2 b1 e2 k2 k3 e1 l2 b2 a2 a1 h2 g1 i3 g2 j2 j3 k1 i1 i2 l1',
  ].map(solution => solution.split(' '))

  await t.test('三箱拆螺丝保留旧版账号进度和奖励', async () => {
    const state = () => scalar('public.screw_sort_state()')
    const legacy = (level, moves) => scalar('public.screw_sort_complete($1,$2)', [level, moves])
    const complete = (level, moves) => scalar('public.screw_sort_complete_v2($1,$2)', [level, moves])
    const gamePoints = async () => (await scalar('public.my_points_summary()')).game
    const solutions = threeBoxSolutions
    const reject = async (action, error) => {
      await db.exec('savepoint expected_error')
      await assert.rejects(action(), error)
      await db.exec('rollback to savepoint expected_error')
      await db.exec('release savepoint expected_error')
    }

    await db.exec('begin')
    try {
      await login('authenticated', user)
      for (const [index, moves] of legacySolutions.entries()) {
        assert.deepEqual(await legacy(index + 1, moves), { completed: index + 1, awarded: 3 })
      }
      assert.equal(await gamePoints(), 15)

      await login('postgres')
      await applyMigration(upgradeFile)
      await login('anon')
      await reject(() => complete(1, solutions[0]), /permission denied/)

      await login('authenticated', user)
      assert.deepEqual(await state(), { completed: 5 })
      assert.deepEqual(await complete(5, solutions[4]), { completed: 5, awarded: 0 })
      assert.equal(await gamePoints(), 15)
      await reject(() => complete(7, solutions[6]), /请先完成前一关/)
      await reject(() => legacy(6, solutions[5]), /关卡不存在/)
      await reject(() => complete(9, []), /关卡不存在/)
      for (const [index, moves] of solutions.entries()) {
        if (index < 5) continue
        const level = index + 1
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 3 })
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 0 })
      }
      assert.equal(await gamePoints(), 24)
      assert.deepEqual(await state(), { completed: 8 })
      assert.deepEqual(await legacy(5, legacySolutions[4]), { completed: 8, awarded: 0 })

      await login('authenticated', second)
      assert.deepEqual(await state(), { completed: 0 })
      assert.deepEqual(await legacy(1, legacySolutions[0]), { completed: 1, awarded: 3 })
      assert.deepEqual(await complete(1, solutions[0]), { completed: 1, awarded: 0 })
      const coveredFirst = ['a1', ...solutions[1].filter(id => id !== 'a1')]
      await reject(() => complete(2, coveredFirst), /通关记录无效/)
      assert.deepEqual(await complete(2, solutions[1]), { completed: 2, awarded: 3 })
      const overflow = 'a3 b3 d1 e1 e3'.split(' ')
      const overflowingMoves = [...overflow, ...solutions[2].filter(id => !overflow.includes(id))]
      await reject(() => complete(3, overflowingMoves), /通关记录无效/)
      assert.deepEqual(await state(), { completed: 2 })
      assert.equal(await gamePoints(), 6)
      for (const [index, moves] of solutions.slice(2).entries()) {
        const level = index + 3
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 3 })
      }
      assert.deepEqual(await state(), { completed: 8 })
      assert.equal(await gamePoints(), 24)
    } finally {
      await db.exec('rollback')
      await login('postgres')
    }
  })

  for (const file of migrationFiles.slice(upgradeIndex, geometryIndex)) await applyMigration(file)

  const geometrySolutions = [
    'a1 a2 a3 b1 b2 b3 c2 c1 d2 d1 e1 e2',
    'a3 b1 b2 b3 a1 a2 c1 c2 c3 d1 d2 d3',
    'a3 b1 b2 b3 a1 a2 c1 c3 c4 d1 d2 c2 e1 e2 e3',
    'a3 b3 c1 c2 b1 b2 a1 d1 d3 d4 e1 a2 e2 d2 f1 f2 f3 f4',
    'a3 b3 c1 c2 b1 b2 a1 a2 d1 d3 d4 e1 e2 d2 f2 f1 f3 f4 g1 g2 g3',
    'a3 b3 c1 c2 b1 d3 d4 e1 f3 g2 b2 a1 a2 d1 e2 d2 g1 g3 f1 f2 h1 h2 h3 h4',
    'a3 b3 c2 d1 d2 c1 b1 b2 a1 a2 e1 e3 f1 e4 f2 e2 g1 g2 g3 g4 i1 h3 i3 j1 j2 i2 h1 h2 j3 j4',
    'b3 c2 d1 e1 e3 e4 g4 f1 g1 h1 d2 g3 j1 f2 j3 e2 k2 k3 c1 l2 b1 b2 a1 a2 a3 h2 g2 j2 i1 k1 i2 i3 l1',
  ].map(solution => solution.split(' '))

  await t.test('新版板件按客户端几何校验，三代客户端共享进度和奖励', async () => {
    const state = () => scalar('public.screw_sort_state()')
    const legacy = (level, moves) => scalar('public.screw_sort_complete($1,$2)', [level, moves])
    const threeBox = (level, moves) => scalar('public.screw_sort_complete_v2($1,$2)', [level, moves])
    const complete = (level, moves) => scalar('public.screw_sort_complete_v3($1,$2)', [level, moves])
    const gamePoints = async () => (await scalar('public.my_points_summary()')).game
    const solutions = geometrySolutions
    const reject = async (action, error) => {
      await db.exec('savepoint expected_error')
      await assert.rejects(action(), error)
      await db.exec('rollback to savepoint expected_error')
      await db.exec('release savepoint expected_error')
    }

    await db.exec('begin')
    try {
      await login('authenticated', user)
      assert.deepEqual(await legacy(1, legacySolutions[0]), { completed: 1, awarded: 3 })
      assert.deepEqual(await threeBox(2, threeBoxSolutions[1]), { completed: 2, awarded: 3 })

      await login('postgres')
      await applyMigration(geometryFile)
      for (const [index, moves] of solutions.entries()) {
        assert.equal(await scalar('private.screw_sort_is_win_v3($1,$2)', [index + 1, moves]), true)
      }

      await login('anon')
      await reject(() => complete(1, solutions[0]), /permission denied/)

      await login('authenticated', user)
      assert.deepEqual(await state(), { completed: 2 })
      assert.deepEqual(await complete(2, solutions[1]), { completed: 2, awarded: 0 })
      assert.equal(await gamePoints(), 6)
      await reject(() => complete(4, solutions[3]), /请先完成前一关/)
      const overflow = 'a3 b3 d1 e1 e3'.split(' ')
      await reject(() => complete(3, [...overflow, ...solutions[2].filter(id => !overflow.includes(id))]), /通关记录无效/)
      assert.equal(await gamePoints(), 6)
      assert.deepEqual(await complete(3, solutions[2]), { completed: 3, awarded: 3 })
      assert.deepEqual(await threeBox(3, threeBoxSolutions[2]), { completed: 3, awarded: 0 })
      assert.deepEqual(await threeBox(4, threeBoxSolutions[3]), { completed: 4, awarded: 3 })
      assert.deepEqual(await legacy(5, legacySolutions[4]), { completed: 5, awarded: 3 })
      for (const [index, moves] of solutions.slice(5).entries()) {
        const level = index + 6
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 3 })
      }
      assert.equal(await gamePoints(), 24)
      assert.deepEqual(await state(), { completed: 8 })

      await login('authenticated', second)
      assert.deepEqual(await state(), { completed: 0 })
      await reject(() => threeBox(1, solutions[0]), /通关记录无效/)
      await reject(() => complete(1, threeBoxSolutions[0]), /通关记录无效/)
      for (const [index, moves] of solutions.entries()) {
        const level = index + 1
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 3 })
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 0 })
      }
      assert.deepEqual(await state(), { completed: 8 })
      assert.equal(await gamePoints(), 24)
    } finally {
      await db.exec('rollback')
      await login('postgres')
    }
  })

  for (const file of migrationFiles.slice(geometryIndex, campaignIndex)) await applyMigration(file)

  await t.test('百关盘面与客户端一致，旧版账号续关且每关奖励只结算一次', async () => {
    const state = () => scalar('public.screw_sort_state()')
    const legacy = (level, moves) => scalar('public.screw_sort_complete($1,$2)', [level, moves])
    const threeBox = (level, moves) => scalar('public.screw_sort_complete_v2($1,$2)', [level, moves])
    const geometry = (level, moves) => scalar('public.screw_sort_complete_v3($1,$2)', [level, moves])
    const complete = (level, moves) => scalar('public.screw_sort_complete_v4($1,$2)', [level, moves])
    const gamePoints = async () => (await scalar('public.my_points_summary()')).game
    const fixture = new URL('./fixtures/screw-sort-campaign.json', import.meta.url)
    const solutions = JSON.parse(await readFile(fixture, 'utf8')).map(solution => solution.split(' '))
    assert.equal(levels.length, 100)
    assert.equal(solutions.length, levels.length)
    const reject = async (action, error) => {
      await db.exec('savepoint expected_error')
      await assert.rejects(action(), error)
      await db.exec('rollback to savepoint expected_error')
      await db.exec('release savepoint expected_error')
    }

    await db.exec('begin')
    try {
      await login('authenticated', user)
      for (const [index, moves] of geometrySolutions.entries()) {
        assert.deepEqual(await geometry(index + 1, moves), { completed: index + 1, awarded: 3 })
      }
      assert.equal(await gamePoints(), 24)

      await login('postgres')
      await applyMigration(campaignFile)
      for (const [index, level] of levels.entries()) {
        const start = startGame(level)
        const screws = Object.fromEntries(getScrews(level).map(screw => [
          screw.id,
          {
            color: screw.color,
            blockers: level.plates.flatMap(plate => {
              const remaining = plate.screws.map(({ id }) => id)
              return isCovered(level, { ...start, remaining }, screw) ? remaining : []
            }),
          },
        ]))
        assert.deepEqual(await scalar('private.screw_sort_layout_v4($1)', [index + 1]), { queue: level.queue, screws })
        const moves = solutions[index]
        assert.equal(moves.reduce((game, id) => removeScrew(level, game, id), start).status, 'won')
        assert.equal(await scalar('private.screw_sort_is_win_v4($1,$2)', [index + 1, moves]), true)
      }

      await login('anon')
      await reject(() => complete(1, solutions[0]), /permission denied/)

      await login('authenticated', user)
      assert.deepEqual(await state(), { completed: 8 })
      assert.deepEqual(await complete(5, solutions[4]), { completed: 8, awarded: 0 })
      assert.equal(await gamePoints(), 24)
      await reject(() => legacy(6, solutions[5]), /关卡不存在/)
      await reject(() => threeBox(9, solutions[8]), /关卡不存在/)
      await reject(() => geometry(9, solutions[8]), /关卡不存在/)
      await reject(() => complete(101, []), /关卡不存在/)
      await reject(() => complete(10, solutions[9]), /请先完成前一关/)
      for (const [index, moves] of solutions.slice(8, 99).entries()) {
        const level = index + 9
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 3 })
      }
      const lastLevel = levels[99]
      const overflow = 'f1 g3 s2 s7 s8'.split(' ')
      assert.equal(overflow.reduce((game, id) => removeScrew(lastLevel, game, id), startGame(lastLevel)).status, 'lost')
      await reject(() => complete(100, [...overflow, ...solutions[99].filter(id => !overflow.includes(id))]), /通关记录无效/)
      assert.deepEqual(await state(), { completed: 99 })
      assert.equal(await gamePoints(), 297)
      assert.deepEqual(await complete(100, solutions[99]), { completed: 100, awarded: 3 })
      assert.deepEqual(await state(), { completed: 100 })
      assert.deepEqual(await complete(100, solutions[99]), { completed: 100, awarded: 0 })
      assert.deepEqual(await geometry(8, geometrySolutions[7]), { completed: 100, awarded: 0 })
      assert.equal(await gamePoints(), 300)

      await login('authenticated', second)
      assert.deepEqual(await state(), { completed: 0 })
      assert.equal(await gamePoints(), 0)
      assert.deepEqual(await legacy(1, legacySolutions[0]), { completed: 1, awarded: 3 })
      assert.deepEqual(await threeBox(2, threeBoxSolutions[1]), { completed: 2, awarded: 3 })
      for (const [index, moves] of solutions.slice(2, 5).entries()) {
        const level = index + 3
        assert.deepEqual(await complete(level, moves), { completed: level, awarded: 3 })
      }
      assert.deepEqual(await state(), { completed: 5 })
      assert.equal(await gamePoints(), 15)

      await login('postgres')
      assert.equal(await scalar(
        "(select count(*)::int from private.points_ledger where user_id = $1 and event like 'screw-sort:%')",
        [user],
      ), 100)
    } finally {
      await db.exec('rollback')
      await login('postgres')
    }
  })

  for (const file of migrationFiles.slice(campaignIndex)) await applyMigration(file)

  await t.test('五子棋保留棋局、限制落子权限并原子结算胜负与连胜', async () => {
    const state = () => scalar('public.gomoku_state()')
    const start = () => scalar('public.gomoku_start()')
    const move = (id, ply, cell) => scalar('public.gomoku_move($1,$2,$3)', [id, ply, cell])
    const rankings = () => scalar('public.gomoku_rankings()')
    const blank = () => Array(225).fill(0)
    const reject = async (action, error) => {
      await db.exec('savepoint expected_error')
      await assert.rejects(action(), error)
      await db.exec('rollback to savepoint expected_error')
      await db.exec('release savepoint expected_error')
    }
    const seedBoard = async (id, board) => {
      await login('postgres')
      await db.query('update private.gomoku_players set board=$2, ply=$3 where game_id=$1', [
        id, board, board.filter(Boolean).length,
      ])
      await login('authenticated', user)
    }

    await db.exec('begin')
    try {
      await login('anon')
      assert.deepEqual(await rankings(), [])
      await reject(start, /permission denied/)
      await reject(state, /permission denied/)
      await reject(() => move(randomUUID(), 0, 112), /permission denied/)

      await login('authenticated', user)
      assert.deepEqual(await state(), { id: null, board: blank(), status: 'idle', streak: 0, best: 0 })
      const first = await start()
      assert.deepEqual(await start(), first)
      const opening = await move(first.id, 0, 112)
      assert.equal(opening.board[112], 1)
      assert.equal(opening.board.filter(cell => cell === 2).length, 1)
      assert.deepEqual(await move(first.id, 0, 113), opening)
      await reject(() => move(first.id, 2, 112), /空位/)
      assert.deepEqual(await state(), opening)
      await reject(() => db.query('select * from private.gomoku_players'), /permission denied/)

      await login('authenticated', second)
      assert.equal((await move(first.id, 2, 113)).status, 'idle')
      assert.deepEqual(await rankings(), [])
      await login('authenticated', user)

      // Black must win along the same row and receive exactly one ledger entry.
      const winBoard = blank()
      for (const cell of [0, 1, 2, 3]) winBoard[cell] = 1
      for (const cell of [15, 18, 21, 24]) winBoard[cell] = 2
      await seedBoard(first.id, winBoard)
      const win = await move(first.id, 8, 4)
      assert.deepEqual([win.status, win.streak, win.best], ['win', 1, 1])
      assert.deepEqual(await move(first.id, 8, 4), win)
      assert.equal((await scalar('public.my_points_summary()')).game, 5)
      const reward = (await scalar("public.my_points_history(null, 'game')")).rows
      assert.deepEqual(reward.map(({amount, reason}) => [amount, reason]), [[5, '五子棋胜利']])
      assert.equal((await rankings())[0].best, 1)

      const next = await start()
      assert.notEqual(next.id, first.id)
      assert.equal(next.streak, 1)
      assert.deepEqual(await move(first.id, 8, 4), next)
      await seedBoard(next.id, winBoard)
      const twoWins = await move(next.id, 8, 4)
      assert.deepEqual([twoWins.status, twoWins.streak, twoWins.best], ['win', 2, 2])

      const lossGame = await start()
      const lossBoard = winBoard.map(cell => cell === 0 ? 0 : 3 - cell)
      await seedBoard(lossGame.id, lossBoard)
      const loss = await move(lossGame.id, 8, 112)
      assert.equal(loss.board[4], 2)
      assert.deepEqual([loss.status, loss.streak, loss.best], ['loss', 0, 2])

      const another = await start()
      await seedBoard(another.id, winBoard)
      await move(another.id, 8, 4)
      const drawGame = await start()
      const drawBoard = Array.from({ length: 225 }, (_, cell) =>
        (Math.floor(cell / 15) + Math.floor((cell % 15) / 2)) % 2 + 1)
      drawBoard[0] = 0
      await seedBoard(drawGame.id, drawBoard)
      const draw = await move(drawGame.id, 224, 0)
      assert.deepEqual([draw.status, draw.streak, draw.best], ['draw', 0, 2])
      assert.equal((await scalar('public.my_points_summary()')).game, 15)

      await login('anon')
      const [entry] = await rankings()
      assert.deepEqual(Object.keys(entry).sort(), ['best', 'nickname', 'short_id'])
      assert.equal(entry.best, 2)
    } finally {
      await db.exec('rollback')
      await login('postgres')
    }
  })

  await t.test('钓鱼收藏只合并本人图鉴，鱼种去重并按服务端白名单计分', async () => {
    const sync = ids => scalar('public.fishing_sync_collection($1::text[])', [ids])
    const rankings = () => scalar('public.fishing_rankings()')

    await login('anon')
    assert.deepEqual(await rankings(), [])
    await assert.rejects(sync(['goldfish']), /permission denied/)

    await login('authenticated', user)
    const initial = ['goldfish', 'koi', 'moon', 'rainbow']
    const discovered = [...initial].sort()
    assert.deepEqual(await sync([...initial, 'goldfish']), discovered)
    assert.deepEqual(await sync(initial), discovered)
    assert.deepEqual(await sync([]), discovered)
    for (const invalid of [null, ['golden', 'unknown'], [null], Array(25).fill('koi')]) {
      await assert.rejects(sync(invalid), /无效鱼种/)
    }
    await assert.rejects(scalar("public.fishing_sync_collection(array[['goldfish'],['koi']])"), /无效鱼种/)
    assert.deepEqual(await sync([]), discovered)
    await assert.rejects(db.query('select * from private.fishing_collection'), /permission denied/)
    assert.equal((await scalar('public.my_points_summary()')).game, 0)
    assert.deepEqual((await rankings()).map(({points, species_count}) => [points, species_count]), [[19, 4]])

    await login('authenticated', second)
    assert.deepEqual(await sync([]), [])
    assert.deepEqual(await sync(['golden']), ['golden'])
    await login('authenticated', user)
    assert.deepEqual(await sync([]), discovered)
    const allSpecies = [
      'goldfish', 'minnow', 'guppy', 'bluegill', 'perch', 'carp', 'bubble',
      'koi', 'betta', 'glass', 'butterfly', 'angelfish', 'cherry',
      'moon', 'flame', 'phantom', 'royal', 'clown', 'mint', 'aurora',
      'rainbow', 'golden', 'cyber', 'star',
    ]
    assert.deepEqual(await sync(allSpecies), [...allSpecies].sort())
    await login('anon')
    const publicRankings = await rankings()
    assert.deepEqual(publicRankings.map(({points, species_count}) => [points, species_count]), [[100, 24], [10, 1]])
    assert.deepEqual(Object.keys(publicRankings[0]).sort(), ['nickname', 'points', 'short_id', 'species_count'])
    await login('postgres')
  })

  await t.test('四个榜单按上海自然周期统计，并列与翻页使用同一周期', async () => {
    await db.exec('begin')
    try {
      const add = (member, category, day, points, event, detail = {}) => scalar(
        "private.add_points($1,$2,$3,$4,$5,'ranking test',$6)",
        [member, category, day, points, event, JSON.stringify(detail)],
      )
      await add(user, 'checkin', '2026-11-29', 10, 'checkin-sunday', { rank: 1 })
      await add(user, 'checkin', '2026-11-30', 1, 'checkin-monday', { rank: 6 })
      await add(second, 'checkin', '2026-11-30', 1, 'checkin-second', { rank: 7 })
      await add(second, 'checkin', '2026-12-01', 10, 'checkin-december', { rank: 1 })
      await add(user, 'story', '2026-11-30', 5, 'story-post', { kind: 'post' })
      await add(user, 'story', '2026-11-30', 1, 'story-like', { kind: 'like' })
      await add(user, 'story', '2026-11-30', -1, 'story-unlike', { original_event: 'story-like' })
      await add(second, 'story', '2026-12-01', 5, 'story-december', { kind: 'post' })
      await add(user, 'game', '2026-11-30', 4, 'game-monday', { minutes: 61 })
      await add(second, 'game', '2026-12-01', 4, 'game-tuesday', { minutes: 119 })
      await login('authenticated', second)

      const ranking = (board, period, day = '2026-11-30', cursor = null, limit = 20) =>
        scalar('public.get_rankings($1,$2,$3,$4,$5)', [board, day, cursor, limit, period])
      const expected = {
        total: { day: [10, 1], week: [20, 10], month: [20, 1], all: [20, 20] },
        checkin: { day: [1, 1], week: [11, 1], month: [11, 1], all: [11, 11] },
        story: { day: [5], week: [5, 5], month: [5], all: [5, 5] },
        game: { day: [4], week: [4, 4], month: [4], all: [4, 4] },
      }
      for (const [board, periods] of Object.entries(expected)) {
        for (const [period, points] of Object.entries(periods)) {
          assert.deepEqual((await ranking(board, period)).rows.map(row => row.points), points, `${board} ${period}`)
        }
      }
      const monday = await ranking('checkin', 'day')
      assert.deepEqual(monday.rows.map(row => row.rank), [6, 7])
      assert.equal((await scalar("public.get_rankings('checkin','2026-11-30')")).mine.rank, 7)
      assert.equal((await ranking('checkin', 'week')).mine.checkin_days, 2)
      const weekly = await ranking('game', 'week', '2026-12-02', null, 1)
      assert.deepEqual([weekly.start_day, weekly.end_day], ['2026-11-30', '2026-12-06'])
      assert.equal(weekly.mine.minutes, 119)
      const next = await ranking('game', 'week', null, weekly.next_cursor, 1)
      assert.deepEqual([weekly.rows[0].rank, next.rows[0].rank], [1, 1])
      assert.notEqual(weekly.rows[0].short_id, next.rows[0].short_id)
      assert.equal(next.next_cursor, null)
      const monthly = await ranking('total', 'month')
      assert.deepEqual([monthly.start_day, monthly.end_day], ['2026-11-01', '2026-11-30'])
      await login('anon')
      assert.equal((await ranking('total', 'all')).mine, null)
      await assert.rejects(ranking('game', 'month', null, weekly.next_cursor), /Cursor does not match/)
    } finally {
      await db.exec('rollback')
    }
  })

  await t.test('改公开昵称和开放读权限', async () => {
    await login('anon')
    assert.deepEqual((await scalar('public.get_rankings()')).rows,[])
    await assert.rejects(scalar("public.update_my_nickname('不应改名')"))
    await login('authenticated',user)
    await scalar("public.update_my_nickname('正在加载的水母')")
    assert.equal((await db.query('select nickname from public.profiles where id=$1',[user])).rows[0].nickname,'正在加载的水母')
    await assert.rejects(scalar('public.admin_overview()'))
    await assert.rejects(scalar('public.claim_auto_review_task()'))
  })

  await t.test('头像只允许可发布的本人上传和覆盖，访客可查询当前版本', async () => {
    await login('postgres')
    const shortId = await scalar('(select short_id from public.profiles where id=$1)', [user])
    const otherId = await scalar('(select short_id from public.profiles where id=$1)', [second])
    const path = `${shortId}.jpg`
    const firstVersion = randomUUID(), secondVersion = randomUUID()
    const versions = () => scalar('public.get_avatar_versions($1)', [[shortId, otherId, shortId]])
    const upload = (name, version) => db.query(`
      insert into storage.objects (bucket_id,name,version) values ('avatars',$1,$2)
      on conflict (bucket_id,name) do update set version = excluded.version
    `, [name, version])
    assert.deepEqual(await scalar("(select to_jsonb(b) - 'id' - 'name' from storage.buckets b where id='avatars')"), {
      public: true, file_size_limit: 262144, allowed_mime_types: ['image/jpeg'],
    })
    await login('anon')
    assert.deepEqual(await versions(), {})
    await assert.rejects(upload(path, firstVersion), /permission denied/)
    await login('authenticated', user)
    await assert.rejects(upload(`${otherId}.jpg`, firstVersion), /row-level security/)
    await assert.rejects(upload(`${shortId}/another.jpg`, firstVersion), /row-level security/)
    await upload(path, firstVersion)
    await login('anon')
    assert.deepEqual(await versions(), { [shortId]: firstVersion })
    await login('authenticated', second)
    await assert.rejects(upload(path, secondVersion), /row-level security/)
    assert.equal((await db.query("select name from storage.objects where bucket_id='avatars'")).rowCount, 0)
    await login('authenticated', user)
    await upload(path, secondVersion)
    assert.deepEqual(await versions(), { [shortId]: secondVersion })

    await login('postgres')
    await db.query("insert into private.member_restrictions(user_id,reason) values ($1,'暂停发布')", [user])
    try {
      await login('authenticated', user)
      await assert.rejects(upload(path, firstVersion), /row-level security/)
      assert.deepEqual(await versions(), { [shortId]: secondVersion })
    } finally {
      await login('postgres')
      await db.query('delete from private.member_restrictions where user_id = $1', [user])
      await db.query("delete from storage.objects where bucket_id='avatars' and name=$1", [path])
    }
  })

  await t.test('发帖、点赞、举报下架及恢复共用一份账本', async () => {
    await login('authenticated',user)
    const request = randomUUID()
    const publish = () => scalar("public.publish_story('午休排班','同事把工位上的绿萝也排进了午休值班表。',$1)",[request])
    const post = await publish()
    assert.deepEqual(await publish(),post)
    await login('authenticated',second)
    const like = randomUUID()
    const react = () => scalar('public.set_story_like($1,true,$2)',[post.id,like])
    await react()
    assert.equal((await react()).like_count,1)
    const report = await scalar("public.report_content('story',$1,'请核查内容')",[post.id])
    assert.equal((await scalar('public.get_rankings()')).rows[0].points,6)
    await login('authenticated',admin)
    const removeKey=randomUUID()
    const remove=()=>scalar("public.admin_review_report($1,1,'remove','审核下架',$2)",[report,removeKey])
    await remove()
    await remove()
    assert.equal(await scalar('public.get_story($1)',[post.id]),null)
    assert.equal((await scalar('public.get_rankings()')).rows.length,0)
    await scalar("public.admin_review_report($1,2,'restore','复核恢复',$2)",[report,randomUUID()])
    assert.equal((await scalar('public.get_rankings()')).rows[0].points,6)
    await login('authenticated',second)
    await scalar('public.set_story_like($1,false,$2)',[post.id,randomUUID()])
    assert.equal((await scalar('public.get_rankings()')).rows[0].points,5)
  })

  await t.test('聊天重试去重和匿名读', async () => {
    await login('authenticated',second)
    const id=randomUUID()
    const send=()=>scalar("public.chat_send($1,'text','午饭吃什么？',null)",[id])
    await send()
    await send()
    await login('anon')
    assert.equal((await scalar('public.chat_page()')).messages.length,1)
    await assert.rejects(send())
  })

  await t.test('八种公屏表情可发送和读取，拒绝未登记的表情', async () => {
    const stickers = ['received', 'refill', 'melon', 'nap', 'game_on', 'cheer', 'slacking', 'clock_out']
    const send = (request, sticker) => scalar("public.chat_send($1,'sticker',null,$2)", [request, sticker])
    for (const sticker of stickers) {
      await login('postgres')
      await db.query("update private.chat_messages set created_at = now() - interval '3 seconds' where author_id = $1", [user])
      await login('authenticated', user)
      const request = randomUUID()
      const receipt = await send(request, sticker)
      assert.equal(receipt.message.sticker_id, sticker)
      assert.deepEqual(await send(request, sticker), receipt)
    }
    await assert.rejects(send(randomUUID(), 'unregistered'), /消息类型或表情包无效/)
    await assert.rejects(send(randomUUID(), null), /消息类型或表情包无效/)
    await login('anon')
    const page = await scalar('public.chat_page()')
    assert.deepEqual(page.messages.filter(message => message.kind === 'sticker').map(message => message.sticker_id), stickers)
  })

  await t.test('私有凭证、验证、单据修订和审核冲销', async () => {
    await login('authenticated',user)
    const [path] = await scalar('public.prepare_game_upload($1::jsonb)',[JSON.stringify([{type:'image/png',size:500}])])
    await db.query("insert into storage.objects (bucket_id,name,owner_id,metadata) values ('game-evidence',$1,$2,$3::jsonb)",[path,user,JSON.stringify({size:500,mimetype:'image/png'})])
    const args=[66,[path],randomUUID()]
    const submit=()=>scalar("public.submit_game_claim((now() at time zone 'Asia/Shanghai')::date,$1,$2::text[],$3)",args)
    await assert.rejects(submit())
    await assert.rejects(scalar("public.verify_game_object($1,$2,'image/png',500)",[user,path]))
    await login('service_role')
    assert.equal(await scalar("public.verify_game_object($1,$2,'image/jpeg',500)",[user,path]),false)
    assert.equal(await scalar("public.verify_game_object($1,$2,'image/png',500)",[user,path]),true)
    await login('authenticated',user)
    const claim=await submit()
    assert.equal((await submit()).id,claim.id)
    assert.equal((await scalar('public.my_points_summary()')).game,0)
    await login('authenticated',second)
    assert.equal((await db.query('select * from public.game_claims')).rows.length,0)
    assert.equal((await db.query('select * from storage.objects')).rows.length,0)
    await login('authenticated',admin)
    const key=randomUUID()
    const approve=()=>scalar("public.review_game_claim($1,1,'approve','核对截图',$2)",[claim.id,key])
    assert.equal((await approve()).points_delta,4)
    await approve()
    assert.equal((await scalar("public.get_rankings('total')")).rows[0].points,9)
    await scalar("public.review_game_claim($1,1,'revoke','时长需更正',$2)",[claim.id,randomUUID()])
    assert.equal((await scalar("public.get_rankings('total')")).rows[0].points,5)
    await login('postgres')
    await db.query("update public.game_claims set decision_at=now()-interval '31 days' where id=$1",[claim.id])
    await login('service_role')
    assert.deepEqual(await scalar('public.claim_expired_game_objects()'),[path])
    await scalar('public.finish_game_object_cleanup($1::text[])',[[path]])
  })
})
