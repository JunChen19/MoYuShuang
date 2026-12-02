export const size = 15
export const center = Math.floor(size * size / 2)
const directions = [[1, 0], [0, 1], [1, 1], [1, -1]]

export type Game = {
  id: string | null
  board: number[]
  status: 'idle' | 'playing' | 'win' | 'loss' | 'draw'
  streak: number
  best: number
}

export const emptyBoard = () => Array<number>(size * size).fill(0)

function index(x: number, y: number) {
  return x >= 0 && x < size && y >= 0 && y < size ? y * size + x : -1
}

export function winningLine(board: number[], cell: number, stone: number) {
  const x = cell % size
  const y = Math.floor(cell / size)
  for (const [dx, dy] of directions) {
    const line = [cell]
    for (const sign of [-1, 1]) {
      let distance = sign
      let next = index(x + dx * distance, y + dy * distance)
      while (board[next] === stone) {
        line.push(next)
        distance += sign
        next = index(x + dx * distance, y + dy * distance)
      }
    }
    if (line.length >= 5) return line
  }
  return []
}

function lineScore(board: number[], cell: number, stone: number) {
  const x = cell % size
  const y = Math.floor(cell / size)
  let score = 0
  for (const [dx, dy] of directions) {
    for (let offset = -4; offset <= 0; offset++) {
      let stones = 0
      let blocked = false
      for (let step = offset; step < offset + 5; step++) {
        if (step === 0) continue
        const current = board[index(x + step * dx, y + step * dy)]
        if (current === stone) stones++
        else if (current !== 0) blocked = true
      }
      if (!blocked) score += [0, 2, 14, 130, 3500][stones]
    }
  }
  return score
}

export function choosePracticeMove(board: number[]) {
  let choice = -1
  let bestScore = -Infinity
  for (let cell = 0; cell < board.length; cell++) {
    if (board[cell] !== 0) continue
    if (winningLine(board, cell, 2).length) return cell
    const distance = Math.abs(cell % size - center % size)
      + Math.abs(Math.floor(cell / size) - Math.floor(center / size))
    const blockWin = winningLine(board, cell, 1).length ? 100_000 : 0
    const score = blockWin + lineScore(board, cell, 2) + lineScore(board, cell, 1) * 0.9 - distance / size
    if (score > bestScore) {
      choice = cell
      bestScore = score
    }
  }
  return choice
}

export function playPractice(game: Game, cell: number): Game {
  if (game.status !== 'playing' || game.board[cell] !== 0) return game
  const board = game.board.slice()
  board[cell] = 1
  if (winningLine(board, cell, 1).length) {
    const streak = game.streak + 1
    return { ...game, board, status: 'win', streak, best: Math.max(game.best, streak) }
  }
  const reply = choosePracticeMove(board)
  if (reply === -1) return { ...game, board, status: 'draw', streak: 0 }
  board[reply] = 2
  if (winningLine(board, reply, 2).length) return { ...game, board, status: 'loss', streak: 0 }
  if (board.every(Boolean)) return { ...game, board, status: 'draw', streak: 0 }
  return { ...game, board }
}
