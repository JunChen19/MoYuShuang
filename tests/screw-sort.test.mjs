import assert from 'node:assert/strict'
import test from 'node:test'
import { getScrews, isCovered, isPlatePresent, levels, removeScrew, startGame, trayCapacity } from '../src/features/screw-sort/model.ts'

const solutions = [
  'a3 a4 b1 b3 b4 c1 c2 c3 c4 a1 a2 b2',
  'b2 b3 b4 c1 c2 c3 c4 a2 a3 b1 a1 a4',
  'a1 a3 c1 c3 d1 d2 d3 b3 c2 a2 b1 b2',
  'a1 c1 d1 d3 e1 e2 e3 d2 a3 b3 c2 c3 a2 b1 b2',
  'b3 c3 d1 e1 e2 f1 f2 f3 b1 e3 c2 d2 d3 a1 c1 a2 a3 b2',
]

const play = (level, game, moves) => moves.split(' ').reduce((state, id) => removeScrew(level, state, id), game)

test('拆空叠板才会解锁下层螺丝，第三颗同色螺丝换盒并清走对应暂存', () => {
  const level = levels[0]
  const lowerScrew = getScrews(level).find(screw => screw.id === 'a1')
  const top = level.plates.at(-1)
  const start = startGame(level)
  assert.ok(isCovered(level, start, lowerScrew))
  assert.equal(removeScrew(level, start, 'a1'), start)

  const beforeSwap = play(level, start, 'a3 a4 b1 b3 b4')
  assert.deepEqual(beforeSwap.tray, ['rose', 'violet'])
  assert.equal(removeScrew(level, beforeSwap, 'a4'), beforeSwap)
  const afterSwap = removeScrew(level, beforeSwap, 'c1')
  assert.deepEqual(afterSwap.boxes[0], { color: 'violet', count: 1 })
  assert.deepEqual(afterSwap.tray, ['rose'])
  const almostClear = play(level, afterSwap, 'c2 c3')
  assert.ok(isPlatePresent(almostClear, top))
  assert.ok(isCovered(level, almostClear, lowerScrew))
  const clear = removeScrew(level, almostClear, 'c4')
  assert.ok(!isPlatePresent(clear, top))
  assert.ok(!isCovered(level, clear, lowerScrew))
})

test('第五个暂存孔占用后判负，重开恢复盘面', () => {
  const level = levels[0]
  const start = startGame(level)
  const nearLoss = play(level, start, 'a3 a4 b1 b4 c1 c2 c3 c4')
  assert.equal(nearLoss.status, 'playing')
  assert.equal(nearLoss.tray.length, trayCapacity - 1)
  const lost = removeScrew(level, nearLoss, 'a1')
  assert.equal(lost.tray.length, trayCapacity)
  assert.equal(lost.status, 'lost')
  assert.equal(removeScrew(level, lost, 'b3'), lost)
  assert.deepEqual(startGame(level), start)
})

test('五道原创关卡均可无道具通关并归位全部螺丝', () => {
  assert.equal(levels.length, solutions.length)
  for (const [index, level] of levels.entries()) {
    const game = play(level, startGame(level), solutions[index])
    assert.equal(game.status, 'won', level.name)
    assert.deepEqual(game.tray, [], level.name)
    assert.deepEqual(game.remaining, [], level.name)
    assert.ok(game.boxes.every(box => box === null), level.name)
  }
})
