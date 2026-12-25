/**
 * Task lifecycle for translation/OCR work items owned by the main process.
 * Pure transition logic shared by the service and its recovery scan.
 */

export const TASK_STATES = [
  'preparing',
  'prepared',
  'running',
  'adopting',
  'succeeded',
  'failed',
  'cancelling',
  'cancelled',
  'unknown',
] as const

export type TaskState = (typeof TASK_STATES)[number]

export const TASK_TRANSITIONS: Readonly<Record<TaskState, readonly TaskState[]>> = {
  preparing: ['prepared', 'failed', 'cancelled'],
  prepared: ['running', 'cancelling', 'cancelled', 'failed'],
  running: ['adopting', 'cancelling', 'failed', 'unknown'],
  adopting: ['succeeded', 'failed', 'unknown'],
  succeeded: ['succeeded'],
  failed: [],
  cancelling: ['cancelled', 'unknown'],
  cancelled: [],
  // unknown 允许 adopting（迟到的完成/领养后继续），但直接 succeeded 必须经 adopting
  unknown: ['unknown', 'adopting'],
}

export function canTransition(from: TaskState, to: TaskState): boolean {
  return TASK_TRANSITIONS[from]?.includes(to) ?? false
}

/** States that still hold the asset lease and must keep the original alive. */
export function holdsAssetLease(state: TaskState): boolean {
  return state === 'preparing' || state === 'prepared' || state === 'running' || state === 'adopting'
}

/** States whose outcome is not yet known: conservatively protect files. */
export function isUnsettled(state: TaskState): boolean {
  return state === 'cancelling' || state === 'unknown'
}

export function isTerminal(state: TaskState): boolean {
  return state === 'succeeded' || state === 'failed' || state === 'cancelled'
}

/** Only an explicit, audited user action may release these protections; late backend events never can. */
export function canReleaseByUserConfirmation(state: TaskState): boolean {
  return state === 'unknown' || state === 'cancelling'
}

/** Whether an OCR/task run counts as an active reference for deletion checks. */
export function blocksOriginalRemoval(state: TaskState): boolean {
  return holdsAssetLease(state) || isUnsettled(state)
}

export interface RecoveryDecision {
  state: TaskState
  cleanupWorkDir: boolean
  reason: string
}

/**
 * Conservative startup recovery for tasks interrupted by a previous exit.
 * `started` mirrors backend_started (a backend task id was observed).
 * Only genuinely unknown backend outcomes become `unknown`; adopting tasks keep
 * their adoptable state so a retry can replay the remaining commit steps.
 */
export function recoverTaskState(state: TaskState, started: boolean, hasHistory: boolean): RecoveryDecision {
  if (state === 'prepared' && !started) {
    return { state: 'cancelled', cleanupWorkDir: true, reason: 'prepared-but-never-started' }
  }
  if (state === 'preparing') {
    return { state: 'failed', cleanupWorkDir: true, reason: 'interrupted-during-preparation' }
  }
  if (state === 'adopting') {
    // 已领养输出、未提交历史：保留 adopting 供重试重放剩余提交步骤
    return { state: 'adopting', cleanupWorkDir: false, reason: 'adopting-retry-available' }
  }
  if (state === 'running' || state === 'cancelling') {
    return { state: 'unknown', cleanupWorkDir: false, reason: 'backend-outcome-unknown' }
  }
  if (state === 'succeeded') {
    return { state: hasHistory ? 'succeeded' : 'adopting', cleanupWorkDir: false, reason: 'verify-commit' }
  }
  return { state, cleanupWorkDir: state === 'cancelled' || state === 'failed', reason: 'unchanged' }
}
