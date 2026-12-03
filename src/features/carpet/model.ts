export type Palette = readonly [background: string, border: string, thread: string, accent: string, light: string]
type Pattern = { id: string; name: string; description: string; palette: Palette }

export const PATTERNS: Pattern[] = [
  { id: 'persian', name: '绛红波斯', description: '绛红底上织着花瓣圆章与金线卷草。', palette: ['#962c3c', '#253045', '#ffd089', '#e18265', '#fee7b3'] },
  { id: 'koi', name: '锦鲤池', description: '两尾锦鲤穿过水纹、睡莲与浮叶。', palette: ['#236e76', '#172f3f', '#90d7c2', '#e8634b', '#ffe9bd'] },
  { id: 'cosmos', name: '靛青星夜', description: '星点、行星与连线交错在靛青色绒面。', palette: ['#222453', '#3a326b', '#cabcfb', '#fa988a', '#fff5c7'] },
  { id: 'geometry', name: '错层方格', description: '以菱形和阶梯组织砖红、墨绿与米白色块。', palette: ['#6c8a76', '#2b504b', '#ffe5bb', '#c36752', '#f9d0a6'] },
  { id: 'botanical', name: '温室标本', description: '蕨叶与野花排列在深绿的花床间。', palette: ['#344f46', '#1c3434', '#a6be7e', '#dfa477', '#f5deb0'] },
  { id: 'waves', name: '潮汐蓝印', description: '蓝白弧纹层层重叠，像渐近岸边的浪。', palette: ['#35668d', '#273756', '#9acde8', '#4b8da7', '#e4f1ed'] },
  { id: 'terrace', name: '赭石梯田', description: '不规则等高线围着几个暖色山丘。', palette: ['#9a5142', '#592e38', '#ebaf82', '#d88361', '#ffe2a1'] },
  { id: 'mosaic', name: '珐琅窗格', description: '六瓣花、八角星与玻璃色拼块交错。', palette: ['#36435e', '#26324a', '#f5ce92', '#4ea29d', '#f0a398'] },
]


export type Tool = 'vacuum' | 'foam' | 'brush' | 'extract' | 'dry'
export type Point = { x: number; y: number }
export type CarpetState = {
  patternId: string
  dirt: number[]
  foam: number[]
  wet: number[]
  debris: number[]
}

export const W = 64
export const H = 80
export const GRID_WIDTH = W
export const GRID_HEIGHT = H
export const CLEAN_THRESHOLD = 0.98
export const TOOL_RADIUS: Record<Tool, number> = {
  vacuum: .065, foam: .075, brush: .075, extract: .07, dry: .082,
}

const SIZE = W * H

function layers(patternId: string) {
  let seed = 0
  for (const character of patternId) seed = Math.imul(seed, 31) + character.charCodeAt(0)
  function random() {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 0x100000000
  }

  const spots = Array.from({ length: 12 }, () => ({
    x: random(), y: random(), spread: .025 + random() * .065, shade: .12 + random() * .35,
  }))
  const dirt = Array.from({ length: SIZE }, (_, index) => {
    const x = (index % W + .5) / W
    const y = (Math.floor(index / W) + .5) / H
    const marks = spots.reduce((shade, spot) => shade + spot.shade
      * Math.exp(-((x - spot.x) ** 2 + (y - spot.y) ** 2) / spot.spread), 0)
    return Math.min(1, .22 + marks + random() * .13)
  })

  const debris = Array<number>(SIZE).fill(0)
  for (let placed = 0; placed < 48; placed++) {
    const index = Math.floor(random() * SIZE)
    debris[index] = .54 + random() * .46
  }
  const totalDirt = dirt.reduce((sum, cell) => sum + cell, 0)
  const totalDebris = debris.reduce((sum, cell) => sum + cell, 0)
  return { dirt, debris, totalDirt, totalDebris }
}

const patterns = new Set(PATTERNS.map(pattern => pattern.id))
const initial = new Map(PATTERNS.map(pattern => [pattern.id, layers(pattern.id)]))

export function createCarpet(patternId = PATTERNS[0].id): CarpetState {
  const id = patterns.has(patternId) ? patternId : PATTERNS[0].id
  const { dirt, debris } = initial.get(id)!
  return { patternId: id, dirt: [...dirt], debris: [...debris], foam: Array(SIZE).fill(0), wet: Array(SIZE).fill(0) }
}

export function isCarpetState(value: unknown): value is CarpetState {
  if (typeof value !== 'object' || value === null) return false
  const { patternId, dirt, foam, wet, debris } = value as Partial<CarpetState>
  return typeof patternId === 'string' && patterns.has(patternId)
    && [dirt, foam, wet, debris].every(layer => Array.isArray(layer) && layer.length === SIZE
      && Array.from(layer).every(cell => typeof cell === 'number' && Number.isFinite(cell) && cell >= 0 && cell <= 1))
}

export function progress(state: CarpetState) {
  const original = initial.get(state.patternId)!
  let totalDirt = 0
  let totalDebris = 0
  let totalFoam = 0
  let totalWet = 0
  let residualDebris = 0
  for (let i = 0; i < SIZE; i++) {
    totalDirt += state.dirt[i]
    totalDebris += state.debris[i]
    totalFoam += state.foam[i]
    totalWet += state.wet[i]
    if (state.debris[i] > 0) residualDebris++
  }
  const dirt = Math.max(0, 1 - totalDirt / original.totalDirt)
  const debris = Math.max(0, 1 - totalDebris / original.totalDebris)
  const foam = 1 - totalFoam / SIZE
  const wet = 1 - totalWet / SIZE
  const complete = [dirt, foam, wet].every(value => value >= CLEAN_THRESHOLD)
    && (debris >= CLEAN_THRESHOLD || residualDebris <= 1)
  const weighted = .15 * debris + dirt * (.55 + .15 * foam + .15 * wet)
  return { dirt, debris, foam, wet, complete, overall: complete ? 1 : Math.min(.99, Math.max(0, weighted)) }
}

function within(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

export function applyStroke(state: CarpetState, tool: Tool, from: Point, to: Point): CarpetState {
  if (![from.x, from.y, to.x, to.y].every(Number.isFinite)) return state
  const radius = TOOL_RADIUS[tool]
  const unit = W / H
  const startX = within(from.x, 0, 1)
  const startY = within(from.y, 0, 1) / unit
  const endX = within(to.x, 0, 1)
  const endY = within(to.y, 0, 1) / unit
  const dx = endX - startX
  const dy = endY - startY
  const lengthSquared = dx * dx + dy * dy

  const left = Math.max(0, Math.floor((Math.min(startX, endX) - radius) * W))
  const right = Math.min(W - 1, Math.floor((Math.max(startX, endX) + radius) * W))
  const top = Math.max(0, Math.floor((Math.min(startY, endY) - radius) * W))
  const bottom = Math.min(H - 1, Math.floor((Math.max(startY, endY) + radius) * W))
  const scrubRate = lengthSquared ? .94 : .28
  let next = state
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const offsetX = (x + .5) / W - startX
      const offsetY = (y + .5) / W - startY
      const fraction = lengthSquared ? within((offsetX * dx + offsetY * dy) / lengthSquared, 0, 1) : 0
      const distance = Math.hypot(offsetX - fraction * dx, offsetY - fraction * dy)
      if (distance >= radius) continue
      const strength = Math.min(1, (1 - distance / radius) * 4)
      const i = y * W + x
      let { dirt, debris, foam, wet } = {
        dirt: state.dirt[i], debris: state.debris[i], foam: state.foam[i], wet: state.wet[i],
      }
      switch (tool) {
        case 'vacuum':
          if (strength > .35) debris = 0
          break
        case 'foam':
          if (debris === 0) {
            foam = Math.max(foam, strength)
            wet = Math.max(wet, .8 * strength)
          }
          break
        case 'brush':
          if (debris === 0 && foam >= .35) dirt = Math.max(0, dirt - strength * scrubRate)
          break
        case 'extract':
          if (foam > 0 || wet > .32) {
            foam = Math.max(0, foam - strength)
            wet = Math.max(0, wet - strength * .48)
          }
          break
        case 'dry':
          if (foam <= .05) wet = Math.max(0, wet - strength)
          break
      }
      if (dirt === state.dirt[i] && debris === state.debris[i] && foam === state.foam[i] && wet === state.wet[i]) continue
      if (next === state) {
        next = { ...state, dirt: [...state.dirt], debris: [...state.debris], foam: [...state.foam], wet: [...state.wet] }
      }
      next.dirt[i] = dirt
      next.debris[i] = debris
      next.foam[i] = foam
      next.wet[i] = wet
    }
  }
  if (next !== state && progress(next).complete) {
    next.dirt.fill(0)
    next.debris.fill(0)
    next.foam.fill(0)
    next.wet.fill(0)
  }
  return next
}
