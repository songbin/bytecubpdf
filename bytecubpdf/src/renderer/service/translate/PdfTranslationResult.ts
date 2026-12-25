import { reactive, readonly } from 'vue'
import {
  buildPdfHistoryRecord,
  resolveTranslationOutput,
  snapshotTranslationContext,
  type HistorySaveState,
  type TranslationHistoryRecord,
  type TranslationOutput,
  type TranslationRequestContext,
} from '../../../shared/pdfTranslateResult.ts'

export interface PdfTaskIdentity {
  readonly id: number
  readonly context: Readonly<TranslationRequestContext>
  active: boolean
}

/**
 * Owns the relationship between a task and its rendered result. Independent of
 * Vue/Electron so replacement, cancellation, write failures and late events
 * can be exercised without a running backend or user data.
 */
export function usePdfTranslationResult(history: {
  createHistory: (record: TranslationHistoryRecord) => Promise<number>
}) {
  const view = reactive({
    result: null as TranslationOutput | null,
    activeTaskId: null as number | null,
    historySave: 'idle' as HistorySaveState,
    historyId: null as number | null,
    notice: '' as string,
  })
  let sequence = 0
  const pending = new Map<number, PdfTaskIdentity>()
  // One attempt per task. A failed INSERT rolls back, so an explicit retry may
  // reuse the captured record; never write a new row for a task already saved.
  const attempts = new Map<number, {
    record: TranslationHistoryRecord
    promise: Promise<void> | null
    saved: boolean
    saveFn: (record: TranslationHistoryRecord) => Promise<number>
  }>()

  function begin(input: TranslationRequestContext): PdfTaskIdentity {
    for (const old of pending.values()) old.active = false
    pending.clear()
    const task: PdfTaskIdentity = {
      id: ++sequence,
      context: snapshotTranslationContext(input),
      active: true,
    }
    pending.set(task.id, task)
    view.result = null
    view.activeTaskId = task.id
    view.historySave = 'idle'
    view.historyId = null
    view.notice = ''
    return task
  }

  function invalidate() {
    for (const old of pending.values()) old.active = false
    view.activeTaskId = null
    view.result = null
    view.historySave = 'idle'
    view.historyId = null
    view.notice = ''
  }

  function cancel(taskId?: number) {
    if (taskId === undefined) {
      invalidate()
      return
    }
    const task = pending.get(taskId)
    if (task) task.active = false
    if (view.activeTaskId === taskId) invalidate()
  }

  /**
   * `saver` lets the caller replace the default renderer history INSERT with the
   * main-process commit (which is idempotent per task), keeping the existing
   * save/retry feedback on TranslationResultCard untouched.
   */
  function finish(
    taskId: number,
    rawResult: unknown,
    elapsedSeconds: number,
    errors: readonly string[],
    saver?: (record: TranslationHistoryRecord) => Promise<number>,
  ): boolean {
    const task = pending.get(taskId)
    if (!task || !task.active || view.activeTaskId !== taskId) return false
    const output = resolveTranslationOutput(rawResult, task.context.expectedDual)
    if (!output) {
      view.notice = '翻译服务未返回可预览的译文文件，请稍后重试。'
      return false
    }
    task.active = false
    view.result = output
    view.notice = output.dualMissing ? '本次未能生成双语对照版，仍可预览已有的单语译文。' : ''
    view.historySave = 'saving'
    view.historyId = null
    try {
      const record = buildPdfHistoryRecord(task.context, output, [...errors], elapsedSeconds)
      const attempt = {
        record,
        promise: null as Promise<void> | null,
        saved: false,
        saveFn: saver ?? ((record) => history.createHistory(record)),
      }
      attempts.set(task.id, attempt)
      void save(task.id, attempt)
    } catch {
      view.historySave = 'failed'
    }
    return true
  }

  async function save(taskId: number, attempt: {
    record: TranslationHistoryRecord
    promise: Promise<void> | null
    saved: boolean
    saveFn: (record: TranslationHistoryRecord) => Promise<number>
  }) {
    if (attempt.saved) return
    if (!attempt.promise) {
      attempt.promise = Promise.resolve().then(() => attempt.saveFn(attempt.record)).then(id => {
        if (!Number.isSafeInteger(id) || id <= 0) throw new Error('Invalid history id')
        attempt.saved = true
        if (view.activeTaskId === taskId) {
          view.historySave = 'saved'
          view.historyId = id
        }
      }).catch(() => {
        attempt.promise = null
        if (view.activeTaskId === taskId) {
          view.historySave = 'failed'
          view.historyId = null
        }
      })
    }
    await attempt.promise
  }

  async function retrySave(): Promise<boolean> {
    const taskId = view.activeTaskId
    const attempt = taskId == null ? undefined : attempts.get(taskId)
    if (!attempt) return false
    if (attempt.saved) return true
    if (view.historySave === 'saving') return false
    view.historySave = 'saving'
    await save(taskId!, attempt)
    return attempt.saved
  }

  async function waitForSave(taskId?: number): Promise<boolean> {
    const id = taskId ?? view.activeTaskId
    const attempt = id == null ? undefined : attempts.get(id)
    if (!attempt) return false
    if (attempt.promise) await attempt.promise
    return attempt.saved
  }

  return {
    view: readonly(view),
    begin,
    invalidate,
    cancel,
    finish,
    retrySave,
    waitForSave,
    historyIdFor: (task?: PdfTaskIdentity) => {
      if (!task) return view.historySave === 'saved' ? view.historyId : null
      const id = attempts.get(task.id)?.saved && view.activeTaskId === task.id ? view.historyId : null
      return typeof id === 'number' ? id : null
    },
  }
}
