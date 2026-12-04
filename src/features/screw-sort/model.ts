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
type Plate = { x: number; y: number; w: number; h: number; angle: number; tint: string; screws: Screw[] }
export type Level = { name: string; plates: Plate[]; queue: Color[] }
type Box = { color: Color; count: number }
export type Game = { remaining: string[]; boxes: (Box | null)[]; tray: Color[]; nextBox: number; status: 'playing' | 'won' | 'lost' }

function plate(id: string, tint: string, x: number, y: number, w: number, h: number, angle: number, layout: [number, number, Color][]): Plate {
  return { x, y, w, h, angle, tint, screws: layout.map(([x, y, color], index) => ({ id: id + (index + 1), x, y, color })) }
}

export const levels: Level[] = [
  {
    name: '晨间检修',
    queue: ['amber', 'teal', 'violet', 'rose'],
    plates: [
      plate('a', '#b69e68', 48, 62, 70, 32, -13, [[-26,-8,'violet'],[25,-8,'rose'],[-23,8,'rose'],[23,8,'violet']]),
      plate('b', '#32957d', 49, 45, 28, 63, 24, [[-7,-23,'amber'],[7,-21,'teal'],[-6,21,'amber'],[6,22,'teal']]),
      plate('c', '#7861a8', 54, 41, 66, 23, -10, [[-26,-4,'amber'],[-18,4,'teal'],[17,-4,'violet'],[26,4,'rose']]),
    ],
  },
  {
    name: '交错支架',
    queue: ['teal', 'rose', 'amber', 'violet'],
    plates: [
      plate('a', '#7861a8', 51, 52, 70, 36, 16, [[-25,-8,'amber'],[24,-8,'violet'],[-25,8,'violet'],[24,8,'amber']]),
      plate('b', '#b69e68', 47, 51, 30, 67, -24, [[-7,-24,'teal'],[6,-23,'rose'],[-6,22,'teal'],[6,22,'rose']]),
      plate('c', '#ae6663', 49, 48, 69, 21, 22, [[-26,-3,'amber'],[-16,4,'teal'],[17,-3,'rose'],[27,4,'violet']]),
    ],
  },
  {
    name: '夜班总装',
    queue: ['violet', 'amber', 'rose', 'teal'],
    plates: [
      plate('a', '#b69e68', 50, 62, 69, 26, -8, [[-26,-5,'rose'],[25,-5,'teal'],[-23,5,'amber']]),
      plate('b', '#ae6663', 46, 49, 26, 63, -32, [[-6,-23,'teal'],[7,-20,'violet'],[1,22,'rose']]),
      plate('c', '#32957d', 52, 47, 66, 24, 21, [[-26,-4,'violet'],[-15,5,'teal'],[25,2,'amber']]),
      plate('d', '#7861a8', 52, 38, 27, 55, 22, [[1,-19,'amber'],[-6,0,'rose'],[4,18,'violet']]),
    ],
  },
  {
    name: '双轨校准',
    queue: ['teal', 'amber', 'sky', 'rose', 'violet'],
    plates: [
      plate('a', '#b69e68', 48, 65, 68, 23, -10, [[-26,-3,'sky'],[0,4,'violet'],[25,-3,'amber']]),
      plate('b', '#32957d', 49, 37, 65, 21, 12, [[-25,2,'teal'],[0,-4,'violet'],[24,2,'rose']]),
      plate('c', '#427ba1', 42, 49, 20, 66, -22, [[0,-24,'amber'],[-2,1,'sky'],[1,24,'rose']]),
      plate('d', '#7861a8', 60, 53, 21, 65, 22, [[1,-24,'sky'],[1,1,'rose'],[-1,24,'violet']]),
      plate('e', '#667c8e', 49, 48, 65, 18, -5, [[-24,0,'teal'],[0,0,'teal'],[24,0,'amber']]),
    ],
  },
  {
    name: '工位联调',
    queue: ['rose', 'violet', 'lime', 'sky', 'teal', 'amber'],
    plates: [
      plate('a', '#427ba1', 52, 65, 66, 22, 12, [[-25,1,'sky'],[0,-3,'amber'],[25,1,'teal']]),
      plate('b', '#b69e68', 51, 35, 70, 21, -11, [[-26,-1,'amber'],[0,3,'sky'],[26,-1,'teal']]),
      plate('c', '#32957d', 62, 49, 21, 66, -23, [[-1,-24,'lime'],[2,0,'amber'],[-1,24,'rose']]),
      plate('d', '#758b43', 39, 51, 22, 62, 25, [[0,-23,'lime'],[-2,1,'violet'],[1,23,'teal']]),
      plate('e', '#7861a8', 53, 58, 61, 17, -13, [[-23,0,'sky'],[0,0,'rose'],[23,0,'violet']]),
      plate('f', '#ae6663', 49, 43, 62, 17, 15, [[-23,0,'rose'],[0,0,'lime'],[23,0,'violet']]),
    ],
  },
]

export const trayCapacity = 5
export const getScrews = (level: Level) => level.plates.flatMap(plate => plate.screws)
export const isPlatePresent = (game: Game, plate: Plate) => plate.screws.some(screw => game.remaining.includes(screw.id))

export function startGame(level: Level): Game {
  return { remaining: getScrews(level).map(screw => screw.id), boxes: level.queue.slice(0, 2).map(color => ({ color, count: 0 })), tray: [], nextBox: 2, status: 'playing' }
}

function rotate(x: number, y: number, angle: number) {
  const radians = angle * Math.PI / 180
  return { x: x * Math.cos(radians) - y * Math.sin(radians), y: x * Math.sin(radians) + y * Math.cos(radians) }
}

export function isCovered(level: Level, game: Game, screw: Screw) {
  const index = level.plates.findIndex(plate => plate.screws.includes(screw))
  const ownPlate = level.plates[index]
  const position = rotate(screw.x, screw.y, ownPlate.angle)
  return level.plates.slice(index + 1).some(plate => {
    if (!isPlatePresent(game, plate)) return false
    const point = rotate(position.x + ownPlate.x - plate.x, position.y + ownPlate.y - plate.y, -plate.angle)
    return Math.hypot(Math.max(0, Math.abs(point.x) - plate.w / 2), Math.max(0, Math.abs(point.y) - plate.h / 2)) < 3.6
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
      const count = tray.filter(screwColor => screwColor === color).length
      tray = tray.filter(screwColor => screwColor !== color)
      currentBox = { color, count }
    }
    return currentBox
  })
  if (destination < 0) tray.push(screw.color)
  const remaining = game.remaining.filter(screwId => screwId !== id)
  const status = tray.length >= trayCapacity ? 'lost' : remaining.length === 0 ? 'won' : 'playing'
  return { remaining, boxes, tray, nextBox, status }
}
