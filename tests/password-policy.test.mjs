import assert from 'node:assert/strict'
import test from 'node:test'
import { newPasswordMinimum, passwordLength } from '../supabase/functions/_shared/password-policy.ts'

test('new passwords require at least nine Unicode code points and at most 72 UTF-8 bytes', () => {
  assert.equal(passwordLength('12345678', newPasswordMinimum), false)
  assert.equal(passwordLength('123456789', newPasswordMinimum), true)
  assert.equal(passwordLength('🙂'.repeat(8), newPasswordMinimum), false)
  assert.equal(passwordLength('🙂'.repeat(9), newPasswordMinimum), true)
  assert.equal(passwordLength('🙂'.repeat(18), newPasswordMinimum), true)
  assert.equal(passwordLength('🙂'.repeat(18) + 'a', newPasswordMinimum), false)
})
