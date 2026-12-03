import test from 'node:test'
import assert from 'node:assert/strict'
import { applyFisheryAction as apply, canBuy, collectionScore, discoveredFish, drawFish, FISH, newFishery } from '../src/features/fishing/model.ts'

const catchFish = (save, id) => apply(save, { type: 'catch', id, revision: save.revision })
const resolveCatch = (save, type) => apply(save, { type, token: save.pending.token })

test('图鉴记录捕获，重复操作及旧轮次不能重复取得金币', () => {
  const start = newFishery()
  const first = catchFish(start, 'minnow')
  const firstToken = first.pending.token
  assert.equal(first.seen.minnow, 1)
  assert.equal(catchFish(first, 'golden'), null)

  const sold = resolveCatch(first, 'sell')
  assert.equal(sold.coins, 8)
  assert.equal(apply(sold, { type: 'sell', token: firstToken }), null)
  assert.equal(apply(sold, { type: 'catch', id: 'minnow', revision: start.revision }), null)
  assert.equal(catchFish(sold, 'unknown'), null)

  const second = catchFish(sold, 'minnow')
  assert.equal(second.seen.minnow, 2)
  assert.equal(apply(second, { type: 'sell', token: firstToken }), null)
  assert.equal(resolveCatch(second, 'keep').coins, 8)
})

test('鱼缸容量受等级约束，同种鱼也能单独出售', () => {
  let save = newFishery()
  for (let i = 0; i < 5; i++) save = resolveCatch(catchFish(save, 'minnow'), 'keep')
  save = catchFish(save, 'rainbow')
  assert.equal(resolveCatch(save, 'keep'), null)
  const [first, second] = save.tank
  save = apply(save, { type: 'sellFromTank', token: first.token })
  assert.equal(save.coins, 8)
  assert.equal(save.tank[0].token, second.token)
  assert.equal(apply(save, { type: 'sellFromTank', token: first.token }), null)
  assert.equal(resolveCatch(save, 'keep').tank.length, 5)
})

test('商店校验金币、升级顺序与唯一购买', () => {
  const buy = (save, id) => apply(save, { type: 'buy', id })
  const start = { ...newFishery(), coins: 500 }
  assert.equal(canBuy(start, 'rod2'), false)
  assert.equal(buy(start, 'tank2'), null)
  assert.equal(buy(newFishery(), 'rod1'), null)
  const rod1 = buy(start, 'rod1')
  assert.equal(rod1.coins, 455)
  assert.equal(buy(rod1, 'rod1'), null)
  const rod2 = buy(rod1, 'rod2')
  const tank2 = buy(buy(rod2, 'tank1'), 'tank2')
  const decorated = buy(tank2, 'coral')
  assert.deepEqual([decorated.rod, decorated.tankLevel, decorated.decorations], [2, 2, ['coral']])
  assert.equal(decorated.coins, 110)
  assert.equal(buy(decorated, 'coral'), null)
  assert.equal(buy(decorated, 'typo'), null)
})

test('图鉴收录 24 个唯一鱼种，升级鱼竿提高高阶鱼种概率', t => {
  assert.equal(new Set(FISH.map(fish => fish.id)).size, 24)
  const rarityCounts = ['普通', '稀有', '史诗', '传说'].map(rarity =>
    FISH.filter(fish => fish.rarity === rarity).length)
  assert.deepEqual(rarityCounts, [7, 6, 7, 4])
  assert.deepEqual(
    FISH.filter(fish => ['rainbow', 'golden', 'cyber'].includes(fish.id)).map(fish => fish.rarity),
    ['传说', '传说', '传说'],
  )
  t.mock.method(Math, 'random', () => 0.96)
  assert.equal(drawFish(0).rarity, '史诗')
  assert.equal(drawFish(1).rarity, '史诗')
  assert.equal(drawFish(2).rarity, '传说')
})

test('合并图鉴时每种鱼只计一次，且不改写本机钓获次数', () => {
  const seen = { goldfish: 7, koi: 2, mint: 0, unknown: 3 }
  const discoveries = discoveredFish(seen, ['goldfish', 'star', 'star', 'unknown'])
  assert.deepEqual(discoveries, ['goldfish', 'koi', 'star'])
  assert.deepEqual(seen, { goldfish: 7, koi: 2, mint: 0, unknown: 3 })
  assert.equal(collectionScore(['goldfish', 'koi', 'star', 'star']), 14)
  assert.equal(collectionScore(FISH.map(fish => fish.id)), 100)
})
