import test from 'node:test'
import assert from 'node:assert/strict'
import { chooseEvent, chooseRoute, chooseUpgrade, EQUIPMENT, isRun, newRun, returnHome, step, TICK_MS, useSkill } from '../src/features/deep-sea/engine.ts'

const roundTrip = run => JSON.parse(JSON.stringify(run))

test('航线和奖励由局内种子决定，刷新后保持同一局', () => {
  assert.equal(EQUIPMENT.length, 20)
  assert.equal(new Set(EQUIPMENT.map(item => item.id)).size, 20)
  let run = newRun(19)
  assert.equal(run.routes.length, 3)
  assert.ok(isRun(run))
  assert.equal(chooseRoute(run, 'unknown'), run)
  run = chooseRoute(run, 'reef')
  assert.equal(returnHome(run), run)
  for (let i = 0; i < 8; i++) run = step(run)
  assert.equal(run.phase, 'combat')
  const saved = roundTrip(run)
  assert.ok(isRun(saved))
  let resumed = saved
  while (run.phase === 'combat') {
    run = step(run)
    resumed = step(resumed)
    assert.deepEqual(resumed, run)
  }
  assert.equal(run.phase, 'reward')
  assert.equal(run.upgrades.length, 3)
  assert.ok(isRun(run))
  assert.ok(run.tick * TICK_MS >= 8000)
  const upgraded = chooseUpgrade(run, run.upgrades[0].id)
  assert.equal(upgraded.depth, 2)
  assert.equal(upgraded.equipment.length, 1)
  assert.equal(chooseUpgrade(upgraded, run.upgrades[0].id), upgraded)
  assert.equal(isRun({ ...saved, player: { ...saved.player, hp: Infinity } }), false)
})

test('货仓增压随货物变化，护盾构筑反击并缩短技能冷却', () => {
  const combat = chooseRoute(newRun(1), 'reef')
  const pressure = { ...combat, salvage: 75, equipment: ['scanner'] }
  assert.equal(combat.enemy.hp - step(pressure).enemy.hp, combat.player.attack + 6)
  const defensive = { ...combat, equipment: ['guard', 'prism', 'relay'] }
  const shielded = useSkill(defensive, 'shield')
  assert.equal(shielded.player.shield, 21)
  assert.equal(shielded.cooldowns.shield, 3)
  assert.equal(useSkill(shielded, 'shield'), shielded)
  const next = step(shielded)
  assert.equal(next.enemy.hp, combat.enemy.hp - combat.player.attack - 5)
  assert.equal(next.cooldowns.shield, 2)
})

test('维修、宝藏和商人只可完成一次，跨阶段不可重复结算', () => {
  const firstBattle = chooseRoute(newRun(1), 'reef')
  let run = firstBattle
  while (run.phase === 'combat') run = step(run)
  run = chooseUpgrade(run, run.upgrades[0].id)
  const repair = chooseRoute(run, 'repair')
  const repaired = chooseEvent(repair, 'patch')
  assert.ok(repaired.player.hp > repair.player.hp)
  assert.equal(chooseEvent(repaired, 'patch'), repaired)
  const treasure = chooseRoute(repaired, 'treasure')
  const salvaged = chooseEvent(treasure, 'safe')
  assert.ok(salvaged.salvage > treasure.salvage)
  assert.equal(chooseEvent(salvaged, 'safe'), salvaged)
  const market = chooseRoute(salvaged, 'market')
  assert.equal(chooseEvent({ ...market, salvage: 0 }, 'trade').phase, 'event')
  const traded = chooseEvent(market, 'trade')
  assert.equal(traded.equipment.length, market.equipment.length + 1)
  assert.equal(traded.salvage, market.salvage - market.event.options[0].cost)
  const boss = chooseRoute(traded, 'boss-front')
  assert.equal(boss.enemy.id, 'angler')
  assert.equal(useSkill(boss, 'escape'), boss)
})

test('紧急脱离、主动返航和阵亡各按规则结算', () => {
  const battle = { ...chooseRoute(newRun(42), 'reef'), salvage: 33 }
  const escaped = useSkill(battle, 'escape')
  assert.deepEqual([escaped.phase, escaped.depth, escaped.salvage], ['route', 2, 22])
  const returned = returnHome(escaped)
  assert.deepEqual([returned.result, returned.banked, returned.salvage], ['returned', 22, 0])
  assert.equal(returnHome(returned), returned)
  assert.ok(isRun(returned))
  const lost = step({ ...battle, player: { ...battle.player, hp: 1 } })
  assert.deepEqual([lost.result, lost.banked, lost.salvage], ['lost', 0, 0])
  assert.ok(isRun(lost))
})

const priorities = ['foam', 'relay', 'prism', 'guard', 'hull', 'welder', 'cannon', 'scanner', 'ram',
  'charge', 'bandage', 'capacitor', 'igniter', 'core', 'extinguisher', 'drill', 'reactor', 'hook', 'sling', 'jet']

function simulate(seed, active, risk = 0) {
  let run = newRun(seed)
  const bosses = []
  for (let turns = 0; turns < 900 && run.phase !== 'ended'; turns++) {
    assert.ok(isRun(run))
    if (run.phase === 'route') {
      const repair = run.routes.find(route => route.kind === 'repair')
      const bossesOnRoute = run.routes.filter(route => route.kind === 'boss')
      const combat = ['reef', 'wreck', 'trench'].flatMap(id => run.routes.filter(route => route.id === id))
      const route = (run.player.hp < 112 && repair) || bossesOnRoute[risk] || combat[Math.min(risk, combat.length - 1)]
      run = chooseRoute(run, route.id)
      if (route.kind === 'boss') bosses.push(run.enemy.id)
    } else if (run.phase === 'event') {
      const option = run.event.options.find(option => option.id === 'overhaul' && option.cost <= run.salvage)
        ?? run.event.options[0]
      run = chooseEvent(run, option.id)
    } else if (run.phase === 'reward') {
      const upgrades = [...run.upgrades].sort((a, b) => priorities.indexOf(a.id) - priorities.indexOf(b.id))
      run = chooseUpgrade(run, upgrades[0].id)
    } else {
      if (active && run.player.shield < 6) run = useSkill(run, 'shield')
      if (active) run = useSkill(run, 'burst')
      run = step(run)
    }
  }
  assert.equal(run.phase, 'ended')
  assert.ok(isRun(run))
  if (run.result === 'cleared') {
    assert.deepEqual(bosses, ['angler', 'kraken', 'leviathan'])
    assert.equal(run.depth, 15)
    assert.ok(run.banked > 0)
  }
  return run
}

test('多局模拟验证早期可玩、合理构筑可通关、高风险路线可阵亡', () => {
  const seeds = Array.from({ length: 20 }, (_, i) => i + 1)
  const passive = seeds.map(seed => simulate(seed, false))
  const conservative = seeds.map(seed => simulate(seed, true))
  const risky = seeds.map(seed => simulate(seed, true, 2))
  assert.ok(passive.every(run => run.depth >= 5))
  assert.ok(conservative.some(run => run.result === 'cleared'))
  assert.ok(risky.some(run => run.result === 'cleared'))
  assert.ok(risky.some(run => run.result === 'lost'))
})
