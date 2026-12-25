import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  decideLegacyFileRemoval,
  decideOriginalRemoval,
  parseLegacySourceName,
} from '../../src/main/services/document/referencePolicy'

test('original survives when another successful history references it', () => {
  const decision = decideOriginalRemoval({
    removeSource: true,
    ownHistoryId: 2,
    refs: [
      { historyId: 1, biz: 'pdf' },
      { historyId: 2, biz: 'pdf' },
    ],
    leases: [],
  })
  assert.equal(decision.action, 'keep')
})

test('original survives while an unsettled task holds the lease', () => {
  const decision = decideOriginalRemoval({
    removeSource: true,
    ownHistoryId: 1,
    refs: [{ historyId: 1, biz: 'pdf' }],
    leases: [{ taskId: 't-1', state: 'unknown' }],
  })
  assert.equal(decision.action, 'keep')
  assert.match(decision.reason, /unknown/)
})

test('last reference with explicit consent is removed', () => {
  const decision = decideOriginalRemoval({
    removeSource: true,
    ownHistoryId: 1,
    refs: [{ historyId: 1, biz: 'pdf' }],
    leases: [{ taskId: 't-1', state: 'failed' }],
  })
  assert.equal(decision.action, 'remove')
})

test('unchecked source removal always keeps the original', () => {
  const decision = decideOriginalRemoval({
    removeSource: false,
    ownHistoryId: 1,
    refs: [{ historyId: 1, biz: 'pdf' }],
    leases: [],
  })
  assert.equal(decision.action, 'keep')
  assert.equal(decision.reason, 'user-kept-original')
})

test('legacy names with traversal or absolute shapes are record-only', () => {
  assert.equal(parseLegacySourceName('../outside.pdf').status, 'record-only')
  assert.equal(parseLegacySourceName('a/b/c/d.pdf').status, 'record-only')
  assert.equal(parseLegacySourceName('CON.pdf').status, 'record-only')
  assert.equal(parseLegacySourceName('').status, 'record-only')
  assert.equal(parseLegacySourceName('a/b.pdf').status, 'ok')
  assert.equal(parseLegacySourceName('plain.pdf').status, 'ok')
})

test('legacy file removal refuses unknown roots and shared rows', () => {
  assert.equal(
    decideLegacyFileRemoval({
      removeSource: true,
      sharedWithOtherRows: true,
      knownLegacyRoot: true,
      exists: true,
    }).action,
    'keep',
  )
  assert.equal(
    decideLegacyFileRemoval({
      removeSource: true,
      sharedWithOtherRows: false,
      knownLegacyRoot: false,
      exists: true,
    }).action,
    'keep',
  )
  assert.equal(
    decideLegacyFileRemoval({
      removeSource: true,
      sharedWithOtherRows: false,
      knownLegacyRoot: true,
      exists: true,
    }).action,
    'remove',
  )
})
