export const colors = {
  amber: { name: '琥珀', light: '#ffc867', dark: '#ac611f' },
  teal: { name: '青绿', light: '#78dfc4', dark: '#207d6c' },
  violet: { name: '薰衣草', light: '#c4b5fb', dark: '#6651a4' },
  rose: { name: '珊瑚红', light: '#ffa49c', dark: '#a84449' },
  sky: { name: '湖蓝', light: '#82cfff', dark: '#326f9e' },
  lime: { name: '嫩绿', light: '#cde77c', dark: '#617b27' },
  graphite: { name: '石墨灰', light: '#9aa6b5', dark: '#455368' },
} as const

export type Color = keyof typeof colors
export type Screw = { id: string; x: number; y: number; color: Color }
type Outline = readonly (readonly [number, number])[]
type Plate = {
  x: number; y: number; w: number; h: number; angle: number; tint: string
  outline: keyof typeof outlines
  finish: 'gloss' | 'rings' | 'facets' | 'panels'
  shape: Outline
  screws: Screw[]
}
export type Level = { name: string; plates: Plate[]; queue: Color[]; screwRadius?: number }
type Box = { color: Color; count: number }
export type Game = { remaining: string[]; boxes: (Box | null)[]; tray: Color[]; nextBox: number; status: 'playing' | 'won' | 'lost' }

const oval = Array.from({ length: 32 }, (_, index) => {
  const angle = index * Math.PI / 16
  return [50 + 50 * Math.cos(angle), 50 + 50 * Math.sin(angle)] as const
})
const rightAngles = [[0, 0], [100, 0], [100, 100], [0, 100]] as const

const outlines = {
  circle: oval,
  ellipse: oval,
  triangle: [[48, 0], [52, 0], [100, 93], [97, 100], [3, 100], [0, 93]],
  square: rightAngles,
  rectangle: rightAngles,
  chamfer: [[16, 0], [91, 0], [100, 26], [100, 76], [84, 100], [10, 100], [0, 76], [0, 24]],
  capsule: [[50, 0], [75, 4], [93, 12], [100, 23], [100, 77], [93, 88], [75, 96], [50, 100],
    [25, 96], [7, 88], [0, 77], [0, 23], [7, 12], [25, 4]],
  shield: [[12, 0], [88, 0], [100, 18], [100, 66], [50, 100], [0, 66], [0, 18]],
  notched: [[0, 0], [100, 0], [100, 100], [61, 100], [61, 75], [39, 75], [39, 100], [0, 100]],
  slanted: [[13, 0], [100, 0], [87, 100], [0, 100]],
  diamond: [[50, 0], [100, 50], [50, 100], [0, 50]],
} satisfies Record<string, Outline>

const finishes = {
  circle: 'rings', ellipse: 'gloss', triangle: 'facets', square: 'panels', rectangle: 'facets',
  chamfer: 'panels', capsule: 'gloss', shield: 'facets', notched: 'panels', slanted: 'facets', diamond: 'facets',
} as const satisfies Record<keyof typeof outlines, Plate['finish']>

function plate(id: string, tint: string, x: number, y: number, w: number, h: number, angle: number, outline: keyof typeof outlines, layout: [number, number, Color][]): Plate {
  return { x, y, w, h, angle, tint, outline, finish: finishes[outline], shape: outlines[outline], screws: layout.map(([x, y, color], index) => ({ id: id + (index + 1), x, y, color })) }
}

const openingLevels: Level[] = [
  {
    name: '晨间检修',
    queue: ['rose', 'sky', 'amber', 'teal'],
    plates: [
      plate('a', '#f69bb1', 26, 25, 33, 33, -10, 'circle', [[-6, -3, 'rose'], [6, -4, 'sky'], [0, 7, 'amber']]),
      plate('b', '#f4dc79', 72, 26, 35, 30, 12, 'triangle', [[0, -1, 'rose'], [-7, 8, 'amber'], [7, 8, 'sky']]),
      plate('c', '#83dcc1', 49, 49, 24, 13, -18, 'ellipse', [[-4.5, 0, 'teal'], [4.5, 0, 'rose']]),
      plate('d', '#b0a1f2', 25, 71, 24, 24, -9, 'square', [[-5, -5, 'sky'], [5, 5, 'teal']]),
      plate('e', '#78c9ec', 70, 76, 42, 15, 14, 'rectangle', [[-11, 0, 'teal'], [10, 0, 'amber']]),
    ],
  },
  {
    name: '交错支架',
    queue: ['teal', 'rose', 'amber', 'violet'],
    plates: [
      plate('a', '#83dcc1', 22, 34, 28, 14, 10, 'chamfer', [[9, 0, 'violet'], [0, 0, 'teal'], [-9, 0, 'rose']]),
      plate('b', '#b0a1f2', 22, 27, 12, 30, -11, 'capsule', [[0, -10, 'rose'], [0, 0, 'violet'], [0, 10, 'teal']]),
      plate('c', '#f69bb1', 72, 31, 24, 24, 12, 'square', [[-8, 0, 'amber'], [0, 0, 'teal'], [8, 0, 'rose']]),
      plate('d', '#78c9ec', 53, 76, 34, 16, 10, 'ellipse', [[9, 0, 'amber'], [0, 0, 'amber'], [-9, 0, 'violet']]),
    ],
  },
  {
    name: '夜班总装',
    queue: ['violet', 'amber', 'rose', 'teal', 'sky'],
    plates: [
      plate('a', '#b0a1f2', 23, 33, 28, 14, -10, 'chamfer', [[-9, 0, 'rose'], [0, 0, 'amber'], [9, 0, 'sky']]),
      plate('b', '#f69bb1', 23, 26, 12, 30, 11, 'capsule', [[0, -10, 'rose'], [0, 0, 'amber'], [0, 10, 'sky']]),
      plate('c', '#78c9ec', 73, 34, 28, 20, 7, 'notched', [[8, -5, 'rose'], [-8, -5, 'teal'], [8, 5, 'violet'], [-8, 5, 'amber']]),
      plate('d', '#f5ad91', 69, 23, 24, 12, -9, 'ellipse', [[7, 0, 'teal'], [-7, 0, 'violet']]),
      plate('e', '#f4dc79', 39, 72, 36, 13, 12, 'rectangle', [[-8, 0, 'sky'], [0, 0, 'violet'], [8, 0, 'teal']]),
    ],
  },
  {
    name: '双轨校准',
    queue: ['teal', 'amber', 'sky', 'rose', 'violet', 'lime'],
    plates: [
      plate('a', '#f69bb1', 23, 29, 28, 14, 10, 'chamfer', [[9, 0, 'lime'], [0, 0, 'rose'], [-9, 0, 'rose']]),
      plate('b', '#78c9ec', 23, 22, 12, 30, -11, 'capsule', [[0, -10, 'amber'], [0, 0, 'sky'], [0, 10, 'violet']]),
      plate('c', '#f5ad91', 20, 15, 24, 12, -9, 'ellipse', [[7, 0, 'teal'], [-7, 0, 'rose']]),
      plate('d', '#f4dc79', 71, 41, 28, 20, -7, 'notched', [[-8, -5, 'amber'], [8, -5, 'violet'], [-8, 5, 'sky'], [8, 5, 'teal']]),
      plate('e', '#83dcc1', 75, 30, 24, 12, 9, 'ellipse', [[-7, 0, 'sky'], [7, 0, 'violet']]),
      plate('f', '#b0a1f2', 41, 75, 30, 30, 7, 'square', [[8, -5, 'teal'], [-8, -5, 'lime'], [8, 5, 'amber'], [-8, 5, 'lime']]),
    ],
  },
  {
    name: '工位联调',
    queue: ['rose', 'violet', 'lime', 'sky', 'teal', 'amber', 'rose'],
    plates: [
      plate('a', '#78c9ec', 21, 30, 28, 14, -10, 'chamfer', [[-9, 0, 'teal'], [0, 0, 'violet'], [9, 0, 'amber']]),
      plate('b', '#f5ad91', 21, 23, 12, 30, 11, 'capsule', [[0, -10, 'violet'], [0, 0, 'lime'], [0, 10, 'rose']]),
      plate('c', '#f4dc79', 24, 16, 24, 12, 9, 'ellipse', [[-7, 0, 'amber'], [7, 0, 'lime']]),
      plate('d', '#83dcc1', 77, 34, 28, 20, 7, 'notched', [[8, -5, 'violet'], [-8, -5, 'teal'], [8, 5, 'rose'], [-8, 5, 'amber']]),
      plate('e', '#b0a1f2', 73, 23, 24, 12, -9, 'ellipse', [[7, 0, 'rose'], [-7, 0, 'rose']]),
      plate('f', '#f69bb1', 25, 76, 29, 29, -7, 'circle', [[-8, -5, 'rose'], [8, -5, 'teal'], [-8, 5, 'sky'], [8, 5, 'sky']]),
      plate('g', '#78c9ec', 66, 78, 28, 14, 10, 'chamfer', [[9, 0, 'lime'], [0, 0, 'sky'], [-9, 0, 'rose']]),
    ],
  },
  {
    name: '分区装配',
    queue: ['amber', 'sky', 'teal', 'violet', 'lime', 'rose', 'violet', 'amber'],
    plates: [
      plate('a', '#f5ad91', 19, 31, 28, 14, 10, 'chamfer', [[9, 0, 'violet'], [0, 0, 'sky'], [-9, 0, 'rose']]),
      plate('b', '#f4dc79', 19, 24, 12, 30, -11, 'capsule', [[0, -10, 'rose'], [0, 0, 'violet'], [0, 10, 'teal']]),
      plate('c', '#83dcc1', 16, 17, 24, 12, -9, 'ellipse', [[7, 0, 'lime'], [-7, 0, 'lime']]),
      plate('d', '#b0a1f2', 78, 27, 28, 20, -7, 'notched', [[-8, -5, 'violet'], [8, -5, 'violet'], [-8, 5, 'sky'], [8, 5, 'teal']]),
      plate('e', '#f69bb1', 82, 16, 24, 12, 9, 'ellipse', [[-7, 0, 'amber'], [7, 0, 'lime']]),
      plate('f', '#78c9ec', 37, 79, 28, 14, 10, 'chamfer', [[9, 0, 'amber'], [0, 0, 'teal'], [-9, 0, 'amber']]),
      plate('g', '#f5ad91', 37, 72, 12, 30, -11, 'capsule', [[0, -10, 'rose'], [0, 0, 'amber'], [0, 10, 'violet']]),
      plate('h', '#f4dc79', 76, 68, 33, 26, -7, 'triangle', [[0, -4, 'amber'], [-9, 8, 'amber'], [0, 8, 'violet'], [9, 8, 'sky']]),
    ],
  },
  {
    name: '交叉返工',
    queue: ['teal', 'rose', 'sky', 'lime', 'amber', 'violet', 'lime', 'rose', 'amber', 'sky'],
    plates: [
      plate('a', '#f4dc79', 18, 30, 28, 14, -10, 'chamfer', [[-9, 0, 'rose'], [0, 0, 'teal'], [9, 0, 'sky']]),
      plate('b', '#83dcc1', 18, 23, 12, 30, 11, 'capsule', [[0, -10, 'rose'], [0, 0, 'amber'], [0, 10, 'sky']]),
      plate('c', '#b0a1f2', 21, 16, 24, 12, 9, 'ellipse', [[-7, 0, 'sky'], [7, 0, 'lime']]),
      plate('d', '#f69bb1', 16, 14, 11, 22, -15, 'shield', [[0, -6, 'amber'], [0, 4.5, 'sky']]),
      plate('e', '#78c9ec', 51, 32, 28, 20, 7, 'notched', [[8, -5, 'violet'], [-8, -5, 'lime'], [8, 5, 'lime'], [-8, 5, 'sky']]),
      plate('f', '#f5ad91', 47, 21, 24, 12, -9, 'ellipse', [[7, 0, 'lime'], [-7, 0, 'amber']]),
      plate('g', '#f4dc79', 80, 28, 28, 28, -7, 'square', [[-8, -5, 'amber'], [8, -5, 'teal'], [-8, 5, 'rose'], [8, 5, 'sky']]),
      plate('h', '#83dcc1', 30, 78, 28, 14, 10, 'chamfer', [[9, 0, 'violet'], [0, 0, 'violet'], [-9, 0, 'rose']]),
      plate('i', '#b0a1f2', 30, 71, 12, 30, -11, 'capsule', [[0, -10, 'teal'], [0, 0, 'amber'], [0, 10, 'rose']]),
      plate('j', '#f69bb1', 71, 77, 38, 18, -7, 'rectangle', [[-8, -5, 'lime'], [8, -5, 'rose'], [-8, 5, 'lime'], [8, 5, 'amber']]),
    ],
  },
  {
    name: '总成验收',
    queue: ['sky', 'violet', 'amber', 'rose', 'teal', 'lime', 'rose', 'sky', 'teal', 'violet', 'amber'],
    plates: [
      plate('a', '#83dcc1', 20, 34, 34, 14, 10, 'rectangle', [[9, 0, 'teal'], [0, 0, 'lime'], [-9, 0, 'amber']]),
      plate('b', '#b0a1f2', 18, 26, 12, 30, -11, 'capsule', [[0, -10, 'teal'], [0, 0, 'teal'], [0, 10, 'violet']]),
      plate('c', '#f69bb1', 15, 19, 24, 12, -9, 'ellipse', [[7, 0, 'sky'], [-7, 0, 'amber']]),
      plate('d', '#78c9ec', 20, 17, 11, 22, 15, 'shield', [[0, -6, 'sky'], [0, 4.5, 'teal']]),
      plate('e', '#f5ad91', 50, 29, 29, 29, -7, 'square', [[-8, -5, 'sky'], [8, -5, 'rose'], [-8, 5, 'amber'], [8, 5, 'violet']]),
      plate('f', '#f4dc79', 55, 16, 24, 24, 9, 'circle', [[-7, 0, 'rose'], [7, 0, 'lime']]),
      plate('g', '#83dcc1', 81, 35, 30, 23, 7, 'notched', [[8, -5, 'rose'], [-8, -5, 'violet'], [8, 5, 'teal'], [-8, 5, 'sky']]),
      plate('h', '#b0a1f2', 78, 20, 24, 12, -9, 'ellipse', [[7, 0, 'violet'], [-7, 0, 'violet']]),
      plate('i', '#f69bb1', 23, 79, 28, 14, -10, 'chamfer', [[-9, 0, 'lime'], [0, 0, 'sky'], [9, 0, 'teal']]),
      plate('j', '#78c9ec', 22, 71, 21, 21, 11, 'circle', [[-5, -4, 'rose'], [5, -4, 'violet'], [0, 5, 'amber']]),
      plate('k', '#f5ad91', 65, 78, 35, 14, 10, 'rectangle', [[9, 0, 'amber'], [0, 0, 'rose'], [-9, 0, 'rose']]),
      plate('l', '#f4dc79', 70, 58, 26, 24, -9, 'triangle', [[5, 5, 'amber'], [-5, 5, 'sky']]),
    ],
  },
]

// Approved challenge boards in local percentage coordinates.
type CampaignNumber = 5 | 20 | 50 | 100
type CampaignOutline = 'circle' | 'ellipse' | 'rectangle' | 'square' | 'triangle' | 'notched' | 'capsule' | 'shield' | 'diamond'
type Paint = 'pink' | 'sky' | 'yellow' | 'teal' | 'lilac' | 'lime' | 'peach'
type ColorCode = 'r' | 's' | 'a' | 't' | 'v' | 'l' | 'g'
type ScrewLayout = readonly [x: number, y: number, color: ColorCode]
type PlateLayout = readonly [outline: CampaignOutline, x: number, y: number, width: number, height: number,
  angle: number, paint: Paint, screws: readonly ScrewLayout[]]

const milestoneLayouts: Record<CampaignNumber, readonly PlateLayout[]> = {
  5: [
    ['rectangle', 48, 52, 74, 20, 24, 'sky', [[14, 50, 's'], [56, 50, 't'], [87, 50, 'a']]],
    ['rectangle', 53, 48, 69, 18, -33, 'peach', [[13, 50, 'r'], [48, 50, 'a'], [85, 50, 'v']]],
    ['square', 32, 34, 30, 30, -12, 'lilac', [[27, 25, 'v'], [73, 29, 's'], [36, 73, 'l']]],
    ['triangle', 62, 33, 31, 34, 19, 'yellow', [[49, 39, 'a'], [28, 77, 'v'], [72, 76, 'r']]],
    ['ellipse', 38, 60, 35, 23, -25, 'teal', [[20, 50, 't'], [48, 51, 's'], [79, 49, 'v']]],
    ['notched', 65, 64, 33, 27, 17, 'lime', [[19, 52, 'l'], [52, 32, 't'], [81, 58, 'v']]],
    ['shield', 50, 49, 39, 39, -7, 'pink', [[27, 27, 'r'], [73, 28, 'v'], [50, 62, 'l']]],
  ],
  20: [
    ['rectangle', 49, 50, 86, 17, 28, 'sky', [[12, 50, 's'], [88, 50, 't']]],
    ['rectangle', 52, 48, 84, 17, -28, 'peach', [[13, 50, 'r'], [88, 50, 'v']]],
    ['rectangle', 51, 51, 78, 16, 76, 'teal', [[12, 50, 't'], [49, 50, 'l'], [87, 50, 's']]],
    ['square', 32, 34, 30, 30, -16, 'lilac', [[24, 27, 'v'], [74, 31, 's'], [34, 72, 'r']]],
    ['triangle', 66, 32, 38, 34, 22, 'yellow', [[50, 38, 'v'], [26, 77, 'r'], [73, 77, 'l']]],
    ['notched', 28, 59, 39, 26, 10, 'pink', [[20, 51, 'r'], [50, 31, 't'], [81, 57, 'v']]],
    ['circle', 72, 54, 30, 30, -10, 'lime', [[33, 31, 'l'], [69, 33, 't'], [53, 72, 's']]],
    ['diamond', 55, 71, 29, 39, -18, 'lilac', [[50, 21, 'v'], [29, 52, 's'], [64, 61, 'r']]],
    ['capsule', 59, 29, 34, 13, -13, 'sky', [[19, 50, 's'], [51, 50, 't'], [82, 50, 'v']]],
    ['ellipse', 34, 66, 34, 19, -27, 'teal', [[20, 50, 't'], [50, 50, 'a'], [80, 50, 'l']]],
    ['shield', 50, 49, 44, 43, 9, 'pink', [[33, 28, 'r'], [66, 28, 'l'], [27, 54, 'a'], [72, 54, 'a'], [50, 74, 'l']]],
  ],
  50: [
    ['rectangle', 47, 50, 82, 17, -28, 'lilac', [[24, 51, 'l'], [76, 51, 'r']]],
    ['notched', 53, 48, 81, 22, 32, 'sky', [[24, 51, 'r'], [76, 51, 'l']]],
    ['capsule', 48, 51, 17, 81, -14, 'teal', [[50, 25, 's'], [50, 75, 'l']]],
    ['rectangle', 50, 49, 82, 16, 6, 'peach', [[24, 51, 'a'], [76, 51, 't']]],
    ['square', 35, 35, 29, 29, 16, 'yellow', [[30, 38, 'r'], [70, 37, 'v'], [51, 71, 's']]],
    ['ellipse', 67, 36, 39, 23, -31, 'pink', [[24, 51, 'a'], [50, 49, 'v'], [76, 51, 'v']]],
    ['triangle', 64, 63, 38, 34, 32, 'teal', [[50, 42, 't'], [31, 76, 'a'], [69, 76, 's']]],
    ['notched', 34, 64, 43, 22, -11, 'lilac', [[24, 51, 's'], [50, 49, 'r'], [76, 51, 's']]],
    ['capsule', 33, 44, 19, 50, -31, 'sky', [[50, 25, 't'], [50, 50, 'r'], [50, 75, 'l']]],
    ['rectangle', 63, 54, 49, 14, 21, 'yellow', [[24, 51, 's'], [50, 49, 'r'], [76, 51, 'l']]],
    ['diamond', 57, 31, 29, 30, 4, 'lime', [[50, 26, 's'], [28, 55, 't'], [71, 55, 's']]],
    ['ellipse', 43, 70, 43, 19, 27, 'pink', [[24, 51, 't'], [50, 49, 'v'], [76, 51, 'a']]],
    ['triangle', 66, 47, 37, 32, -75, 'peach', [[50, 42, 'v'], [31, 76, 'v'], [69, 76, 'a']]],
    ['square', 42, 43, 24, 24, -19, 'teal', [[30, 38, 'l'], [70, 37, 'r'], [51, 71, 't']]],
    ['shield', 49, 48, 49, 46, -9, 'pink', [[35, 24, 's'], [62, 24, 'a'], [24, 52, 'r'], [50, 48, 'l'], [75, 51, 'l'], [35, 73, 'r'], [63, 73, 'l']]],
  ],
  100: [
    ['rectangle', 49, 48, 86, 17, -25, 'sky', [[24, 51, 'r'], [76, 51, 'v']]],
    ['notched', 51, 47, 83, 22, 34, 'lilac', [[24, 51, 's'], [76, 51, 'l']]],
    ['capsule', 48, 48, 16, 84, -10, 'yellow', [[50, 25, 'a'], [50, 75, 'r']]],
    ['rectangle', 51, 52, 84, 17, 2, 'pink', [[24, 51, 't'], [76, 51, 's']]],
    ['capsule', 52, 48, 16, 83, 37, 'teal', [[50, 25, 'l'], [50, 75, 't']]],
    ['square', 29, 32, 28, 28, -14, 'peach', [[30, 38, 'r'], [51, 71, 'v']]],
    ['ellipse', 66, 31, 44, 22, -29, 'pink', [[24, 51, 's'], [50, 49, 't'], [76, 51, 'l']]],
    ['notched', 36, 63, 55, 22, 28, 'lime', [[24, 51, 'a'], [50, 49, 'v'], [76, 51, 'r']]],
    ['triangle', 70, 63, 39, 33, 23, 'yellow', [[50, 42, 'v'], [31, 76, 'r'], [69, 76, 'a']]],
    ['ellipse', 31, 50, 39, 20, -44, 'sky', [[24, 51, 'l'], [50, 49, 's'], [76, 51, 't']]],
    ['square', 66, 47, 32, 32, 15, 'lilac', [[30, 38, 'v'], [70, 37, 'a'], [51, 71, 'v']]],
    ['rectangle', 51, 65, 57, 14, -20, 'teal', [[24, 51, 's'], [50, 49, 't'], [76, 51, 'l']]],
    ['shield', 43, 30, 28, 29, -17, 'yellow', [[28, 33, 't'], [72, 32, 'l'], [50, 66, 's']]],
    ['diamond', 64, 34, 31, 30, 4, 'peach', [[50, 26, 'v'], [28, 55, 'r'], [71, 55, 'a']]],
    ['capsule', 39, 57, 17, 53, 24, 'pink', [[50, 25, 'l'], [50, 50, 's'], [50, 75, 't']]],
    ['triangle', 59, 65, 36, 33, -29, 'sky', [[50, 42, 'r'], [31, 76, 'a'], [69, 76, 'v']]],
    ['ellipse', 66, 51, 33, 20, 25, 'lime', [[24, 51, 'a'], [50, 49, 'v'], [76, 51, 'r']]],
    ['rectangle', 42, 44, 44, 14, -23, 'lilac', [[24, 51, 't'], [50, 49, 'l'], [76, 51, 's']]],
    ['circle', 50, 49, 52, 52, -8, 'peach', [[31, 24, 'v'], [52, 20, 'r'], [70, 31, 'a'], [22, 49, 'v'], [49, 47, 't'], [75, 52, 'v'], [29, 69, 'l'], [49, 77, 's'], [68, 70, 'a']]],
  ],
}

const campaignColors: Partial<Record<number, readonly [queue: string, colors: string]>> = {
  5: ['rsalvtv', 'staravvslavrtsvltvrvl'],
  9: ['rsalvtrsa', 'trsarlaaraastasvrrlrvslstvs'],
  10: ['trlasvtrl', 'starlrlsavvlsrvatlrlttrrttl'],
  11: ['arsvltarsv', 'varvtatasrlrtvrvvvaslsslrsrsaa'],
  12: ['tsavrltsav', 'vtttaavvatsrvrsllsastsasvraltv'],
  13: ['ratlvsratl', 'tllrtslrarlvrsvtsralaaalavttrt'],
  14: ['ltsrvaltsr', 'rrsastrsvlrrlslslstttrvaaltltv'],
  15: ['lsarvtlsar', 'ssvrarslsstrlraaalvttralrsllva'],
  16: ['ltavsrltavs', 'stvsrtvlvsaarsasvalsrtlvaltvttlal'],
  17: ['rlsatvrlsat', 'srslatastlravvrrtttlslavalasrlstr'],
  18: ['arstvlarstv', 'sstrrtavlavattvarrravrltsvvstsasl'],
  19: ['ralsvtralsv', 'trsvvlsvlsstllrarrasalvvtsvaralar'],
  20: ['tavtsrgrllv', 'gtrvtlsvgrvrlrtvltsvsrgtvtalrlaal'],
  21: ['tsgrvaltsgr', 'tsrtgrgtlsasglagrsvgavtrvrsgrtstl'],
  22: ['agrtslvagrt', 'strggggtavtarlrvtrlvaaslstgragtar'],
  23: ['vtsagrlvtsa', 'vtalvstvlatrasvvtvgsrrsaastggalts'],
  24: ['lvsrgtalvsr', 'lrlrrslsrstavsavvgglvsgrstavtvllr'],
  25: ['vglastrvgla', 'aalavtagrsvvvssavgtgtlrgalvgrllgl'],
  26: ['vlgstravlgs', 'gllsvasavatssvrtvgsltgsrrvvlgggll'],
  27: ['rsvtlgarsvt', 'vtttsrssvavatrvarglsrvsgtglrvltsr'],
  28: ['avrltgsavrl', 'rsllsrgvtvaslttlagvgavlalrarvrrav'],
  29: ['vralsgtvral', 'lralvaalrvlrvtstlgslagrvrtvsraavg'],
  30: ['gsvratlgsvr', 'gsrslvvtlvggssalgattvarrrrsvvrsgg'],
  31: ['gvrstalgvrst', 'vvtavrrttssggrgltarlsrgvaslstsvggrvt'],
  32: ['tavlsrgtavls', 'vlvglasvalalrtggsstttvarartsslvalsvt'],
  33: ['svargltsvarg', 'rvraagvrsltsgatsvvggsrvalargrlagvtss'],
  34: ['ltvrsagltvrs', 'gsgrslsgvrsvllstrrrvsavtttlvtvlatlar'],
  35: ['alvrgstalvrg', 'ggtvvgartrllgrvlvaalsgtgrvlvaararlss'],
  36: ['sgtlvrasgtlvr', 'vrrrgvlvtsllrggttatsgvagralvvrllgstssts'],
  37: ['rlgsvtarlgsvt', 'tttsasrgvvvllglvltrsvaavrtgtgrssgglrrls'],
  38: ['rtsvlgartsvlg', 'tgsvglvvlgrlaasstrlvgagsgtrrlvstrvtsrtl'],
  39: ['arvstglarvstg', 'salgstvtvggasrstgrsrsvagtgrlvtvltarraav'],
  40: ['trvglsatrvgls', 'gasslvlarvtrlvtstglsggtgtravsrllsvrvtgr'],
  41: ['gsvtarlgsvtarl', 'alrltlargsvgarvtvtlragasrlsvstlssgtrgvgtva'],
  42: ['agtvlsragtvlsr', 'srgrsrgvttllgaglavssttrlaargtsrvslvaavlgvt'],
  43: ['agvslrtagvslrt', 'rrrlsttvlalttsgggsrstvrsavglaglsrgtavvvaal'],
  44: ['lstarvglstarvg', 'trsvgggavrrvrstsaagglsaltatrsgavvvllstllrt'],
  45: ['tlvsgartlvsgar', 'rlrasaarsvggtrtvttgsvrvrgalttssgllgvllavsa'],
  46: ['grltvsagrltvsag', 'lssggvasvgtsrrvgtgaravltgrtgvalrslvtsalaglrtg'],
  47: ['rtglvasrtglvasr', 'rsarssrsalgvrtaltggvllasltvvlstvargavrgtrgtrr'],
  48: ['rglstavrglstavr', 'trarlvvvtrrasatltrgsrggtgvaavlsrglassgrstvllr'],
  49: ['atrgvlsatrgvlsa', 'lavsasagvrsvatrtagvlststrtllvgargvlgagarlasrt'],
  50: ['slrgavlvtrslasr', 'lrrlslagrvsavvtassrstrlsrlstsgvavvalrgsarllrl'],
  51: ['trlagsvtrlagsvt', 'atlvlsvsvtlvrtaagglstgvtrvatggtssgraltrrslrat'],
  52: ['agsrtvlagsrtvla', 'lrratlavgaraggatsvtrltsvlltsavlsatvggrsvgrasa'],
  53: ['saglvrtsaglvrts', 'stgavstllrsrgtrrvtlsvsltravassvstgrgagvgsllaa'],
  54: ['lgastrvlgastrvl', 'varrrvvtgassgtllvllaavlsgallttsrrtgggarlvstls'],
  55: ['ltsarvgltsarvgl', 'rllgavglralslrtglsrgstgvtsvtaarvgltlasvslravt'],
  56: ['trsalgvtrsalgvt', 'gvatalttvsvtgllarvrgstgvlasglgrtraratrsvsttsl'],
  57: ['grltvsagrltvsag', 'vagvtsgaavaratsglltrgsltlstvtlggalvrggsvgrrrs'],
  58: ['tgrsavltgrsavlt', 'atttvtllrsalargstvrssvvlgsastraglalgrtgvgtvtr'],
  59: ['asrvgtlasrvgtla', 'vattlrrtaaavglaslgsrgsvavaavtgtlllvgrrsssgart'],
  60: ['vtarlgsvtarlgsv', 'sravgvggrllltvsrssgrlalvtalvtgvsrsgtvtaravatv'],
  61: ['vsrgaltvsrgaltv', 'vtalrtrsvarggvgtvsvagastltvsarlatllgsvrsvvrgl'],
  62: ['gvsartlgvsartlg', 'rgllrasrglvtgtgaatalgvlagsrtgsgrvlvttsvsravgs'],
  63: ['vgarsltvgarsltv', 'llrvvvtttlalrstggvlrasatvgrasgtvsrgsargavlsvv'],
  64: ['lvtrsgalvtrsgal', 'vgglsllrrarsaavtrgtllstalgarsgsvvvlrtstltavgl'],
  65: ['rlstgvarlstgvar', 'rsgavsavvvvlstlaarglarrsltrggvrtgttarsgrllrst'],
  66: ['ravglstravglstr', 'rrslavtgvssltgtasttlrrrrvlggtavasvslgrlrgvraa'],
  67: ['tvrsalgtvrsalgt', 'lgttlrgtggalartsgasttvrvavssatlltlssvarrrgvvt'],
  68: ['sgvrltasgvrltas', 'assalsartstarlvsvrtgvsssgtlvlgvrralagstglrtvg'],
  69: ['atvrlgsatvrlgsa', 'ravglagssvrsragrlvslsvgatrsrgtlvlataalvtattag'],
  70: ['vasrgtlvasrgtlv', 'vtsvstvsglvlvlgralrrrtglrtgtgvalaatavsgarvvss'],
  71: ['stvgarlstvgarls', 'rsaslgsrrgllastalvvrgtrtslrsglavtsaassvgtgvvt'],
  72: ['vtsalgrvtsalgrv', 'lrravvavggtrsrlarslvrgasgvtstllgalagtvtssvvtv'],
  73: ['gatlsrvgatlsrvg', 'lggrsvrrgrvlvrasttsltalavggtsrgaslvvagggastlt'],
  74: ['lsgvratlsgvratl', 'tatlratgltlrravtlvalsvggralavgssvrvrslgtslgls'],
  75: ['rltavsgrltavsgr', 'rrsgalgarstvavagssgvvaglgtttlrtlrvlrrvsrsrtla'],
  76: ['arlgtsvarlgtsva', 'vrlvasasgavttglsttlgtlrrstvrggavassaraavlrgal'],
  77: ['srlavtgsrlavtgs', 'atsgvvlsgslaavsgattlrtvsaltvrgrrsgsratlglrsvs'],
  78: ['grlatvsgrlatvsg', 'ggsstgrtstravlvvrvlsasvrgggaglttgaaarllrvsltg'],
  79: ['gsraltvgsraltvg', 'lgaagvgvtgsvrlatslrrssgslvarltlagvtaggtsgrtrv'],
  80: ['stalvgrstalvgrs', 'gsargagrrlavssvtgrvslvlralslgtslvrttsssvatatg'],
  81: ['avtrglsavtrglsav', 'vvsgsasstvstrgrtlalaaaalrrgvvlgglrvrtvaltgvatvas'],
  82: ['tsvlrgatsvlrgats', 'ssgavatvrgtslttgsrglvssttrlrlaralggasstlrvtatsvv'],
  83: ['gavtslrgavtslrga', 'saaraggrlaaaltslrrtstragsglgvrtgsvggvtavvltsgavl'],
  84: ['lrgsvatlrgsvatlr', 'rllrgalatlrtlvsattvsrrlvssvrglltsratrgvasvglgagr'],
  85: ['lrsgvtalrsgvtalr', 'ltaltarlrvsgrtrsgrvavggavgllltrarsatgvtlsvlssrrl'],
  86: ['lrtagvslrtagvslrt', 'trltsrgrslrlasrtlvvglgsvagtgrtaglaltavaslvvttrrrslt'],
  87: ['alrtgsvalrtgsvalr', 'slslravrvrlragatltvralrasltstvrgstgrglavgvrslglataa'],
  88: ['sltargvsltargvslt', 'tsltgvtaalvaltvssllvtrvggsgrvrrrataggrsllsltsstalts'],
  89: ['glrvtasglrvtasglr', 'sraragtllagsgtvarlgrvgsrvgllrsrtsalgtvttslgvlglrvar'],
  90: ['agtsrvlagtsrvlagt', 'tgagatgvtagsgtgvtllvgrsrtlsrlssarsvgarvtaltltgvaraa'],
  91: ['tsavrlgtsavrlgtsav', 'srlvavsgtgstlglavvttsgsraavvgavvrltrsrlrassttvsgttaala'],
  92: ['tgalsvrtgalsvrtgal', 'avaaaglrglvtgtrrlrssltvstllartlaggvrltvtsstgvagaastglg'],
  93: ['atslrgvatslrgvatsl', 'ltllvsgagtsarvarstasslvrsagtvtllrrsltggtsalvalstrvatga'],
  94: ['lrgavstlrgavstlrga', 'gasraggasgtrlalsttrrltvllravvgtrrvgstslslvvaalggragalr'],
  95: ['lrtasgvlrtasgvlrta', 'valtsatrttrvvrtrllragsrvgtaagagtlgsagsslvlrlavtltlrars'],
  96: ['lrgsvatlrgsvatlrgsv', 'rvtgsvlggllarrvagtsglrvltasgvvsvasltvartrlsrvassrgglgltrs'],
  97: ['vasltrgvasltrgvaslt', 'alttassvttsrgvslsrlagasgltglavlrsrtlvvgavltratvgltvrsvaas'],
  98: ['vlrtsagvlrtsagvlrts', 'ssrtaslrsgtvsvaggrlvtsatlgvrvaltsgtlgtrartsasrvtrvrvllllv'],
  99: ['gvtraslgvtraslgvtra', 'raavrvtstrvtvlvaglalsarglggalgrattrstrasstvrvggvtstvlaggr'],
  100: ['vatvgalssvtlsralrvt', 'rvslartsltgvstlavrvgalstvavstltlsvralstravavrtlsvgavtvlsa'],
}

const campaignOutlines: Partial<Record<CampaignOutline, Outline>> = {
  rectangle: [[0, 12], [5, 0], [95, 0], [100, 12], [100, 88], [95, 100], [5, 100], [0, 88]],
  notched: [[0, 3], [3, 0], [97, 0], [100, 3], [100, 100], [65, 100], [65, 74], [35, 74], [35, 100], [0, 100]],
  capsule: [[18, 0], [82, 0], [94, 12], [100, 32], [100, 68], [94, 88], [82, 100], [18, 100], [6, 88], [0, 68], [0, 32], [6, 12]],
  shield: [[12, 0], [88, 0], [100, 18], [100, 65], [50, 100], [0, 65], [0, 18]],
}

const paint = { pink: '#f69bb1', sky: '#78c9ec', yellow: '#f4dc79', teal: '#83dcc1',
  lilac: '#b0a1f2', lime: '#cde77c', peach: '#f5ad91' } satisfies Record<Paint, string>
const colorByCode = { r: 'rose', s: 'sky', a: 'amber', t: 'teal', v: 'violet', l: 'lime',
  g: 'graphite' } satisfies Record<ColorCode, Color>

const milestoneNames: Record<CampaignNumber, string> = {
  5: '交错拆卸', 20: '斜向搭接', 50: '交叉压板', 100: '多层总成',
}
const milestoneRadii: Record<CampaignNumber, number> = { 5: 3.4, 20: 3.2, 50: 2.95, 100: 2.75 }
const paintNames = Object.keys(paint) as Paint[]

function buildChallenge(levelNumber: number): Level {
  const template = levelNumber === 5 ? 5 : levelNumber <= 20 ? 20 : levelNumber <= 50 ? 50 : 100
  const exact = levelNumber === template
  const previous = template === 20 ? 8 : template === 50 ? 20 : 50
  const previousRadius = previous === 8 ? 3.6 : milestoneRadii[previous]
  const radius = exact ? milestoneRadii[template] : previousRadius
    + (milestoneRadii[template] - previousRadius) * (levelNumber - previous) / (template - previous)
  const source = milestoneLayouts[template]
  const [queue, colorCodes] = campaignColors[levelNumber] ?? ['', '']
  let colorIndex = 0

  // Keep the crossing base and the top cover. Progressively add middle plates within each tier.
  const omissions = exact ? 0 : Math.min(Math.floor((template - levelNumber) / 5), template === 20 ? 2 : 4)
  const middle = source.map((_, index) => index)
    .filter(index => index >= 4 && index < source.length - 1 && source[index][7].length === 3)
  const removed = new Set(middle.map((_, index) => middle[(index + levelNumber) % middle.length]).slice(0, omissions))
  const quarterTurn = exact ? 0 : ((levelNumber * 3 + Math.floor(levelNumber / 4)) % 4) * 90
  const inset = exact ? 1 : 0.9 + (levelNumber % 5) * 0.012
  const plates = source.filter((_, index) => !removed.has(index)).map(([outline, x, y, w, h, angle, pigment, screws], index) => {
    const center = rotate(x - 50, y - 50, quarterTurn)
    const nudgeX = exact ? 0 : (((levelNumber * 13 + index * 7) % 9) - 4) / 3
    const nudgeY = exact ? 0 : (((levelNumber * 7 + index * 11) % 9) - 4) / 3
    const nudgeAngle = exact ? 0 : ((levelNumber + index * 3) % 7) - 3
    const width = w * inset
    const height = h * inset
    const tint = exact ? pigment : paintNames[(paintNames.indexOf(pigment) + levelNumber) % paintNames.length]
    const part = plate(String.fromCharCode(97 + index), paint[tint], 50 + center.x * inset + nudgeX,
      50 + center.y * inset + nudgeY, width, height, angle + quarterTurn + nudgeAngle, outline,
      screws.map(([sx, sy, original]) => [
        (sx / 100 - 0.5) * width, (sy / 100 - 0.5) * height,
        colorByCode[(colorCodes[colorIndex++] || original) as ColorCode],
      ]))
    part.shape = campaignOutlines[outline] ?? part.shape
    return part
  })

  return {
    name: exact ? milestoneNames[template] : template === 20 ? '斜向搭接' : template === 50 ? '交叉压板' : '多层总成',
    plates,
    queue: Array.from(queue, code => colorByCode[code as ColorCode]),
    screwRadius: radius,
  }
}

export const levels = Array.from({ length: 100 }, (_, index) =>
  index < openingLevels.length && index !== 4 ? openingLevels[index] : buildChallenge(index + 1))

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

function overlapsPlate(x: number, y: number, plate: Plate, radius: number) {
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
    return overlapsPlate(point.x, point.y, plate, level.screwRadius ?? 3.6)
  })
}

type ContainerSlot = { kind: 'tray'; slot: number } | { kind: 'box'; box: number; slot: number }
export type ScrewTransfer = { color: Color; from: { kind: 'board' } | { kind: 'tray'; slot: number }; to: ContainerSlot }

export function removeScrew(level: Level, game: Game, id: string, onTransfer?: (transfer: ScrewTransfer) => void): Game {
  const screw = getScrews(level).find(screw => screw.id === id)
  if (game.status !== 'playing' || !screw || !game.remaining.includes(id) || isCovered(level, game, screw)) return game

  let tray = game.tray.map((color, slot) => ({ color, slot }))
  let nextBox = game.nextBox
  const destination = game.boxes.findIndex(box => box?.color === screw.color)
  const boxes = game.boxes.map((box, index) => {
    if (!box || index !== destination) return box
    onTransfer?.({ color: screw.color, from: { kind: 'board' }, to: { kind: 'box', box: index, slot: box.count } })
    let currentBox: Box | null = { ...box, count: box.count + 1 }
    while (currentBox?.count === 3) {
      const color: Color | undefined = level.queue[nextBox]
      if (!color) return null
      nextBox++
      let count = 0
      tray = tray.filter(waiting => {
        if (waiting.color !== color || count === 3) return true
        onTransfer?.({ color, from: { kind: 'tray', slot: waiting.slot }, to: { kind: 'box', box: index, slot: count } })
        count++
        return false
      })
      currentBox = { color, count }
    }
    return currentBox
  })
  if (destination < 0) {
    onTransfer?.({ color: screw.color, from: { kind: 'board' }, to: { kind: 'tray', slot: tray.length } })
    tray.push({ color: screw.color, slot: tray.length })
  }
  const remaining = game.remaining.filter(screwId => screwId !== id)
  const status = tray.length >= trayCapacity ? 'lost' : remaining.length === 0 ? 'won' : 'playing'
  return { remaining, boxes, tray: tray.map(({ color }) => color), nextBox, status }
}
