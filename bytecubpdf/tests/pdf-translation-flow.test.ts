import test from 'node:test'
import assert from 'node:assert/strict'
import { usePdfTranslationResult } from '../src/renderer/service/translate/PdfTranslationResult.ts'
import type { TranslationHistoryRecord, TranslationRequestContext } from '../src/shared/pdfTranslateResult.ts'

const context: TranslationRequestContext = {
  subject: 'research.pdf',
  sourceLanguage: 'en',
  targetLanguage: 'zh',
  platformId: 'p1',
  platformName: 'Platform One',
  modelId: 'm1',
  modelName: 'Model One',
  engine: 'babeldoc',
  expectedDual: true,
}
const dual = {
  source: 'research20261222143400.pdf',
  target: 'research.20261222143400.zh.mono.pdf',
  dual_file_name: 'research.20261222143400.zh.dual.pdf',
  total_pages: 6,
  core: 'babeldoc',
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

test('a completed task renders returned artifacts and records the submit-time context', async () => {
  const pendingSave = deferred<number>()
  const records: TranslationHistoryRecord[] = []
  const session = usePdfTranslationResult({
    createHistory: record => { records.push(record); return pendingSave.promise },
  })
  const form = { ...context }
  const task = session.begin(form)
  form.modelName = 'New model'
  form.expectedDual = false
  form.targetLanguage = 'ja'

  assert.equal(session.finish(task.id, structuredClone(dual), 5.6, ['minor warning']), true)
  await flush()
  assert.equal(session.view.result?.documents.length, 2)
  assert.equal(session.view.historySave, 'saving')
  assert.equal(session.view.historyId, null)
  assert.equal(records.length, 1)
  assert.equal(records[0].modelName, 'Model One')
  assert.equal(records[0].targetLanguage, 'zh')
  assert.equal(records[0].ext2, dual.dual_file_name)
  assert.equal(records[0].timeConsumed, 6)
  assert.deepEqual(JSON.parse(records[0].ext5!), ['minor warning'])

  pendingSave.resolve(41)
  await flush()
  assert.equal(session.view.historySave, 'saved')
  assert.equal(session.view.historyId, 41)
})

test('a task with dual disabled shows only mono and inserts one history record', async () => {
  const records: TranslationHistoryRecord[] = []
  const session = usePdfTranslationResult({
    createHistory: async record => { records.push(record); return 7 },
  })
  const form = { ...context, expectedDual: false }
  const task = session.begin(form)
  form.expectedDual = true

  session.finish(task.id, { target: 'research-zh.pdf', dual_file_name: '' }, 2, [])
  await flush()
  assert.deepEqual(session.view.result?.documents, [{ kind: 'mono', fileName: 'research-zh.pdf' }])
  assert.equal(session.view.result?.dualMissing, false)
  assert.equal(session.view.notice, '')
  assert.equal(records.length, 1)
  assert.equal(records[0].ext2, '')
  assert.equal(session.view.historySave, 'saved')
})

test('a missing requested dual leaves a warning while allowing the mono result', async () => {
  const session = usePdfTranslationResult({ createHistory: async () => 8 })
  const task = session.begin(context)

  session.finish(task.id, { target: 'research-zh.pdf', dual_file_name: '' }, 2, [])
  await flush()
  assert.equal(session.view.result?.documents.length, 1)
  assert.equal(session.view.result?.dualMissing, true)
  assert.ok(session.view.notice.includes('未能生成双语对照版'))
  assert.equal(session.view.historyId, 8)
})

test('a completion without a translated file does not claim success or write history', async () => {
  const records: TranslationHistoryRecord[] = []
  const session = usePdfTranslationResult({ createHistory: async record => { records.push(record); return 1 } })
  const task = session.begin(context)

  assert.equal(session.finish(task.id, { source: 'research.pdf', dual_file_name: 'dual-only.pdf' }, 3, []), false)
  await flush()
  assert.equal(session.view.result, null)
  assert.equal(session.view.activeTaskId, task.id)
  assert.ok(session.view.notice.length > 0)
  assert.equal(records.length, 0)
  assert.equal(session.historyIdFor(task), null)
})

test('a late completion from a cancelled or replaced task is ignored', async () => {
  const records: TranslationHistoryRecord[] = []
  const session = usePdfTranslationResult({ createHistory: async record => { records.push(record); return records.length } })
  const cancelled = session.begin(context)
  session.cancel(cancelled.id)
  assert.equal(session.finish(cancelled.id, dual, 2, []), false)
  assert.equal(session.view.result, null)
  assert.equal(session.view.historySave, 'idle')

  const first = session.begin(context)
  const second = session.begin({ ...context, expectedDual: false })
  assert.equal(session.finish(first.id, dual, 2, []), false)
  assert.equal(session.finish(second.id, { target: 'next.pdf', dual_file_name: '' }, 2, []), true)
  await flush()
  assert.equal(session.finish(first.id, dual, 2, []), false)
  assert.deepEqual(session.view.result?.documents.map(doc => doc.fileName), ['next.pdf'])
  assert.equal(records.length, 1)
  assert.equal(records[0].targetFile, 'next.pdf')
  assert.equal(session.historyIdFor(first), null)
  assert.equal(session.historyIdFor(second), 1)
})

test('starting over, invalidating or losing a task with cancellation clears old results', async () => {
  const session = usePdfTranslationResult({ createHistory: async () => 1 })
  const task = session.begin(context)
  session.finish(task.id, dual, 2, [])
  await flush()
  assert.equal(session.view.historyId, 1)

  session.begin({ ...context, subject: 'next.pdf' })
  assert.equal(session.view.result, null)
  assert.equal(session.view.historyId, null)
  assert.equal(session.view.historySave, 'idle')
  session.invalidate()
  assert.equal(session.view.activeTaskId, null)
  assert.equal(session.finish(task.id, dual, 2, []), false)
})

test('a failed save keeps files available and a retry writes the same record only once', async () => {
  const firstAttempt = deferred<number>()
  const secondAttempt = deferred<number>()
  const records: TranslationHistoryRecord[] = []
  let calls = 0
  const session = usePdfTranslationResult({
    createHistory: record => {
      records.push({ ...record })
      return ++calls === 1 ? firstAttempt.promise : secondAttempt.promise
    },
  })
  const task = session.begin(context)
  session.finish(task.id, dual, 4.4, ['partial page message'])
  await flush()
  assert.equal(session.view.historySave, 'saving')
  firstAttempt.reject(new Error('sqlite busy'))
  await flush()

  assert.equal(session.view.historySave, 'failed')
  assert.equal(session.view.historyId, null)
  assert.equal(session.view.result?.documents.length, 2)
  assert.equal(records.length, 1)

  const retryA = session.retrySave()
  const retryB = session.retrySave()
  session.retrySave()
  await flush()
  assert.equal(records.length, 2)
  assert.deepEqual(records[1], records[0])
  assert.equal(records[1].timeConsumed, 4)
  assert.deepEqual(JSON.parse(records[1].ext5!), ['partial page message'])
  assert.equal(session.view.historySave, 'saving')
  secondAttempt.resolve(52)
  await Promise.all([retryA, retryB])
  await flush()
  assert.equal(session.view.historySave, 'saved')
  assert.equal(session.view.historyId, 52)

  await session.retrySave()
  assert.equal(records.length, 2)
})

test('an invalid insert id is a failed save and can still be retried', async () => {
  let nextId = 0
  let calls = 0
  const session = usePdfTranslationResult({ createHistory: async () => { calls++; return nextId } })
  const task = session.begin(context)
  session.finish(task.id, dual, 1, [])
  await flush()
  assert.equal(session.view.historySave, 'failed')
  assert.equal(session.view.historyId, null)
  nextId = 73
  await session.retrySave()
  assert.equal(calls, 2)
  assert.equal(session.view.historySave, 'saved')
  assert.equal(session.view.historyId, 73)
})

test('an old save finishing later does not overwrite the new task save state', async () => {
  const saves: Array<ReturnType<typeof deferred<number>>> = []
  const session = usePdfTranslationResult({
    createHistory: () => { const save = deferred<number>(); saves.push(save); return save.promise },
  })
  const old = session.begin(context)
  session.finish(old.id, dual, 1, [])
  const current = session.begin({ ...context, subject: 'other.pdf' })
  session.finish(current.id, { ...dual, source: 'other.pdf', target: 'other.pdf', dual_file_name: '' }, 1, [])
  await flush()
  saves[0].resolve(101)
  await flush()
  assert.equal(session.view.historySave, 'saving')
  assert.equal(session.view.historyId, null)
  saves[1].resolve(102)
  await flush()
  assert.equal(session.view.historySave, 'saved')
  assert.equal(session.view.historyId, 102)
})

test('waitForSave resolves true only after the current attempt saves and stays scoped to its own task', async () => {
  const saves: Array<ReturnType<typeof deferred<number>>> = []
  const session = usePdfTranslationResult({
    createHistory: () => { const save = deferred<number>(); saves.push(save); return save.promise },
  })
  const first = session.begin(context)
  assert.equal(session.finish(first.id, dual, 1, []), true)
  const oldWait = session.waitForSave(first.id)
  const next = session.begin({ ...context, subject: 'next.pdf' })
  session.finish(next.id, { ...dual, source: 'next.pdf', target: 'next.pdf', dual_file_name: '' }, 1, [])
  await flush()
  assert.equal(saves.length, 2)
  saves[0].resolve(201)
  assert.equal(await oldWait, true)
  assert.equal(session.view.historySave, 'saving')
  assert.equal(session.view.historyId, null)
  saves[1].reject(new Error('temporary busy'))
  await flush()
  await flush()
  const failed = await session.waitForSave(next.id)
  assert.equal(failed, false)
  assert.equal(session.view.historySave, 'failed')
  assert.equal(session.view.historyId, null)
  const retried = session.retrySave()
  await flush()
  assert.equal(saves.length, 3)
  saves[2].resolve(202)
  assert.equal(await retried, true)
  assert.equal(session.view.historySave, 'saved')
  assert.equal(session.view.historyId, 202)
  assert.equal(await session.waitForSave(next.id), true)
})
