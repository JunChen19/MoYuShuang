export const colors = {
  amber: { name: '琥珀', light: '#ffc867', dark: '#ac611f' },
  teal: { name: '青绿', light: '#78dfc4', dark: '#207d6c' },
  violet: { name: '薰衣草', light: '#c4b5fb', dark: '#6651a4' },
  rose: { name: '珊瑚红', light: '#ffa49c', dark: '#a84449' },
  sky: { name: '湖蓝', light: '#82cfff', dark: '#326f9e' },
  lime: { name: '嫩绿', light: '#cde77c', dark: '#617b27' },
} as const

export type Color = keyof typeof colors
export type Screw = { id: string; x: number; y: number; color: Color }
type Outline = readonly (readonly [number, number])[]
type Plate = { x: number; y: number; w: number; h: number; angle: number; tint: string; shape: Outline; screws: Screw[] }
export type Level = { name: string; plates: Plate[]; queue: Color[] }
type Box = { color: Color; count: number }
export type Game = { remaining: string[]; boxes: (Box | null)[]; tray: Color[]; nextBox: number; status: 'playing' | 'won' | 'lost' }

const outlines = {
  chamfer: [[16, 0], [91, 0], [100, 26], [100, 76], [84, 100], [10, 100], [0, 76], [0, 24]],
  capsule: [[50, 0], [75, 4], [93, 12], [100, 23], [100, 77], [93, 88], [75, 96], [50, 100],
    [25, 96], [7, 88], [0, 77], [0, 23], [7, 12], [25, 4]],
  ellipse: Array.from({ length: 32 }, (_, index) => {
    const angle = index * Math.PI / 16
    return [50 + 50 * Math.cos(angle), 50 + 50 * Math.sin(angle)] as const
  }),
  shield: [[12, 0], [88, 0], [100, 18], [100, 66], [50, 100], [0, 66], [0, 18]],
  notched: [[0, 0], [100, 0], [100, 100], [61, 100], [61, 75], [39, 75], [39, 100], [0, 100]],
  slanted: [[13, 0], [100, 0], [87, 100], [0, 100]],
} satisfies Record<string, Outline>

function plate(id: string, tint: string, x: number, y: number, w: number, h: number, angle: number, outline: keyof typeof outlines, layout: [number, number, Color][]): Plate {
  return { x, y, w, h, angle, tint, shape: outlines[outline], screws: layout.map(([x, y, color], index) => ({ id: id + (index + 1), x, y, color })) }
}

export const levels: Level[] = [
  {
    name: '晨间检修',
    queue: ['amber', 'teal', 'violet'],
    plates: [
      plate('a', '#b69e68', 22, 26, 28, 20, -7, 'notched', [[-8, -5, 'amber'], [8, -5, 'teal'], [-8, 5, 'violet'], [8, 5, 'violet']]),
      plate('b', '#32957d', 72, 33, 26, 10, -12, 'slanted', [[8, 0, 'teal'], [0, 0, 'amber'], [-8, 0, 'teal']]),
      plate('c', '#7861a8', 47, 65, 24, 12, 9, 'ellipse', [[-7, 0, 'violet'], [7, 0, 'amber']]),
    ],
  },
  {
    name: '交错支架',
    queue: ['teal', 'rose', 'amber', 'violet'],
    plates: [
      plate('a', '#32957d', 22, 34, 28, 14, 10, 'chamfer', [[9, 0, 'violet'], [0, 0, 'teal'], [-9, 0, 'rose']]),
      plate('b', '#7861a8', 22, 27, 12, 30, -11, 'capsule', [[0, -10, 'rose'], [0, 0, 'violet'], [0, 10, 'teal']]),
      plate('c', '#ae6663', 72, 32, 26, 10, 12, 'slanted', [[-8, 0, 'amber'], [0, 0, 'teal'], [8, 0, 'rose']]),
      plate('d', '#427ba1', 53, 80, 28, 14, 10, 'chamfer', [[9, 0, 'amber'], [0, 0, 'amber'], [-9, 0, 'violet']]),
    ],
  },
  {
    name: '夜班总装',
    queue: ['violet', 'amber', 'rose', 'teal', 'sky'],
    plates: [
      plate('a', '#7861a8', 23, 33, 28, 14, -10, 'chamfer', [[-9, 0, 'rose'], [0, 0, 'amber'], [9, 0, 'sky']]),
      plate('b', '#ae6663', 23, 26, 12, 30, 11, 'capsule', [[0, -10, 'rose'], [0, 0, 'amber'], [0, 10, 'sky']]),
      plate('c', '#427ba1', 73, 34, 28, 20, 7, 'notched', [[8, -5, 'rose'], [-8, -5, 'teal'], [8, 5, 'violet'], [-8, 5, 'amber']]),
      plate('d', '#758b43', 69, 23, 24, 12, -9, 'ellipse', [[7, 0, 'teal'], [-7, 0, 'violet']]),
      plate('e', '#b69e68', 39, 72, 26, 10, 12, 'slanted', [[-8, 0, 'sky'], [0, 0, 'violet'], [8, 0, 'teal']]),
    ],
  },
  {
    name: '双轨校准',
    queue: ['teal', 'amber', 'sky', 'rose', 'violet', 'lime'],
    plates: [
      plate('a', '#ae6663', 23, 29, 28, 14, 10, 'chamfer', [[9, 0, 'lime'], [0, 0, 'rose'], [-9, 0, 'rose']]),
      plate('b', '#427ba1', 23, 22, 12, 30, -11, 'capsule', [[0, -10, 'amber'], [0, 0, 'sky'], [0, 10, 'violet']]),
      plate('c', '#758b43', 20, 15, 24, 12, -9, 'ellipse', [[7, 0, 'teal'], [-7, 0, 'rose']]),
      plate('d', '#b69e68', 71, 41, 28, 20, -7, 'notched', [[-8, -5, 'amber'], [8, -5, 'violet'], [-8, 5, 'sky'], [8, 5, 'teal']]),
      plate('e', '#32957d', 75, 30, 24, 12, 9, 'ellipse', [[-7, 0, 'sky'], [7, 0, 'violet']]),
      plate('f', '#7861a8', 41, 77, 28, 20, 7, 'notched', [[8, -5, 'teal'], [-8, -5, 'lime'], [8, 5, 'amber'], [-8, 5, 'lime']]),
    ],
  },
  {
    name: '工位联调',
    queue: ['rose', 'violet', 'lime', 'sky', 'teal', 'amber', 'rose'],
    plates: [
      plate('a', '#427ba1', 21, 30, 28, 14, -10, 'chamfer', [[-9, 0, 'teal'], [0, 0, 'violet'], [9, 0, 'amber']]),
      plate('b', '#758b43', 21, 23, 12, 30, 11, 'capsule', [[0, -10, 'violet'], [0, 0, 'lime'], [0, 10, 'rose']]),
      plate('c', '#b69e68', 24, 16, 24, 12, 9, 'ellipse', [[-7, 0, 'amber'], [7, 0, 'lime']]),
      plate('d', '#32957d', 77, 34, 28, 20, 7, 'notched', [[8, -5, 'violet'], [-8, -5, 'teal'], [8, 5, 'rose'], [-8, 5, 'amber']]),
      plate('e', '#7861a8', 73, 23, 24, 12, -9, 'ellipse', [[7, 0, 'rose'], [-7, 0, 'rose']]),
      plate('f', '#ae6663', 25, 76, 28, 20, -7, 'notched', [[-8, -5, 'rose'], [8, -5, 'teal'], [-8, 5, 'sky'], [8, 5, 'sky']]),
      plate('g', '#427ba1', 66, 78, 28, 14, 10, 'chamfer', [[9, 0, 'lime'], [0, 0, 'sky'], [-9, 0, 'rose']]),
    ],
  },
  {
    name: '分区装配',
    queue: ['amber', 'sky', 'teal', 'violet', 'lime', 'rose', 'violet', 'amber'],
    plates: [
      plate('a', '#758b43', 19, 31, 28, 14, 10, 'chamfer', [[9, 0, 'violet'], [0, 0, 'sky'], [-9, 0, 'rose']]),
      plate('b', '#b69e68', 19, 24, 12, 30, -11, 'capsule', [[0, -10, 'rose'], [0, 0, 'violet'], [0, 10, 'teal']]),
      plate('c', '#32957d', 16, 17, 24, 12, -9, 'ellipse', [[7, 0, 'lime'], [-7, 0, 'lime']]),
      plate('d', '#7861a8', 78, 27, 28, 20, -7, 'notched', [[-8, -5, 'violet'], [8, -5, 'violet'], [-8, 5, 'sky'], [8, 5, 'teal']]),
      plate('e', '#ae6663', 82, 16, 24, 12, 9, 'ellipse', [[-7, 0, 'amber'], [7, 0, 'lime']]),
      plate('f', '#427ba1', 37, 79, 28, 14, 10, 'chamfer', [[9, 0, 'amber'], [0, 0, 'teal'], [-9, 0, 'amber']]),
      plate('g', '#758b43', 37, 72, 12, 30, -11, 'capsule', [[0, -10, 'rose'], [0, 0, 'amber'], [0, 10, 'violet']]),
      plate('h', '#b69e68', 76, 68, 28, 20, -7, 'notched', [[-8, -5, 'amber'], [8, -5, 'amber'], [-8, 5, 'violet'], [8, 5, 'sky']]),
    ],
  },
  {
    name: '交叉返工',
    queue: ['teal', 'rose', 'sky', 'lime', 'amber', 'violet', 'lime', 'rose', 'amber', 'sky'],
    plates: [
      plate('a', '#b69e68', 18, 30, 28, 14, -10, 'chamfer', [[-9, 0, 'rose'], [0, 0, 'teal'], [9, 0, 'sky']]),
      plate('b', '#32957d', 18, 23, 12, 30, 11, 'capsule', [[0, -10, 'rose'], [0, 0, 'amber'], [0, 10, 'sky']]),
      plate('c', '#7861a8', 21, 16, 24, 12, 9, 'ellipse', [[-7, 0, 'sky'], [7, 0, 'lime']]),
      plate('d', '#ae6663', 16, 14, 11, 22, -15, 'shield', [[0, -6, 'amber'], [0, 6, 'sky']]),
      plate('e', '#427ba1', 51, 32, 28, 20, 7, 'notched', [[8, -5, 'violet'], [-8, -5, 'lime'], [8, 5, 'lime'], [-8, 5, 'sky']]),
      plate('f', '#758b43', 47, 21, 24, 12, -9, 'ellipse', [[7, 0, 'lime'], [-7, 0, 'amber']]),
      plate('g', '#b69e68', 80, 28, 28, 20, -7, 'notched', [[-8, -5, 'amber'], [8, -5, 'teal'], [-8, 5, 'rose'], [8, 5, 'sky']]),
      plate('h', '#32957d', 30, 78, 28, 14, 10, 'chamfer', [[9, 0, 'violet'], [0, 0, 'violet'], [-9, 0, 'rose']]),
      plate('i', '#7861a8', 30, 71, 12, 30, -11, 'capsule', [[0, -10, 'teal'], [0, 0, 'amber'], [0, 10, 'rose']]),
      plate('j', '#ae6663', 71, 77, 28, 20, -7, 'notched', [[-8, -5, 'lime'], [8, -5, 'rose'], [-8, 5, 'lime'], [8, 5, 'amber']]),
    ],
  },
  {
    name: '总成验收',
    queue: ['sky', 'violet', 'amber', 'rose', 'teal', 'lime', 'rose', 'sky', 'teal', 'violet', 'amber'],
    plates: [
      plate('a', '#32957d', 18, 33, 28, 14, 10, 'chamfer', [[9, 0, 'teal'], [0, 0, 'lime'], [-9, 0, 'amber']]),
      plate('b', '#7861a8', 18, 26, 12, 30, -11, 'capsule', [[0, -10, 'teal'], [0, 0, 'teal'], [0, 10, 'violet']]),
      plate('c', '#ae6663', 15, 19, 24, 12, -9, 'ellipse', [[7, 0, 'sky'], [-7, 0, 'amber']]),
      plate('d', '#427ba1', 20, 17, 11, 22, 15, 'shield', [[0, -6, 'sky'], [0, 6, 'teal']]),
      plate('e', '#758b43', 49, 25, 28, 20, -7, 'notched', [[-8, -5, 'sky'], [8, -5, 'rose'], [-8, 5, 'amber'], [8, 5, 'violet']]),
      plate('f', '#b69e68', 53, 14, 24, 12, 9, 'ellipse', [[-7, 0, 'rose'], [7, 0, 'lime']]),
      plate('g', '#32957d', 82, 31, 28, 20, 7, 'notched', [[8, -5, 'rose'], [-8, -5, 'violet'], [8, 5, 'teal'], [-8, 5, 'sky']]),
      plate('h', '#7861a8', 78, 20, 24, 12, -9, 'ellipse', [[7, 0, 'violet'], [-7, 0, 'violet']]),
      plate('i', '#ae6663', 23, 79, 28, 14, -10, 'chamfer', [[-9, 0, 'lime'], [0, 0, 'sky'], [9, 0, 'teal']]),
      plate('j', '#427ba1', 23, 72, 12, 30, 11, 'capsule', [[0, -10, 'rose'], [0, 0, 'violet'], [0, 10, 'amber']]),
      plate('k', '#758b43', 58, 78, 28, 14, 10, 'chamfer', [[9, 0, 'amber'], [0, 0, 'rose'], [-9, 0, 'rose']]),
      plate('l', '#b69e68', 55, 64, 24, 12, -9, 'ellipse', [[7, 0, 'amber'], [-7, 0, 'sky']]),
    ],
  },
]

export const trayCapacity = 5
export const activeBoxCount = 3
export const getScrews = (level: Level) => level.plates.flatMap(plate => plate.screws)
export const isPlatePresent = (game: Game, plate: Plate) => plate.screws.some(screw => game.remaining.includes(screw.id))

export function startGame(level: Level): Game {
  return { remaining: getScrews(level).map(screw => screw.id), boxes: level.queue.slice(0, activeBoxCount).map(color => ({ color, count: 0 })), tray: [], nextBox: activeBoxCount, status: 'playing' }
}

function rotate(x: number, y: number, angle: number) {
  const radians = angle * Math.PI / 180
  return { x: x * Math.cos(radians) - y * Math.sin(radians), y: x * Math.sin(radians) + y * Math.cos(radians) }
}

function overlapsPlate(x: number, y: number, plate: Plate) {
  const radius = 3.6
  if (Math.abs(x) > plate.w / 2 + radius || Math.abs(y) > plate.h / 2 + radius) return false

  let inside = false
  for (const [index, [currentX, currentY]] of plate.shape.entries()) {
    const [nextX, nextY] = plate.shape[(index + 1) % plate.shape.length]
    const startX = (currentX / 100 - 0.5) * plate.w
    const startY = (currentY / 100 - 0.5) * plate.h
    const endY = (nextY / 100 - 0.5) * plate.h
    const dx = (nextX / 100 - 0.5) * plate.w - startX
    const dy = endY - startY
    const offsetX = x - startX
    const offsetY = y - startY
    const projection = Math.max(0, Math.min(1, (offsetX * dx + offsetY * dy) / (dx * dx + dy * dy)))
    if (Math.hypot(offsetX - projection * dx, offsetY - projection * dy) < radius) return true

    // A horizontal ray crosses the outline only when its endpoints straddle the ray.
    if ((startY > y) !== (endY > y) && offsetX < offsetY * dx / dy) inside = !inside
  }
  return inside
}

export function isCovered(level: Level, game: Game, screw: Screw) {
  const index = level.plates.findIndex(plate => plate.screws.includes(screw))
  const ownPlate = level.plates[index]
  const position = rotate(screw.x, screw.y, ownPlate.angle)
  return level.plates.slice(index + 1).some(plate => {
    if (!isPlatePresent(game, plate)) return false
    const point = rotate(position.x + ownPlate.x - plate.x, position.y + ownPlate.y - plate.y, -plate.angle)
    return overlapsPlate(point.x, point.y, plate)
  })
}

export function removeScrew(level: Level, game: Game, id: string): Game {
  const screw = getScrews(level).find(screw => screw.id === id)
  if (game.status !== 'playing' || !screw || !game.remaining.includes(id) || isCovered(level, game, screw)) return game

  let tray = [...game.tray]
  let nextBox = game.nextBox
  const destination = game.boxes.findIndex(box => box?.color === screw.color)
  const boxes = game.boxes.map((box, index) => {
    if (!box || index !== destination) return box
    let currentBox: Box | null = { ...box, count: box.count + 1 }
    while (currentBox?.count === 3) {
      const color: Color | undefined = level.queue[nextBox]
      if (!color) return null
      nextBox++
      let count = 0
      tray = tray.filter(screwColor => {
        if (screwColor !== color || count === 3) return true
        count++
        return false
      })
      currentBox = { color, count }
    }
    return currentBox
  })
  if (destination < 0) tray.push(screw.color)
  const remaining = game.remaining.filter(screwId => screwId !== id)
  const status = tray.length >= trayCapacity ? 'lost' : remaining.length === 0 ? 'won' : 'playing'
  return { remaining, boxes, tray, nextBox, status }
}
