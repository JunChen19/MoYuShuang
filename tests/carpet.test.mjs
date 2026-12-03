import test from 'node:test'
import assert from 'node:assert/strict'
import { applyStroke, createCarpet, H, isCarpetState, PATTERNS, progress, W } from '../src/features/carpet/model.ts'

const at = (x, y) => ({ x, y })
const swipe = (state, tool, y) => applyStroke(state, tool, at(0, y), at(1, y))

test('清洗工具沿整条划线作用并覆盖到地毯边缘', () => {
  let state = createCarpet('persian')
  const firstRow = state.dirt.slice(0, W)
  assert.equal(swipe(state, 'brush', 0), state)
  state = swipe(state, 'vacuum', 0)
  assert.deepEqual(state.debris.slice(0, W), Array(W).fill(0))
  state = swipe(state, 'foam', 0)
  assert.deepEqual(state.foam.slice(0, W), Array(W).fill(1))
  assert.equal(swipe(state, 'dry', 0), state)
  state = swipe(state, 'brush', 0)
  assert.ok(state.dirt.slice(0, W).every((dirt, x) => dirt < firstRow[x]))
  assert.equal(state.foam[W - 1], 1)
  state = swipe(state, 'extract', 0)
  assert.equal(state.foam[W - 1], 0)
  assert.ok(state.wet[W - 1] > 0)
  state = swipe(state, 'dry', 0)
  assert.equal(state.wet[W - 1], 0)
  assert.equal(state.dirt[W * (H - 1)], createCarpet('persian').dirt[W * (H - 1)])
})

test('八款地毯可单次逐行扫完五个阶段，达到门槛后自动清理残留', () => {
  assert.equal(new Set(PATTERNS.map(pattern => pattern.id)).size, 8)
  for (const { id } of PATTERNS) {
    let state = createCarpet(id)
    assert.equal(progress(state).overall, 0)
    for (const tool of ['vacuum', 'foam', 'brush', 'extract', 'dry']) {
      for (let row = 0; row <= 14; row++) state = swipe(state, tool, row / 14)
    }
    assert.equal(progress(state).complete, true, id)
    assert.equal(progress(state).overall, 1, id)
    assert.ok(['dirt', 'foam', 'wet', 'debris'].every(layer => !state[layer].some(Boolean)), id)
  }
})

test('存档完整校验并恢复；新建状态可重现但彼此独立', () => {
  const state = createCarpet('koi')
  const saved = JSON.parse(JSON.stringify(state))
  assert.deepEqual(state, createCarpet('koi'))
  assert.notDeepEqual(state.dirt, createCarpet('cosmos').dirt)
  assert.ok(isCarpetState(saved))
  const soaped = applyStroke(saved, 'foam', at(0, 1), at(1, 1))
  assert.equal(soaped.foam.at(-1), 1)
  assert.equal(state.foam.at(-1), 0)
  assert.equal(isCarpetState({ ...state, patternId: 'unknown' }), false)
  assert.equal(isCarpetState({ ...state, wet: Array(W * H) }), false)
  assert.equal(isCarpetState({ ...state, dirt: [.2] }), false)
})

test('同一点轻擦逐次去垢，放开后可继续', () => {
  const center = at(.5, .5)
  const i = Math.floor(H / 2) * W + Math.floor(W / 2)
  let state = createCarpet('persian')
  state = applyStroke(state, 'vacuum', center, center)
  state = applyStroke(state, 'foam', center, center)
  const marked = state.dirt[i]
  state = applyStroke(state, 'brush', center, center)
  assert.ok(state.dirt[i] > 0 && state.dirt[i] < marked)
  for (let repeat = 0; repeat < 4; repeat++) state = applyStroke(state, 'brush', center, center)
  assert.equal(state.dirt[i], 0)
})
