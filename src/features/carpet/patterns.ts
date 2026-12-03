import { PATTERNS, type Palette } from './model'
export { PATTERNS } from './model'

type Pen = CanvasRenderingContext2D
const WIDTH = 640
const HEIGHT = 800
const TURN = Math.PI * 2

function line(ctx: Pen, color: string, width: number, points: number[][]) {
  ctx.beginPath()
  points.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))
  ctx.strokeStyle = color
  ctx.lineWidth = width
  ctx.stroke()
}

function polygon(ctx: Pen, x: number, y: number, radii: number[], color: string, rotation = -Math.PI / 2) {
  ctx.beginPath()
  radii.forEach((radius, i) => {
    const angle = rotation + i * TURN / radii.length
    const px = x + Math.cos(angle) * radius
    const py = y + Math.sin(angle) * radius
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.closePath()
  ctx.fillStyle = color
  ctx.fill()
}

function ellipse(ctx: Pen, x: number, y: number, width: number, height: number, color: string, angle = 0) {
  ctx.beginPath()
  ctx.ellipse(x, y, width, height, angle, 0, TURN)
  ctx.fillStyle = color
  ctx.fill()
}

function rosette(ctx: Pen, x: number, y: number, radius: number, petals: number, primary: string, center: string) {
  for (let i = 0; i < petals; i++) {
    const angle = i * TURN / petals
    ellipse(ctx, x + Math.cos(angle) * radius * .49, y + Math.sin(angle) * radius * .49, radius * .49, radius * .19, primary, angle)
  }
  ellipse(ctx, x, y, radius * .25, radius * .25, center)
}

function arabesque(ctx: Pen, palette: Palette) {
  const [bg, navy, gold, coral, ivory] = palette
  for (let y = 110; y < 750; y += 56) {
    for (let x = 95; x < 585; x += 60) {
      rosette(ctx, x + (y % 3) * 8, y, 10, 4, coral, gold)
    }
  }
  ellipse(ctx, 320, 400, 179, 251, gold)
  ellipse(ctx, 320, 400, 169, 239, navy)
  const lobes = Array.from({ length: 32 }, (_, i) => i % 2 ? 124 : 150)
  ctx.save()
  ctx.translate(320, 400)
  ctx.scale(1, 1.44)
  polygon(ctx, 0, 0, lobes, coral)
  polygon(ctx, 0, 0, lobes.map(radius => radius * .91), bg)
  for (let i = 0; i < 12; i++) {
    const a = i * TURN / 12
    rosette(ctx, 95 * Math.cos(a), 95 * Math.sin(a), 22, 5, gold, ivory)
  }
  rosette(ctx, 0, 0, 77, 12, gold, navy)
  rosette(ctx, 0, 0, 48, 8, ivory, bg)
  ctx.restore()
}

function fish(ctx: Pen, x: number, y: number, angle: number, palette: Palette) {
  const [water, ink, mint, ember, cream] = palette
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(angle)
  ctx.beginPath()
  ctx.moveTo(-7, 48)
  ctx.quadraticCurveTo(-42, 75, -36, 99)
  ctx.quadraticCurveTo(-5, 90, 1, 72)
  ctx.quadraticCurveTo(15, 97, 37, 99)
  ctx.quadraticCurveTo(42, 75, 7, 48)
  ctx.fillStyle = mint
  ctx.fill()
  ellipse(ctx, -29, 0, 12, 38, mint, -.52)
  ellipse(ctx, 30, 3, 12, 37, mint, .52)
  ellipse(ctx, 0, 0, 36, 70, cream, .07)
  ellipse(ctx, -7, -29, 25, 24, ember, -.25)
  ellipse(ctx, 11, 17, 24, 24, ember, .2)
  ellipse(ctx, -12, 46, 13, 15, ember, -.3)
  for (let y = -13; y < 41; y += 11) {
    line(ctx, water, 1.7, [[-17, y], [-7, y + 4], [5, y + 5], [16, y]])
  }
  ellipse(ctx, -17, -48, 4, 4, ink)
  ellipse(ctx, 18, -48, 4, 4, ink)
  ctx.restore()
}

function koi(ctx: Pen, palette: Palette) {
  const [, ink, mint, ember, cream] = palette
  for (let y = 92; y < 800; y += 103) {
    for (let x = 86; x < 650; x += 127) {
      ctx.beginPath()
      ctx.arc(x, y, 46, .22, 2.8)
      ctx.strokeStyle = mint
      ctx.lineWidth = 2.5
      ctx.stroke()
    }
  }
  for (const [x, y] of [[131, 166], [498, 236], [150, 629], [484, 665]]) {
    ellipse(ctx, x, y, 28, 17, ink, -.22)
    rosette(ctx, x, y - 8, 20, 7, ember, cream)
  }
  fish(ctx, 220, 351, -.65, palette)
  fish(ctx, 409, 467, 2.51, palette)
}

function cosmos(ctx: Pen, palette: Palette) {
  const [, shade, lilac, peach, cream] = palette
  for (let i = 0; i < 91; i++) {
    const x = 74 + (i * 139.7) % 490
    const y = 76 + (i * 83.3) % 640
    ellipse(ctx, x, y, i % 5 === 0 ? 2.8 : 1.2, i % 5 === 0 ? 2.8 : 1.2, lilac)
  }
  for (const [x, y, radius, color] of [[247, 270, 71, peach], [421, 545, 91, lilac]] as const) {
    ellipse(ctx, x, y, radius, radius, color)
    ellipse(ctx, x - 18, y - 17, 20, 11, shade, -.27)
    ctx.beginPath()
    ctx.ellipse(x, y, radius * 1.59, radius * .31, -.39, 0, TURN)
    ctx.lineWidth = 4
    ctx.strokeStyle = cream
    ctx.stroke()
  }
  const stars = [[135, 135], [175, 206], [129, 329], [206, 500], [155, 622], [256, 666], [512, 169], [472, 349], [522, 411], [483, 679]]
  line(ctx, lilac, 1.5, stars.slice(0, 6))
  line(ctx, lilac, 1.5, stars.slice(6))
  stars.forEach(([x, y], index) => polygon(ctx, x, y, Array.from({ length: 8 }, (_, j) => j % 2 ? 4 : 11 + index % 3), cream))
}

function geometry(ctx: Pen, palette: Palette) {
  const [green, dark, cream, brick, tan] = palette
  for (let row = 0; row < 7; row++) {
    for (let column = 0; column < 5; column++) {
      const x = 88 + column * 116
      const y = 104 + row * 100
      polygon(ctx, x, y, [61, 61, 61, 61], (row + column) % 2 ? brick : dark)
      polygon(ctx, x, y, [49, 49, 49, 49], (row + column) % 2 ? tan : green)
      polygon(ctx, x, y, [32, 32, 32, 32], cream)
      polygon(ctx, x, y, [17, 17, 17, 17], (row + column) % 2 ? dark : brick)
      line(ctx, cream, 2, [[x - 51, y - 31], [x - 41, y - 31], [x - 41, y - 42], [x - 30, y - 42]])
    }
  }
}

function botanical(ctx: Pen, palette: Palette) {
  const [, dark, fern, copper, cream] = palette
  for (let row = 0; row < 4; row++) {
    for (let column = 0; column < 4; column++) {
      const x = 112 + column * 138 + (row % 2 ? 13 : 0)
      const y = 155 + row * 166
      ctx.save()
      ctx.translate(x, y)
      ctx.rotate((column + row) % 2 ? .34 : -.34)
      ellipse(ctx, 0, 0, 45, 69, dark)
      line(ctx, cream, 2, [[0, 63], [0, -43]])
      for (let leaf = 0; leaf < 6; leaf++) {
        const h = 15 + leaf * 6
        const py = -36 + leaf * 14
        ellipse(ctx, -h * .34, py + 2, h * .47, 5, fern, .45)
        ellipse(ctx, h * .34, py + 2, h * .47, 5, fern, -.45)
      }
      rosette(ctx, 0, -46, 12, 6, copper, cream)
      ctx.restore()
    }
  }
}

function waves(ctx: Pen, palette: Palette) {
  const [navy, , pale, blue, white] = palette
  for (let row = 12; row >= 0; row--) {
    for (let column = -1; column <= 6; column++) {
      const x = 71 + column * 105 + (row % 2 ? 52 : 0)
      const y = 91 + row * 54
      ctx.beginPath()
      ctx.arc(x, y, 62, Math.PI, 0)
      ctx.lineTo(x + 62, y + 35)
      ctx.lineTo(x - 62, y + 35)
      ctx.closePath()
      ctx.fillStyle = navy
      ctx.fill()
      for (let radius = 61; radius >= 14; radius -= 8) {
        ctx.beginPath()
        ctx.arc(x, y, radius, Math.PI, 0)
        ctx.strokeStyle = radius % 3 === 1 ? white : radius % 3 === 2 ? pale : blue
        ctx.lineWidth = radius === 61 ? 3 : 2.1
        ctx.stroke()
      }
    }
  }
}

function terrace(ctx: Pen, palette: Palette) {
  const [clay, dark, tan, rust, butter] = palette
  for (const [x, y, scale, skew] of [[359, 185, 219, .4], [168, 438, 178, .9], [466, 613, 201, 1.7]] as const) {
    for (let ring = 12; ring > 0; ring--) {
      const radius = scale * ring / 12
      const points = Array.from({ length: 57 }, (_, index) => {
        const angle = index * TURN / 56
        const uneven = 1 + Math.sin(angle * 3 + skew) * .2 + Math.cos(angle * 5 - skew) * .075
        return [x + radius * Math.cos(angle) * uneven, y + radius * Math.sin(angle) * uneven * .78]
      })
      ctx.beginPath()
      points.forEach(([px, py], index) => index ? ctx.lineTo(px, py) : ctx.moveTo(px, py))
      ctx.fillStyle = ring % 4 === 0 ? dark : ring % 3 === 0 ? rust : clay
      ctx.fill()
      line(ctx, ring % 3 === 0 ? butter : tan, 2.3, points)
    }
    ellipse(ctx, x, y, 8, 6, butter)
  }
}

function mosaic(ctx: Pen, palette: Palette) {
  const [slate, ink, gold, teal, coral] = palette
  for (let row = 0; row < 6; row++) {
    for (let column = 0; column < 5; column++) {
      const x = 90 + column * 113
      const y = 111 + row * 112
      const radius = Array.from({ length: 16 }, (_, i) => i % 2 ? 38 : 54)
      polygon(ctx, x, y, radius, gold, Math.PI / 8)
      polygon(ctx, x, y, radius.map(value => value * .93), (row + column) % 2 ? teal : coral, Math.PI / 8)
      rosette(ctx, x, y, 28, 6, ink, gold)
      polygon(ctx, x + 57, y + 56, [25, 25, 25, 25], gold)
      polygon(ctx, x + 57, y + 56, [20, 20, 20, 20], slate)
    }
  }
}

function border(ctx: Pen, palette: Palette) {
  const [background, trim, thread, accent, light] = palette
  ctx.strokeStyle = trim
  ctx.lineWidth = 52
  ctx.strokeRect(34, 34, WIDTH - 68, HEIGHT - 68)
  for (const inset of [13, 19, 47, 54, 60]) {
    ctx.strokeStyle = inset % 2 ? light : thread
    ctx.lineWidth = inset === 54 ? 3.5 : 1.4
    ctx.strokeRect(inset, inset, WIDTH - inset * 2, HEIGHT - inset * 2)
  }
  for (let x = 35; x < WIDTH - 25; x += 22) {
    for (const y of [32, HEIGHT - 32]) {
      polygon(ctx, x, y, [8, 8, 8, 8], accent)
      polygon(ctx, x, y, [3, 3, 3, 3], light)
    }
    line(ctx, background, 1.5, [[x, 3], [x + 1, 8]])
    line(ctx, thread, 1.3, [[x + 5, HEIGHT - 4], [x + 6, HEIGHT - 9]])
  }
  for (let y = 54; y < HEIGHT - 44; y += 22) {
    for (const x of [32, WIDTH - 32]) {
      polygon(ctx, x, y, [8, 8, 8, 8], accent)
      polygon(ctx, x, y, [3, 3, 3, 3], light)
    }
  }
}

const painters = [arabesque, koi, cosmos, geometry, botanical, waves, terrace, mosaic]

export function drawPattern(canvas: HTMLCanvasElement, patternId: string) {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const index = Math.max(0, PATTERNS.findIndex(pattern => pattern.id === patternId))
  const { palette } = PATTERNS[index]
  ctx.save()
  ctx.setTransform(canvas.width / WIDTH, 0, 0, canvas.height / HEIGHT, 0, 0)
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.fillStyle = palette[0]
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  ctx.save()
  ctx.beginPath()
  ctx.rect(55, 55, WIDTH - 110, HEIGHT - 110)
  ctx.clip()
  painters[index](ctx, palette)
  ctx.restore()
  border(ctx, palette)

  // Fine alternating stitches and irregular fiber highlights soften every woven shape.
  ctx.globalAlpha = .095
  for (let y = 1; y < HEIGHT; y += 3) {
    line(ctx, y % 2 ? '#240d20' : '#fff4d5', 1, [[0, y], [WIDTH, y]])
  }
  let seed = 4853 + index
  const fibers = new Path2D()
  for (let fiber = 0; fiber < 19000; fiber++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const x = seed / 0x100000000 * WIDTH
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const y = seed / 0x100000000 * HEIGHT
    fibers.moveTo(x, y)
    fibers.lineTo(x + (fiber % 3 - 1) * .41, y + 1.5 + fiber % 3 * .31)
  }
  ctx.strokeStyle = palette[4]
  ctx.lineWidth = .8
  ctx.stroke(fibers)
  ctx.restore()
}
