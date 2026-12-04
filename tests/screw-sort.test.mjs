import assert from 'node:assert/strict'
import test from 'node:test'
import {
  activeBoxCount, getScrews, isCovered, isPlatePresent, levels, removeScrew, startGame, trayCapacity,
} from '../src/features/screw-sort/model.ts'

const solutions = [
  'a1 a2 a3 b1 b2 b3 c2 c1 d2 d1 e1 e2',
  'a3 b1 b3 c1 c2 d1 c3 b2 a1 a2 d2 d3',
  'b1 b2 c1 c3 c4 d2 e2 d1 c2 e3 a3 b3 a1 a2 e1',
  'c1 d1 d3 d4 e1 f3 f1 a3 c2 b1 b3 e2 b2 a1 f2 a2 d2 f4',
  'b3 c2 d1 d3 g1 e1 f3 f4 g2 f2 a3 c1 b2 b1 a1 a2 e2 f1 d2 d4 g3',
  'b3 d3 d4 e1 f3 h4 g2 d1 g3 h3 c1 c2 e2 a3 b1 g1 b2 a1 a2 f1 h1 d2 f2 h2',
  'a3 b3 g2 g3 h3 i1 d2 c2 e3 f1 d1 f2 g1 e1 i3 e2 j1 j3 j2 c1 b1 b2 a1 a2 e4 i2 h1 g4 h2 j4',
  'b3 c2 d1 e1 e3 e4 g4 f1 g1 h1 d2 g3 j1 f2 j3 e2 k2 k3 c1 l2 b1 b2 a1 a2 a3 h2 g2 j2 i1 k1 i2 i3 l1',
]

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
  const after = removeScrew(level, before, 'd1')
  assert.deepEqual(after.boxes[0], { color: 'teal', count: 0 })
  assert.equal(after.nextBox, 5)
  assert.deepEqual(after.tray, ['rose'])
})

test('后三关第五个暂存孔占用后判负，重开恢复盘面', () => {
  for (const [index, moves] of [
    [5, ['a3', 'c1', 'c2', 'b1', 'b2']],
    [6, ['c2', 'd1', 'e1', 'e3', 'f1']],
    [7, ['d2', 'f1', 'f2', 'e2', 'g1']],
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

test('八关均可无道具通关并归位全部螺丝', () => {
  assert.equal(levels.length, solutions.length)
  for (const [index, level] of levels.entries()) {
    const game = play(level, startGame(level), solutions[index].split(' '))
    assert.equal(game.status, 'won', level.name)
    assert.deepEqual(game.tray, [], level.name)
    assert.deepEqual(game.remaining, [], level.name)
    assert.ok(game.boxes.every(box => box === null), level.name)
  }
})

test('后续关卡逐步增加螺丝、遮挡与叠板深度，露出的螺丝分开排布', () => {
  const counts = []
  const blocked = []
  const depths = []
  for (const level of levels) {
    const start = startGame(level)
    const screws = getScrews(level)
    counts.push(screws.length)
    blocked.push(screws.filter(screw => isCovered(level, start, screw)).length)
    const depth = plate => {
      const covering = level.plates.filter(candidate => plate.screws.some(screw => isCovered(level, {
        ...start, remaining: candidate.screws.map(({ id }) => id),
      }, screw)))
      return 1 + Math.max(0, ...covering.map(depth))
    }
    depths.push(Math.max(...level.plates.map(depth)))

    const positions = []
    for (const plate of level.plates) {
      const angle = plate.angle * Math.PI / 180
      const world = (x, y) => ({
        x: plate.x + x * Math.cos(angle) - y * Math.sin(angle),
        y: plate.y + x * Math.sin(angle) + y * Math.cos(angle),
      })
      for (const x of [-plate.w / 2, plate.w / 2]) {
        for (const y of [-plate.h / 2, plate.h / 2]) {
          const corner = world(x, y)
          assert.ok(corner.x > 0 && corner.x < 100 && corner.y > 0 && corner.y < 100, level.name)
        }
      }
      for (const screw of plate.screws) {
        if (!isCovered(level, start, screw)) positions.push(world(screw.x, screw.y))
      }
    }
    for (const [index, point] of positions.entries()) {
      for (const other of positions.slice(index + 1)) {
        assert.ok(Math.hypot(point.x - other.x, point.y - other.y) > 7.9, level.name)
      }
    }
  }
  assert.deepEqual(counts, [12, 12, 15, 18, 21, 24, 30, 33])
  assert.deepEqual(blocked, [0, 2, 3, 5, 5, 7, 8, 11])
  assert.deepEqual(depths, [1, 2, 2, 3, 3, 3, 4, 4])
})
