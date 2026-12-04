import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import {
  activeBoxCount, getScrews, isCovered, isPlatePresent, levels, removeScrew, startGame, trayCapacity,
} from '../src/features/screw-sort/model.ts'

const solutions = JSON.parse(readFileSync(new URL('./fixtures/screw-sort-campaign.json', import.meta.url), 'utf8'))

const play = (level, game, moves) => moves.reduce((state, id) => {
  const next = removeScrew(level, state, id)
  assert.notEqual(next, state, `${level.name} 拆除 ${id}`)
  return next
}, game)

test('三个颜色盒开局，拆空叠板才会解锁下层螺丝', () => {
  const level = levels[1]
  const lowerScrew = getScrews(level).find(screw => screw.id === 'a1')
  const cover = level.plates[1]
  const start = startGame(level)
  assert.equal(activeBoxCount, 3)
  assert.deepEqual(start.boxes.map(box => box.color), level.queue.slice(0, 3))
  assert.equal(start.nextBox, 3)
  assert.ok(isCovered(level, start, lowerScrew))
  assert.equal(removeScrew(level, start, 'a1'), start)

  const almostClear = play(level, start, ['b1', 'b2'])
  assert.ok(isPlatePresent(almostClear, cover))
  assert.ok(isCovered(level, almostClear, lowerScrew))
  assert.equal(removeScrew(level, almostClear, 'b1'), almostClear)
  const clear = removeScrew(level, almostClear, 'b3')
  assert.ok(!isPlatePresent(clear, cover))
  assert.ok(!isCovered(level, clear, lowerScrew))
})

test('椭圆板按真实轮廓遮挡，留出外接矩形的空角', () => {
  const [base, , ellipse] = levels[0].plates
  const screw = { id: 'test', x: 0, y: 0, color: 'amber' }
  const cover = { ...ellipse, angle: 0 }
  const bottom = { ...base, x: cover.x + 14, y: cover.y + 8, angle: 0, screws: [screw] }
  const level = { ...levels[0], plates: [bottom, cover] }
  const start = startGame(level)
  assert.equal(isCovered(level, start, screw), false)
  assert.equal(isCovered({ ...level, plates: [{ ...bottom, x: cover.x, y: cover.y }, cover] }, start, screw), true)
})

test('首关与终关均有五种几何板形，并沿用各自比例与不同尺寸', () => {
  const requested = ['circle', 'triangle', 'ellipse', 'square', 'rectangle']
  assert.deepEqual(levels[0].plates.map(plate => plate.outline), requested)
  for (const level of [levels[0], levels.at(-1)]) {
    for (const outline of requested) {
      const plate = level.plates.find(candidate => candidate.outline === outline)
      assert.ok(plate, `${level.name} ${outline}`)
      if (outline === 'circle' || outline === 'square') assert.equal(plate.w, plate.h)
      if (outline === 'ellipse' || outline === 'rectangle') assert.ok(plate.w > plate.h * 1.5)
    }
    const areas = level.plates.map(plate => plate.w * plate.h)
    assert.ok(Math.max(...areas) > Math.min(...areas) * 3)
  }
})

test('满盒接走暂存的同色螺丝，超过三颗时保留余量并继续换盒', () => {
  const level = levels[7]
  const start = startGame(level)
  const before = play(level, start, ['f1', 'j1', 'k2', 'k3', 'g4', 'l2'])
  assert.deepEqual(before.tray, ['rose', 'rose', 'rose', 'rose'])
  const transfers = []
  const after = removeScrew(level, before, 'd1', transfer => transfers.push(transfer))
  assert.deepEqual(after.boxes[0], { color: 'teal', count: 0 })
  assert.equal(after.nextBox, 5)
  assert.deepEqual(after.tray, ['rose'])
  assert.deepEqual(transfers, [
    { color: 'sky', from: { kind: 'board' }, to: { kind: 'box', box: 0, slot: 2 } },
    ...[0, 1, 2].map(slot => ({
      color: 'rose', from: { kind: 'tray', slot }, to: { kind: 'box', box: 0, slot },
    })),
  ])
})

test('第五个暂存孔占用后判负，重开恢复盘面', () => {
  for (const [index, moves] of [
    [5, ['a3', 'c1', 'c2', 'b1', 'b2']],
    [6, ['c2', 'd1', 'e1', 'e3', 'f1']],
    [7, ['d2', 'f1', 'f2', 'e2', 'g1']],
    [99, ['f1', 'g3', 's2', 's7', 's8']],
  ]) {
    const level = levels[index]
    const start = startGame(level)
    const nearLoss = play(level, start, moves.slice(0, -1))
    assert.equal(nearLoss.status, 'playing')
    assert.equal(nearLoss.tray.length, trayCapacity - 1)
    const lost = play(level, nearLoss, moves.slice(-1))
    assert.equal(lost.tray.length, trayCapacity)
    assert.equal(lost.status, 'lost')
    assert.equal(removeScrew(level, lost, lost.remaining[0]), lost)
    assert.deepEqual(startGame(level), start)
  }
})

test('100关均可无道具通关并归位全部螺丝', () => {
  assert.equal(levels.length, 100)
  assert.equal(levels.length, solutions.length)
  for (const [index, level] of levels.entries()) {
    const game = play(level, startGame(level), solutions[index].split(' '))
    assert.equal(game.status, 'won', level.name)
    assert.deepEqual(game.tray, [], level.name)
    assert.deepEqual(game.remaining, [], level.name)
    assert.ok(game.boxes.every(box => box === null), level.name)
  }
})

test('里程碑保留交错底板，后期板件和颜色更多', () => {
  for (const [levelNumber, screwCount, plateCount, radius] of [
    [5, 21, 7, 3.4], [20, 33, 11, 3.2], [50, 45, 15, 2.95], [100, 57, 19, 2.75],
  ]) {
    const level = levels[levelNumber - 1]
    const start = startGame(level)
    const screws = getScrews(level)
    const cap = level.plates.at(-1)
    assert.equal(screws.length, screwCount)
    assert.equal(level.plates.length, plateCount)
    assert.equal(level.screwRadius, radius)
    assert.ok(cap.w >= 39 && cap.h >= 39)

    const beneath = { ...start, remaining: start.remaining.filter(id => !cap.screws.some(screw => screw.id === id)) }
    const blockedBeneath = screws.filter(screw => beneath.remaining.includes(screw.id) && isCovered(level, beneath, screw))
    assert.ok(blockedBeneath.length >= Math.floor(screwCount / 3), level.name)
  }

  for (const level of levels.slice(19)) {
    assert.equal(new Set(level.queue).size, 7, level.name)
    assert.ok(level.queue.includes('graphite'))
  }
})

test('各关真实轮廓均在桌面内，通关路线上的可拆螺丝彼此分开', () => {
  for (const [index, level] of levels.entries()) {
    const screws = getScrews(level)
    const positions = new Map()
    const diameter = (level.screwRadius ?? 3.6) * 2
    for (const plate of level.plates) {
      const angle = plate.angle * Math.PI / 180
      const world = (x, y) => ({
        x: plate.x + x * Math.cos(angle) - y * Math.sin(angle),
        y: plate.y + x * Math.sin(angle) + y * Math.cos(angle),
      })
      for (const [x, y] of plate.shape) {
        const edge = world((x / 100 - 0.5) * plate.w, (y / 100 - 0.5) * plate.h)
        assert.ok(edge.x >= 0 && edge.x <= 100 && edge.y >= 0 && edge.y <= 100, `第 ${index + 1} 关`)
      }
      for (const screw of plate.screws) positions.set(screw.id, world(screw.x, screw.y))
    }
    let game = startGame(level)
    for (const id of solutions[index].split(' ')) {
      const point = positions.get(id)
      for (const screw of screws) {
        if (screw.id === id || !game.remaining.includes(screw.id) || isCovered(level, game, screw)) continue
        const other = positions.get(screw.id)
        assert.ok(Math.hypot(point.x - other.x, point.y - other.y) >= diameter, `第 ${index + 1} 关 ${id} ${screw.id}`)
      }
      game = removeScrew(level, game, id)
    }
  }
})
