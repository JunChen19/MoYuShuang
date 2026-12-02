import assert from 'node:assert/strict'
import test from 'node:test'
import { choosePracticeMove, emptyBoard, playPractice, winningLine } from '../src/features/gomoku/board.ts'

test('practice computer wins before blocking the opponent', () => {
  const board = emptyBoard()
  for (const cell of [16, 17, 18, 19]) board[cell] = 1
  for (const cell of [46, 47, 48, 49]) board[cell] = 2
  const move = choosePracticeMove(board)
  assert.ok([45, 50].includes(move))
})

test('practice computer blocks a forced black win', () => {
  const board = emptyBoard()
  for (const cell of [0, 15, 30, 45]) board[cell] = 1
  assert.equal(choosePracticeMove(board), 60)
})

test('lines do not wrap and diagonal overlines count', () => {
  const board = emptyBoard()
  for (const cell of [13, 14, 15, 16, 17]) board[cell] = 1
  assert.deepEqual(winningLine(board, 15, 1), [])
  for (const cell of [90, 76, 62, 48, 34, 20]) board[cell] = 2
  assert.equal(winningLine(board, 62, 2).length, 6)
})

test('a practice victory increments the current and best streak once', () => {
  const board = emptyBoard()
  for (const cell of [16, 17, 18, 19]) board[cell] = 1
  const game = { id: null, board, status: 'playing', streak: 2, best: 2 }
  assert.equal(playPractice(game, 19), game)
  const next = playPractice(game, 20)
  assert.equal(next.status, 'win')
  assert.equal(next.streak, 3)
  assert.equal(next.best, 3)
  assert.equal(board[20], 0)
  assert.equal(playPractice(next, 21), next)
})
