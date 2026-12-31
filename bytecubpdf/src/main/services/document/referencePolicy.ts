/**
 * Deletion decision rules. The main process owns file lifecycle; these
 * pure functions encode the business guarantees so tests can pin them.
 */

import type { TaskState } from './taskState'
import { blocksOriginalRemoval } from './taskState'
import type { Biz } from '@/shared/bizTypes'

export interface AssetReference {
  historyId: number
  biz: Biz
}

export interface AssetLease {
  taskId: string
  state: TaskState
}

export type RemovalDecision =
  | { action: 'remove'; reason: string }
  | { action: 'keep'; reason: string }

/**
 * May the in-app original be removed for one history row?
 * removeSource must be user-confirmed; the original survives whenever any
 * other successful history row, or any unsettled/active task, references it.
 */
export function decideOriginalRemoval(input: {
  removeSource: boolean
  ownHistoryId: number
  refs: readonly AssetReference[]
  leases: readonly AssetLease[]
}): RemovalDecision {
  if (!input.removeSource) {
    return { action: 'keep', reason: 'user-kept-original' }
  }
  const otherRefs = input.refs.filter(ref => ref.historyId !== input.ownHistoryId)
  if (otherRefs.length > 0) {
    return { action: 'keep', reason: `referenced-by-${otherRefs.length}-other-successful-history` }
  }
  const blocking = input.leases.filter(lease => blocksOriginalRemoval(lease.state))
  if (blocking.length > 0) {
    return { action: 'keep', reason: `blocked-by-task-${blocking[0].state}` }
  }
  return { action: 'remove', reason: 'last-reference' }
}

export interface LegacyPathInfo {
  status: 'ok' | 'missing' | 'record-only'
  reason: string
}

/**
 * Old rows predate the asset store. Parse what they stored conservatively:
 * only basenames that stay inside the configured legacy directories may be
 * touched; anything else is record-only and must be reported, never deleted.
 */
export function parseLegacySourceName(value: string | undefined | null): LegacyPathInfo {
  if (!value || typeof value !== 'string' || !value.trim()) {
    return { status: 'record-only', reason: 'missing' }
  }
  const text = value.trim()
  if (text.includes('..')) return { status: 'record-only', reason: 'unsafe-path' }
  const parts = text.split(/[\\/]/)
  const last = parts[parts.length - 1]
  if (!last || parts.length > 3) return { status: 'record-only', reason: 'unparseable' }
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(last)) {
    return { status: 'record-only', reason: 'reserved-name' }
  }
  return { status: 'ok', reason: 'legacy-basename' }
}

/**
 * When another legacy row still points at the same stored name we keep the
 * file (conservative reference counting is prohibited; report instead).
 */
export function decideLegacyFileRemoval(input: {
  removeSource: boolean
  sharedWithOtherRows: boolean
  knownLegacyRoot: boolean
  exists: boolean
}): RemovalDecision {
  if (!input.removeSource) return { action: 'keep', reason: 'user-kept-original' }
  if (!input.knownLegacyRoot) return { action: 'keep', reason: 'outside-known-legacy-roots' }
  if (!input.exists) return { action: 'keep', reason: 'file-missing' }
  if (input.sharedWithOtherRows) return { action: 'keep', reason: 'shared-by-other-legacy-rows' }
  return { action: 'remove', reason: 'sole-legacy-reference' }
}
