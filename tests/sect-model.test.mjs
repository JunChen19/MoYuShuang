import assert from 'node:assert/strict'
import { beforeEach, test } from 'node:test'
import { applySect, applySectChange, battleMaterials, resolveTrialFormation, compareTrialFormations, loadSect, sectStorageKey } from '../src/features/sect/model.ts'
import { applyFormation, configureUnit, createBattle, startWave } from '../src/features/sect/combat.ts'
import { TRIAL_SEED, TRIAL_STAGE_ID } from '../src/features/sect/twin-trial.ts'

import {
  ARTIFACTS, RARITIES, battleArtifactDrop, getExpeditionDisciples, getProgressionBonuses,
  previewArtifactSale,
} from '../src/features/sect/progression.ts'

const entries = new Map()
const lockQueues = new Map()

Object.defineProperty(globalThis, 'localStorage', {
  value: {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => { entries.set(key, value) },
  },
  configurable: true,
})
Object.defineProperty(navigator, 'locks', {
  value: {
    request(key, operation) {
      const task = (lockQueues.get(key) ?? Promise.resolve()).then(operation)
      lockQueues.set(key, task.catch(() => {}))
      return task
    },
  },
  configurable: true,
})

beforeEach(() => {
  entries.clear()
  lockQueues.clear()
})

async function found(accountId = null) {
  let save = await loadSect(accountId)
  for (let seatId = 1; seatId <= 3; seatId++) {
    const candidateId = save.seats[seatId - 1].candidates[0].id
    save = await applySect(accountId, save.revision, { type: 'recruit', seatId, candidateId })
  }
  return save
}

async function earnWin(accountId, save, id) {
  const begin = await applySect(accountId, save.revision, { type: 'begin', battle: { id, seed: 42, snapshot: { wave: 1 } } })
  return applySect(accountId, begin.revision, { type: 'settle', battleId: id, won: true, completedWaves: 8 })
}

test('founding drafts reopen at the same seat with three distinct candidates and one refresh each', async (context) => {
  context.mock.method(Math, 'random', () => 0)
  let save = await loadSect()
  assert.equal(save.seats[1].candidates.length, 0)
  assert.equal(save.seats[2].candidates.length, 0)
  const recruits = []
  for (let seatId = 1; seatId <= 3; seatId++) {
    const draft = save.seats[seatId - 1]
    assert.equal(new Set(draft.candidates.map(candidate => candidate.role)).size, 3)
    assert.equal(new Set(draft.candidates.map(candidate => candidate.name)).size, 3)
    assert.deepEqual(await loadSect(), save)
    save = await applySect(null, save.revision, { type: 'refresh', seatId })
    const refreshed = save.seats[seatId - 1]
    assert.equal(refreshed.refreshed, true)
    assert.notEqual(refreshed.candidates[0].id, draft.candidates[0].id)
    assert.deepEqual(refreshed.candidates.map(candidate => candidate.role), draft.candidates.map(candidate => candidate.role))
    assert.deepEqual(await loadSect(), save)
    assert.equal((await applySectChange(null, save.revision, { type: 'refresh', seatId })).accepted, false)
    assert.equal((await applySectChange(null, save.revision, { type: 'recruit', seatId, candidateId: draft.candidates[0].id })).accepted, false)
    recruits.push(refreshed.candidates[0])
    save = await applySect(null, save.revision, { type: 'recruit', seatId, candidateId: refreshed.candidates[0].id })
  }
  assert.equal(save.materials, 0)
  assert.deepEqual(save.seats.map(seat => seat.disciple), recruits)
  assert.deepEqual(recruits.map(disciple => disciple.role), ['sword', 'sword', 'sword'])
  assert.equal(new Set(recruits.map(disciple => disciple.name)).size, 3)
  assert.deepEqual(await loadSect(), save)
})

test('accounts keep independent drafts and race losers receive the updated revision with a rejection', async () => {
  const [guest, first, other] = await Promise.all([loadSect(), loadSect('first'), loadSect('other')])
  const action = { type: 'refresh', seatId: 1 }
  const attempts = await Promise.all([
    applySectChange('first', first.revision, action),
    applySectChange('first', first.revision, action),
  ])
  assert.deepEqual(attempts.map(result => result.accepted), [true, false])
  assert.deepEqual(attempts[0].save, attempts[1].save)
  assert.deepEqual(await loadSect(), guest)
  assert.deepEqual(await loadSect('other'), other)
  assert.notEqual(sectStorageKey('guest'), sectStorageKey(null))
})

test('expanded seats have independent drafts and charge recruitment only once', async () => {
  const account = 'expansion'
  let save = await earnWin(account, await found(account), 'win')
  save = await applySect(account, save.revision, { type: 'expand' })
  assert.equal(save.materials, 3)
  const fourth = save.seats[3]
  save = await applySect(account, save.revision, { type: 'expand' })
  assert.equal(save.materials, 0)
  assert.deepEqual(save.seats[3], fourth)
  assert.equal(save.seats[4].candidates.length, 3)
  save = await applySect(account, save.revision, { type: 'refresh', seatId: 5 })
  assert.equal(save.materials, 0)
  assert.deepEqual(save.seats[3], fourth)
  const action = { type: 'recruit', seatId: 4, candidateId: fourth.candidates[0].id }
  assert.equal((await applySectChange(account, save.revision, action)).accepted, false)
  save = await earnWin(account, save, 'another')
  assert.deepEqual(save.seats[3], fourth)
  const purchases = await Promise.all([
    applySectChange(account, save.revision, action),
    applySectChange(account, save.revision, action),
  ])
  assert.deepEqual(purchases.map(purchase => purchase.accepted), [true, false])
  assert.equal(purchases[1].save.materials, 4)
  assert.deepEqual(purchases[1].save.seats[3].disciple, fourth.candidates[0])
  save = await applySect(account, purchases[1].save.revision, { type: 'expand' })
  assert.equal(save.seats.length, 6)
  save = await earnWin(account, save, 'capacity')
  assert.equal((await applySectChange(account, save.revision, { type: 'expand' })).accepted, false)
})

test('breakthroughs charge the four prices and maintain individual branches and variants', async () => {
  const account = 'cultivation'
  let save = await found(account)
  const discipleId = save.seats[0].disciple.id
  const second = save.seats[1].disciple
  for (let index = 0; index < 4; index++) {
    save = await earnWin(account, save, 'win-' + index)
  }
  assert.equal(save.materials, 24)
  const breakthrough = { type: 'breakthrough', discipleId }
  const configure = { type: 'configure', discipleId, variant: 1 }
  assert.equal((await applySectChange(account, save.revision, breakthrough)).accepted, false)
  assert.equal((await applySectChange(account, save.revision, configure)).accepted, false)
  save = await applySect(account, save.revision, { ...breakthrough, branch: 1 })
  assert.equal(save.materials, 22)
  assert.equal(save.seats[0].disciple.realm, 1)
  save = await applySect(account, save.revision, breakthrough)
  assert.equal(save.materials, 18)
  assert.equal(save.seats[0].disciple.realm, 2)
  save = await applySect(account, save.revision, configure)
  assert.equal(save.seats[0].disciple.variant, 1)
  save = await applySect(account, save.revision, breakthrough)
  assert.equal(save.materials, 12)
  assert.equal(save.seats[0].disciple.realm, 3)
  save = await applySect(account, save.revision, breakthrough)
  assert.equal(save.materials, 4)
  assert.equal(save.seats[0].disciple.realm, 4)
  assert.equal(save.seats[0].disciple.branch, 1)
  assert.equal(save.seats[0].disciple.variant, 1)
  assert.deepEqual(save.seats[1].disciple, second)
  assert.equal((await applySectChange(account, save.revision, breakthrough)).accepted, false)
})

test('battle seed and snapshot survive a reload and settlement pays out once', async () => {
  let save = await found()
  const battle = { id: 'round-1', seed: 317, snapshot: { wave: 1 } }
  save = await applySect(null, save.revision, { type: 'begin', battle })
  const snapshot = { wave: 7, fallen: ['first disciple'], leaks: ['north', 'south'] }
  save = await applySect(null, save.revision, { type: 'snapshot', battleId: battle.id, snapshot })
  assert.deepEqual((await loadSect()).battle, { ...battle, snapshot })
  const report = { ...snapshot, gate: 0 }
  const action = { type: 'settle', battleId: battle.id, completedWaves: 6, won: false, report }
  const results = await Promise.all(Array.from({ length: 2 }, () => applySectChange(null, save.revision, action)))
  assert.deepEqual(results.map(result => result.accepted), [true, false])
  save = await loadSect()
  assert.equal(save.battle, null)
  assert.equal(save.materials, 3)
  assert.deepEqual(save.lastResult.report, report)
  assert.equal((await applySectChange(null, save.revision, action)).accepted, false)
  save = await applySect(null, save.revision, { type: 'dismissResult', battleId: battle.id })
  assert.equal(save.lastResult, null)
  assert.equal((await applySectChange(null, save.revision, { type: 'begin', battle })).accepted, false)
  assert.equal((await loadSect()).materials, 3)
  assert.deepEqual([0, 1, 2, 3, 4, 5, 6, 7].map(waves => battleMaterials(false, waves)), [0, 0, 1, 1, 2, 2, 3, 3])
  assert.equal(battleMaterials(true, 8), 6)
})

test('returning to the roster keeps one claimed report until the next settlement', async () => {
  let save = await found()
  const snapshot = { stageId: 'mountain', phase: 'won', completedWaves: 8, gate: 7 }
  const claim = { type: 'settle', battleId: 'round-1', completedWaves: 8, won: true }
  save = await applySect(null, save.revision, { type: 'begin', battle: {
    id: claim.battleId, seed: 42, snapshot,
  } })
  save = await applySect(null, save.revision, claim)
  assert.equal(save.lastResult.returned, undefined)
  const reward = save.materials
  const returned = { type: 'returnFromResult', battleId: claim.battleId }
  save = await applySect(null, save.revision, returned)
  assert.deepEqual((await loadSect()).lastResult, { ...save.lastResult, returned: true, report: snapshot })
  assert.equal(save.materials, reward)
  assert.equal((await applySectChange(null, save.revision, returned)).accepted, false)
  assert.equal((await applySectChange(null, save.revision, claim)).accepted, false)

  const second = { id: 'round-2', seed: 43, snapshot: { ...snapshot, phase: 'lost', completedWaves: 1, gate: 0 } }
  save = await applySect(null, save.revision, { type: 'begin', battle: second })
  assert.equal(save.lastResult.battleId, claim.battleId)
  assert.equal(save.lastResult.returned, true)
  save = await applySect(null, save.revision, {
    type: 'settle', battleId: second.id, completedWaves: 1, won: false,
  })
  assert.equal(save.lastResult.battleId, second.id)
  assert.equal(save.lastResult.returned, undefined)
  assert.deepEqual(save.lastResult.report, second.snapshot)
  assert.equal((await applySectChange(null, save.revision, returned)).accepted, false)
})

test('unknown versions and malformed drafts preserve the original stored bytes', async () => {
  const original = await loadSect()
  const key = sectStorageKey()
  for (const invalid of [
    JSON.stringify({ ...original, version: 0 }),
    JSON.stringify({ ...original, seats: [{ ...original.seats[0], candidates: [] }, ...original.seats.slice(1)] }),
    '{',
  ]) {
    entries.set(key, invalid)
    await assert.rejects(loadSect())
    await assert.rejects(applySect(null, original.revision, { type: 'refresh', seatId: 1 }))
    assert.equal(entries.get(key), invalid)
  }
})

test('campaign settlement follows the saved stage and final gate and survives reload', async () => {
  let save = await found()
  for (const [stageId, total, gate, expected] of [['mountain', 8, 8, 8], ['marsh', 12, 6, 10], ['citadel', 15, 1, 12]]) {
    const battle = { id: stageId, seed: 73, snapshot: { stageId, phase: 'prepare', completedWaves: 0, gate: 8 } }
    const balance = save.materials
    save = await applySect(null, save.revision, { type: 'begin', battle })
    const claim = { type: 'settle', battleId: stageId, won: true, completedWaves: total }
    assert.equal((await applySectChange(null, save.revision, claim)).accepted, false)
    save = await applySect(null, save.revision, { type: 'snapshot', battleId: stageId,
      snapshot: { stageId, phase: 'won', completedWaves: total, gate } })
    save = await applySect(null, save.revision, claim)
    assert.equal(save.materials, balance + expected)
    assert.equal(save.lastResult.materials, expected)
    assert.deepEqual(await loadSect(), save)
    assert.equal((await applySectChange(null, save.revision, claim)).accepted, false)
  }
})


test('legacy saves get detached progression defaults and partial metadata is rejected without rewriting', async () => {
  const { buildings, artifacts, market, ...legacy } = await found()
  const key = sectStorageKey()
  entries.set(key, JSON.stringify(legacy))
  assert.deepEqual(await loadSect(), { ...legacy, buildings, artifacts, market })
  assert.deepEqual(JSON.parse(entries.get(key)), legacy)
  for (const malformed of [
    { ...legacy, buildings: { ...buildings, tree: -1 }, artifacts, market },
    { ...legacy, buildings, artifacts },
    { ...legacy, buildings, artifacts: [{ ...market[0], id: 'item', level: 1, equippedTo: 'absent' }], market },
    { ...legacy, buildings, artifacts: [{ ...market[0], level: 1, equippedTo: null }], market },
  ]) {
    const bytes = JSON.stringify(malformed)
    entries.set(key, bytes)
    await assert.rejects(loadSect())
    assert.equal(entries.get(key), bytes)
  }
})

test('building bonuses, purchases, upgrades, equipment replacement, and protected sales persist', async () => {
  let save = await found()
  entries.set(sectStorageKey(), JSON.stringify({ ...save, materials: 40 }))
  save = await loadSect()
  const change = async action => {
    const result = await applySectChange(null, save.revision, action)
    assert.equal(result.accepted, true)
    save = result.save
  }
  for (const building of ['spring', 'tree', 'array', 'spring']) {
    await change({ type: 'upgradeBuilding', building })
  }
  assert.equal(save.materials, 21)
  assert.deepEqual(getProgressionBonuses(save), { damage: 1.1, health: 1.08, gate: 1 })
  const [first, second] = save.market
  await change({ type: 'buyArtifact', offerId: first.id })
  assert.equal((await applySectChange(null, save.revision, { type: 'buyArtifact', offerId: first.id })).accepted, false)
  await change({ type: 'buyArtifact', offerId: second.id })
  await change({ type: 'upgradeArtifact', artifactId: second.id })
  const discipleId = save.seats[0].disciple.id
  await change({ type: 'equipArtifact', artifactId: second.id, discipleId })
  assert.equal(getExpeditionDisciples(save)[0].artifact.health, 1.12)
  await change({ type: 'equipArtifact', artifactId: first.id, discipleId })
  assert.deepEqual(getExpeditionDisciples(save)[0].artifact, { damage: 1.05, health: 1, lifesteal: 0, slow: 0 })
  const sale = previewArtifactSale(save, 'rare')
  assert.deepEqual(sale, { count: 1, materials: 3 })
  assert.equal((await applySectChange(null, save.revision, { type: 'sellArtifacts', belowRarity: 'rare', expected: { count: 2, materials: 5 } })).accepted, false)
  await change({ type: 'sellArtifacts', belowRarity: 'rare', expected: sale })
  assert.equal(save.materials, 12)
  assert.deepEqual(save.artifacts.map(artifact => artifact.id), [first.id])
  const oldStock = save.market
  await change({ type: 'refreshMarket' })
  assert.equal(save.materials, 10)
  assert.equal(save.market.length, 3)
  assert.ok(save.market.every(offer => !oldStock.some(old => old.id === offer.id)))
  assert.deepEqual(await loadSect(), save)
})

test('endless settlement awards a seeded drop once and validates upgraded gate capacity', async () => {
  let save = await found()
  const completedWaves = 12
  const battleId = 'endless-battle'
  const seed = Array.from({ length: 100 }, (_, index) => index)
    .find(index => battleArtifactDrop(battleId, index, completedWaves))
  const artifact = battleArtifactDrop(battleId, seed, completedWaves)
  const battle = { id: battleId, seed, snapshot: { stageId: 'endless', phase: 'prepare', gate: 11, gateMax: 11 } }
  save = await applySect(null, save.revision, { type: 'begin', battle })
  const snapshot = { ...battle.snapshot, phase: 'lost', retreated: true, completedWaves }
  save = await applySect(null, save.revision, { type: 'snapshot', battleId, snapshot: { ...snapshot, gate: 12 } })
  const claim = { type: 'settle', battleId, won: false, completedWaves }
  assert.equal((await applySectChange(null, save.revision, claim)).accepted, false)
  save = await applySect(null, save.revision, { type: 'snapshot', battleId, snapshot })
  const results = await Promise.all([
    applySectChange(null, save.revision, claim),
    applySectChange(null, save.revision, claim),
  ])
  assert.deepEqual(results.map(result => result.accepted), [true, false])
  save = await loadSect()
  assert.equal(save.materials, 16)
  assert.deepEqual(save.lastResult.artifactDrop, artifact)
  assert.deepEqual(save.artifacts, [artifact])
  assert.equal((await applySectChange(null, save.revision, claim)).accepted, false)
})

test('deep endless runs produce more artifact drops and unlock higher rarities', () => {
  const rarityCounts = completedWaves => {
    const counts = RARITIES.map(() => 0)
    for (let seed = 0; seed < 1000; seed++) {
      const artifact = battleArtifactDrop('battle', seed, completedWaves)
      if (artifact) counts[RARITIES.indexOf(ARTIFACTS[artifact.definitionId].rarity)]++
    }
    return counts
  }
  const early = rarityCounts(3)
  const deep = rarityCounts(21)
  assert.equal(early[2], 0)
  assert.equal(early[3], 0)
  assert.ok(deep[2] + deep[3] > early[0] + early[1])
})

function trialBattle(save, id) {
  return {
    id,
    seed: TRIAL_SEED,
    snapshot: createBattle(TRIAL_SEED, getExpeditionDisciples(save), TRIAL_STAGE_ID),
  }
}

test('trial comparison uses opening pads after a casualty and restores atomically using current equipment', async () => {
  let save = await found()
  const [first, second, third] = getExpeditionDisciples(save).map(disciple => disciple.id)
  const opening = [{ discipleId: first, padId: 8 }, { discipleId: second, padId: 1 }]
  const change = async action => {
    const result = await applySectChange(null, save.revision, action)
    assert.equal(result.accepted, true)
    save = result.save
  }
  const original = trialBattle(save, 'previous-trial')
  await change({ type: 'begin', battle: original })
  const started = startWave(applyFormation(original.snapshot, opening))
  const report = {
    ...started, phase: 'won', completedWaves: 1,
    units: started.units.map(unit => unit.disciple.id === first ? { ...unit, padId: null, hp: 0 } : unit),
  }
  await change({ type: 'snapshot', battleId: original.id, snapshot: report })
  await change({ type: 'exitTrial', battleId: original.id })
  await change({ type: 'configureTechnique', discipleId: first, technique: 'sunder' })

  const attempt = trialBattle(save, 'next-trial')
  const moved = [{ discipleId: second, padId: 3 }, { discipleId: third, padId: 8 }]
  const current = { ...applyFormation(attempt.snapshot, moved), speed: 3 }
  await change({ type: 'begin', battle: { ...attempt, snapshot: current } })
  assert.deepEqual(compareTrialFormations(save.lastTrialResult.report, current), [
    { padId: 1, previous: second, current: undefined },
    { padId: 3, previous: undefined, current: second },
    { padId: 8, previous: first, current: third },
  ])
  const restore = { type: 'restoreTrialFormation', battleId: attempt.id }
  const lastTrialResult = save.lastTrialResult
  await change(restore)
  const restored = save.battle.snapshot
  assert.deepEqual(restored.units.map(unit => unit.padId), [8, 1, null])
  assert.equal(restored.units[0].disciple.technique, 'sunder')
  assert.equal(restored.units[0].hp, restored.units[0].maxHp)
  assert.equal(restored.speed, 3)
  assert.deepEqual(save.lastTrialResult, lastTrialResult)
  assert.equal(save.materials, 0)
  assert.equal(save.trialFormations, undefined)

  for (const trialFormation of [
    undefined,
    [{ discipleId: 'removed-from-roster', padId: 1 }],
    [{ discipleId: first, padId: 1 }, { discipleId: second, padId: 1 }],
    [...opening, { discipleId: third, padId: 3 }, { discipleId: 'fourth', padId: 5 }],
  ]) {
    const prior = { ...report, trialFormation }
    const altered = { ...save, lastTrialResult: { ...lastTrialResult, report: prior } }
    entries.set(sectStorageKey(), JSON.stringify(altered))
    const before = await loadSect()
    const result = await applySectChange(null, before.revision, restore)
    assert.equal(result.accepted, false)
    assert.deepEqual(result.save, before)
    if (trialFormation === undefined) assert.equal(compareTrialFormations(prior, current), undefined)
  }
  entries.set(sectStorageKey(), JSON.stringify(save))
  await change({ type: 'snapshot', battleId: attempt.id, snapshot: startWave(restored) })
  assert.equal((await applySectChange(null, save.revision, restore)).accepted, false)
})

async function saveTrialFinish(save, leaks = []) {
  const report = { ...save.battle.snapshot, phase: 'won', completedWaves: 1, leaks }
  return applySect(null, save.revision, { type: 'snapshot', battleId: save.battle.id, snapshot: report })
}

test('trial first clear grants one free configurable technique and leaves campaign rewards and reports intact', async () => {
  let save = await earnWin(null, await found(), 'ordinary-campaign')
  const { materials, artifacts, lastResult, settledBattleIds } = save
  const discipleId = save.seats[0].disciple.id
  const configure = { type: 'configureTechnique', discipleId, technique: 'sunder' }
  assert.equal((await applySectChange(null, save.revision, configure)).accepted, false)

  const first = trialBattle(save, 'first-clear')
  save = await applySect(null, save.revision, { type: 'begin', battle: first })
  save = await saveTrialFinish(save)
  const exit = { type: 'exitTrial', battleId: first.id }
  const attempts = await Promise.all([
    applySectChange(null, save.revision, exit),
    applySectChange(null, save.revision, exit),
  ])
  assert.deepEqual(attempts.map(result => result.accepted), [true, false])
  save = await loadSect()
  assert.equal(save.battle, null)
  assert.equal(save.sunderUnlocked, true)
  assert.equal(save.lastTrialResult.unlockedTechnique, 'sunder')
  assert.equal(save.lastTrialResult.returned, true)
  assert.equal(save.lastTrialResult.materials, 0)
  assert.equal(save.lastTrialResult.artifactDrop, undefined)
  assert.equal(save.materials, materials)
  assert.deepEqual(save.artifacts, artifacts)
  assert.deepEqual(save.lastResult, lastResult)
  assert.deepEqual(save.settledBattleIds, settledBattleIds)

  save = await applySect(null, save.revision, configure)
  assert.equal((await loadSect()).seats[0].disciple.technique, 'sunder')
  const ordinary = createBattle(18, getExpeditionDisciples(save), 'mountain')
  assert.equal(ordinary.units.find(unit => unit.disciple.id === discipleId).disciple.technique, 'sunder')
  assert.equal(save.seats[1].disciple.technique, undefined)
  save = await applySect(null, save.revision, { type: 'configureTechnique', discipleId })
  assert.equal(save.seats[0].disciple.technique, undefined)
  assert.equal(save.materials, materials)

  const replay = trialBattle(save, 'replay')
  save = await applySect(null, save.revision, { type: 'begin', battle: replay })
  save = await saveTrialFinish(save)
  save = await applySect(null, save.revision, {
    type: 'settle', battleId: replay.id, won: true, completedWaves: 1,
  })
  assert.equal(save.lastTrialResult.won, true)
  assert.equal(save.lastTrialResult.unlockedTechnique, undefined)
  assert.equal(save.sunderUnlocked, true)
  assert.deepEqual(await loadSect(), save)
})

test('a trial that leaks cannot unlock the technique and trial attempts keep no campaign rewards', async () => {
  let save = await found()
  const battle = trialBattle(save, 'with-leak')
  save = await applySect(null, save.revision, { type: 'begin', battle })
  save = await saveTrialFinish(save, [{ lane: 'north' }])
  save = await applySect(null, save.revision, {
    type: 'settle', battleId: battle.id, won: true, completedWaves: 1,
  })
  assert.equal(save.sunderUnlocked, undefined)
  assert.equal(save.lastTrialResult.won, false)
  assert.equal(save.lastTrialResult.unlockedTechnique, undefined)
  assert.equal(save.lastTrialResult.materials, 0)
  assert.equal(save.materials, 0)
  assert.deepEqual(save.artifacts, [])
  assert.deepEqual(await loadSect(), save)
})

test('trial retry preserves formation, retires queued writes, and settles a completed first clear atomically', async () => {
  let save = await found()
  const battle = trialBattle(save, 'setup')
  const discipleId = battle.snapshot.units[0].disciple.id
  battle.snapshot = applyFormation(battle.snapshot, [{ discipleId, padId: 0 }])
  assert.equal(battle.snapshot.units[0].padId, 0)
  save = await applySect(null, save.revision, { type: 'begin', battle })

  async function retry(nextBattleId) {
    const former = save.battle
    save = await applySect(null, save.revision, { type: 'retryTrial', battleId: former.id, nextBattleId })
    assert.equal(save.battle.id, nextBattleId)
    const { snapshot } = save.battle
    assert.equal(snapshot.seed, TRIAL_SEED)
    assert.equal(snapshot.phase, 'prepare')
    assert.equal(snapshot.units[0].padId, 0)
    assert.equal(snapshot.units.length, battle.snapshot.units.length)
    assert.equal(snapshot.tick, 0)
    assert.equal(snapshot.completedWaves, 0)
    assert.deepEqual(snapshot.leaks, [])
    assert.deepEqual(snapshot.enemies, [])
    assert.equal(snapshot.units[0].hp, snapshot.units[0].maxHp)
    assert.equal((await applySectChange(null, save.revision, {
      type: 'snapshot', battleId: former.id, snapshot: former.snapshot,
    })).accepted, false)
    assert.equal((await applySectChange(null, save.revision, {
      type: 'settle', battleId: former.id, won: true, completedWaves: 1,
    })).accepted, false)
    assert.ok(save.trialBattleIds.length <= 2)
    assert.deepEqual(await loadSect(), save)
  }

  await retry('ready')
  const active = startWave(save.battle.snapshot)
  assert.equal(active.phase, 'battle')
  save = await applySect(null, save.revision, {
    type: 'snapshot', battleId: save.battle.id, snapshot: active,
  })
  await retry('try-again')
  assert.equal(save.sunderUnlocked, undefined)
  assert.equal(save.lastTrialResult, undefined)

  save = await saveTrialFinish(save)
  await retry('after-clear')
  assert.equal(save.sunderUnlocked, true)
  assert.equal(save.lastTrialResult.unlockedTechnique, 'sunder')
  assert.equal(save.lastTrialResult.returned, true)
  assert.equal(save.materials, 0)
  await retry('another-retry')
  assert.equal(save.lastTrialResult.battleId, 'try-again')

  save = await applySect(null, save.revision, { type: 'exitTrial', battleId: save.battle.id })
  assert.equal(save.battle, null)
  assert.equal(save.sunderUnlocked, true)
  assert.deepEqual(await loadSect(), save)
})

test('two trial formations persist independently and apply with the current roster and full battle resources', async () => {
  const account = 'formation-owner'
  let save = await found(account)
  const [first, second, third] = getExpeditionDisciples(save).map(disciple => disciple.id)
  const change = async action => {
    const result = await applySectChange(account, save.revision, action)
    assert.equal(result.accepted, true)
    save = result.save
  }
  const apply = (slot, battleId = save.battle.id) => change({ type: 'applyTrialFormation', battleId, slot })
  const snapshot = value => change({ type: 'snapshot', battleId: save.battle.id, snapshot: value })
  const store = slot => change({ type: 'saveTrialFormation', battleId: save.battle.id, slot })
  const pads = () => save.battle.snapshot.units.map(unit => unit.padId)
  const one = [{ discipleId: first, padId: 1 }, { discipleId: third, padId: 8 }]
  const two = [{ discipleId: second, padId: 1 }]
  const withConfig = lineup => lineup.map(place => ({ ...place, config: { variant: 0, eliteOnly: false, tonic: 'rescue', targetCell: null } }))
  assert.equal(save.trialFormations, undefined)
  await change({ type: 'begin', battle: trialBattle(save, 'original') })
  const fresh = save.battle.snapshot
  await snapshot(applyFormation(fresh, one))
  await store(0)
  await snapshot(applyFormation(fresh, two))
  await store(1)
  save = await loadSect(account)
  assert.deepEqual(save.trialFormations, [withConfig(one), withConfig(two)])
  const staleRevision = save.revision
  await apply(0)
  assert.deepEqual(pads(), [1, null, 8])
  assert.equal((await applySectChange(account, staleRevision, {
    type: 'snapshot', battleId: save.battle.id, snapshot: applyFormation(fresh, two),
  })).accepted, false)
  await apply(1)
  assert.deepEqual(pads(), [null, 1, null])
  await snapshot({ ...startWave(save.battle.snapshot), phase: 'won', completedWaves: 1 })
  await change({ type: 'exitTrial', battleId: save.battle.id })
  assert.deepEqual((await loadSect(account)).trialFormations, [withConfig(one), withConfig(two)])
  assert.equal((await loadSect('another-account')).trialFormations, undefined)
  assert.equal((await loadSect()).trialFormations, undefined)

  entries.set(sectStorageKey(account), JSON.stringify({ ...save, materials: 40 }))
  await change({ type: 'breakthrough', discipleId: first, branch: 1 })
  await change({ type: 'configureTechnique', discipleId: first, technique: 'sunder' })
  const artifactId = save.market[1].id
  await change({ type: 'buyArtifact', offerId: artifactId })
  await change({ type: 'equipArtifact', artifactId, discipleId: first })
  await change({ type: 'upgradeBuilding', building: 'array' })
  const { seats, artifacts, lastTrialResult, materials } = save
  await change({ type: 'begin', battle: trialBattle(save, 'reentry') })
  const prepared = save.battle.snapshot
  await snapshot({
    ...prepared, speed: 3, gate: 2, qi: 1, tick: 54, elapsedTicks: 54, kills: 4,
    units: prepared.units.map(unit => ({ ...unit, hp: 1 })),
  })
  await apply(0)
  const expected = applyFormation(createBattle(
    TRIAL_SEED, getExpeditionDisciples(save), TRIAL_STAGE_ID, getProgressionBonuses(save),
  ), one)
  assert.deepEqual(save.battle.snapshot, { ...expected, speed: 3 })
  assert.deepEqual(save.battle.snapshot.units[0].disciple, {
    ...seats[0].disciple, artifact: getExpeditionDisciples(save)[0].artifact,
  })
  assert.equal(save.battle.snapshot.units[0].disciple.technique, 'sunder')
  assert.deepEqual({ seats: save.seats, artifacts: save.artifacts, lastTrialResult: save.lastTrialResult, materials: save.materials },
    { seats, artifacts, lastTrialResult, materials })

  await store(1)
  assert.deepEqual((await loadSect(account)).trialFormations, [withConfig(one), withConfig(one)])
})

test('trial formation actions reject empty, stale, oversized or conflicting lineups and operations outside preparation', async () => {
  let save = await found()
  const battle = trialBattle(save, 'validation')
  const store = { type: 'saveTrialFormation', battleId: battle.id, slot: 0 }
  const apply = { ...store, type: 'applyTrialFormation' }
  const reject = async action => {
    const result = await applySectChange(null, save.revision, action)
    assert.equal(result.accepted, false)
    assert.deepEqual(result.save, save)
  }
  const snapshot = async value => {
    save = await applySect(null, save.revision, { type: 'snapshot', battleId: battle.id, snapshot: value })
  }
  const start = battle.snapshot
  await reject(store)
  save = await applySect(null, save.revision, { type: 'begin', battle })
  await reject(store)
  await reject(apply)
  const [first, second, third] = start.units
  const place = (unit, padId) => ({ ...unit, padId })
  const stale = { ...first, disciple: { ...first.disciple, id: 'retired' } }
  for (const units of [
    [place(first, 0), place(second, 0)],
    [place(first, 0), place(first, 1)],
    [place(first, 99)],
    [place(stale, 0)],
    [place(first, 0), place(second, 1), place(third, 2), place(stale, 3)],
  ]) {
    await snapshot({ ...start, units })
    await reject(store)
  }

  await snapshot(applyFormation(start, [{ discipleId: first.disciple.id, padId: 0 }]))
  await reject({ ...store, battleId: 'old-trial' })
  await reject({ ...store, slot: 2 })
  save = await applySect(null, save.revision, store)
  const valid = save
  entries.set(sectStorageKey(), JSON.stringify({
    ...save, trialFormations: [[...save.trialFormations[0], { discipleId: 'retired', padId: 1 }], null],
  }))
  save = await loadSect()
  await reject(apply)
  await snapshot(startWave(valid.battle.snapshot))
  await reject(store)
  await reject(apply)
  save = await saveTrialFinish(save)
  await reject(store)
  await reject(apply)
  save = await applySect(null, save.revision, { type: 'exitTrial', battleId: battle.id })
  save = await applySect(null, save.revision, {
    type: 'begin', battle: { ...battle, snapshot: createBattle(TRIAL_SEED, getExpeditionDisciples(save), 'mountain') },
  })
  await reject(store)
  await reject(apply)
})


test('trial tactics roundtrip validates against current roles, realm and pad without changing progression', async () => {
  const account = 'trial-tactics'
  let save = await found(account)
  const change = async action => {
    const result = await applySectChange(account, save.revision, action)
    assert.equal(result.accepted, true)
    save = result.save
  }
  // Use three current disciples as body, talisman and alchemist; realm three permits variants.
  save = { ...save, seats: save.seats.map((seat, index) => ({ ...seat, disciple: {
    ...seat.disciple, role: ['body', 'talisman', 'alchemist'][index], realm: 3,
  } })) }
  entries.set(sectStorageKey(account), JSON.stringify(save))
  await change({ type: 'begin', battle: trialBattle(save, 'tactics') })
  const ids = getExpeditionDisciples(save).map(d => d.id)
  let battle = applyFormation(save.battle.snapshot, ids.map((discipleId, i) => ({ discipleId, padId: [1, 8, 10][i] })))
  battle = configureUnit(battle, ids[0], { variant: 1, targetCell: 2 })
  battle = configureUnit(battle, ids[1], { variant: 1, eliteOnly: true, targetCell: 10 })
  battle = configureUnit(battle, ids[2], { variant: 1, tonic: 'haste' })
  await change({ type: 'snapshot', battleId: save.battle.id, snapshot: battle })
  await change({ type: 'saveTrialFormation', battleId: save.battle.id, slot: 0 })
  save = await loadSect(account)
  const recorded = battle.units.map(unit => unit.config)
  const { seats, materials, artifacts } = save
  await change({ type: 'applyTrialFormation', battleId: save.battle.id, slot: 0 })
  assert.deepEqual(save.battle.snapshot.units.map(unit => unit.config), recorded)
  assert.deepEqual({ seats: save.seats, materials: save.materials, artifacts: save.artifacts }, { seats, materials, artifacts })
  // A valid old slot still restores positions with fresh default tactics.
  save = { ...save, trialFormations: [save.trialFormations[0], [{ discipleId: ids[0], padId: 8 }]] }
  entries.set(sectStorageKey(account), JSON.stringify(save))
  await change({ type: 'applyTrialFormation', battleId: save.battle.id, slot: 1 })
  assert.equal(save.battle.snapshot.units[0].padId, 8)
  assert.deepEqual(save.battle.snapshot.units[0].config, { variant: 0, eliteOnly: false, tonic: 'rescue', targetCell: null })
  // Stale semantic settings are safe data, but cannot cross current role/realm/range rules.
  save = { ...save, seats: save.seats.map((seat, index) => ({ ...seat, disciple: { ...seat.disciple,
    role: index === 1 ? 'sword' : seat.disciple.role, realm: 0,
  } })), trialFormations: [save.trialFormations[0].map(place => ({ ...place, config: { ...place.config, targetCell: 14 } })), save.trialFormations[1]] }
  entries.set(sectStorageKey(account), JSON.stringify(save))
  await change({ type: 'applyTrialFormation', battleId: save.battle.id, slot: 0 })
  assert.equal(save.battle.snapshot.units[0].config.variant, 0)
  assert.equal(save.battle.snapshot.units[0].config.targetCell, null)
  assert.equal(save.battle.snapshot.units[1].config.eliteOnly, false)
  assert.equal(save.battle.snapshot.units[2].config.tonic, 'haste')
})

test('malformed saved tactics are isolated without rewriting storage', async () => {
  const save = await found()
  const id = getExpeditionDisciples(save)[0].id
  const base = { variant: 0, eliteOnly: false, tonic: 'rescue', targetCell: null }
  for (const config of [null, {}, { ...base, variant: 2 }, { ...base, eliteOnly: 1 },
    { ...base, tonic: 'invalid' }, { ...base, targetCell: 15 }, { ...base, targetCell: -1 },
    { ...base, targetCell: 1.5 }, { ...base, technique: 'sunder' }]) {
    const bytes = JSON.stringify({ ...save, trialFormations: [[{ discipleId: id, padId: 1, config }], null] })
    entries.set(sectStorageKey(), bytes)
    await assert.rejects(loadSect())
    await assert.rejects(applySect(null, save.revision, { type: 'begin', battle: trialBattle(save, 'invalid') }))
    assert.equal(entries.get(sectStorageKey()), bytes)
  }
})


test('trial resolution starts from current defaults independent of current tactics and restores only legal saved fields', () => {
  const disciples = [
    { id: 'body', name: '体修', role: 'body', realm: 0, branch: 0, variant: 0 },
    { id: 'pill', name: '丹师', role: 'alchemist', realm: 3, branch: 0, variant: 0 },
  ]
  const formation = [
    { discipleId: 'body', padId: 0, config: { variant: 1, eliteOnly: true, tonic: 'haste', targetCell: 14 } },
    { discipleId: 'pill', padId: 1, config: { variant: 1, eliteOnly: true, tonic: 'haste', targetCell: 14 } },
  ]
  const { defaults, battle } = resolveTrialFormation(disciples, formation)
  assert.deepEqual(defaults.units.map(u => u.padId), [0, 1])
  assert.equal(defaults.units[1].config.tonic, 'rescue')
  assert.deepEqual(battle.units[0].config, defaults.units[0].config)
  assert.equal(battle.units[1].config.variant, 1)
  assert.equal(battle.units[1].config.tonic, 'haste')
  assert.equal(battle.units[1].config.targetCell, null)
  assert.deepEqual(resolveTrialFormation(disciples, formation.map(({ config, ...place }) => place)).battle, defaults)
})
