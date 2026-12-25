import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  blocksOriginalRemoval,
  canTransition,
  recoverTaskState,
  TASK_TRANSITIONS,
} from '../../src/main/services/document/taskState'

test('prepared transitions to running then adopting then succeeded', () => {
  assert.ok(canTransition('prepared', 'running'))
  assert.ok(canTransition('running', 'adopting'))
  assert.ok(canTransition('adopting', 'succeeded'))
  assert.ok(!canTransition('prepared', 'succeeded'))
})

test('terminal states never regress into another task', () => {
  assert.ok(!canTransition('succeeded', 'running'))
  assert.ok(!canTransition('cancelled', 'running'))
  assert.ok(!canTransition('failed', 'adopting'))
})

test('cancelling settles to cancelled or unknown only', () => {
  assert.ok(canTransition('cancelling', 'cancelled'))
  assert.ok(canTransition('cancelling', 'unknown'))
  assert.ok(!canTransition('cancelling', 'succeeded'))
})

test('active and unsettled states block original removal', () => {
  for (const state of ['preparing', 'prepared', 'running', 'adopting', 'cancelling', 'unknown'] as const) {
    assert.ok(blocksOriginalRemoval(state), state)
  }
  for (const state of ['succeeded', 'failed', 'cancelled'] as const) {
    assert.ok(!blocksOriginalRemoval(state), state)
  }
})

test('recovery: prepared-never-started is cleaned, running stays unknown', () => {
  const prepared = recoverTaskState('prepared', false, false)
  assert.equal(prepared.state, 'cancelled')
  assert.ok(prepared.cleanupWorkDir)
  const running = recoverTaskState('running', true, false)
  assert.equal(running.state, 'unknown')
  assert.ok(!running.cleanupWorkDir)
  const succeeded = recoverTaskState('succeeded', true, true)
  assert.equal(succeeded.state, 'succeeded')
})

test('every state has an explicit transition table entry', () => {
  for (const key of Object.keys(TASK_TRANSITIONS)) {
    assert.ok(Array.isArray(TASK_TRANSITIONS[key as keyof typeof TASK_TRANSITIONS]))
  }
})
