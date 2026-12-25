import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createFrozenOcrSave, persistOcrResult, restoreFrozenOcrSave } from '../../src/renderer/components/pdftranslate/ocr/ocrSave'
import { releaseConfirmedTask, verifyOrRestoreStaged } from '../../src/renderer/components/pdftranslate/ocr/ocrRecovery'

function payload(docx = 'ocr-backend.docx') {
  return createFrozenOcrSave({
    taskId: '12345678-1234-1234-1234-123456789abc', mdName: 'ocr-backend.md', docxName: docx,
    platformId: 'p1', platformName: '提交平台', modelId: 'm1', modelName: '提交模型',
    timeConsumed: 11, totalPages: 7, fileType: 'pdf',
  })
}

test('OCR save replays only missing adopt/commit steps from a detached completion snapshot', async () => {
  const p = payload()
  const original = JSON.parse(JSON.stringify(p))
  const calls: Array<{ kind: string; value: any }> = []
  let docxFailed = true
  const api = {
    async docAdoptOutput(input: any) {
      calls.push({ kind: input.kind, value: { ...input } })
      if (input.kind === 'docx' && docxFailed) { docxFailed = false; return { ok: false, error: 'disk busy' } }
      return { ok: true }
    },
    async docCommitOcr(input: any) {
      calls.push({ kind: 'commit', value: JSON.parse(JSON.stringify(input)) })
      return { ok: true, data: { historyId: 48 } }
    },
  }
  await assert.rejects(persistOcrResult(api, p), /disk busy/)
  assert.deepEqual(calls.map(x => x.kind), ['md', 'docx'])
  assert.equal(calls.some(x => x.kind === 'commit'), false)
  // Editing both live and saved input objects cannot alter the retry request.
  p.modelName = '修改后的模型'
  const saved = restoreFrozenOcrSave(original)!
  const retry = persistOcrResult(api, saved)
  // Starting a retry copies the payload before its first await; later UI edits do not affect this attempt.
  saved.modelName = '也是修改后的模型'
  assert.equal(await retry, 48)
  assert.deepEqual(calls.map(x => x.kind), ['md', 'docx', 'md', 'docx', 'commit'])
  assert.deepEqual(calls[2].value, calls[0].value)
  assert.equal(calls[4].value.history.modelName, '提交模型')
  assert.equal(calls[4].value.history.fileType, 'pdf')
  assert.equal(calls[4].value.history.platformId, 'p1')
  assert.equal(calls[4].value.history.modelId, 'm1')
})

test('already adopted outputs are replayed idempotently, without OCR or unsafe defaults', async () => {
  const calls: string[] = []
  const p = payload('')
  let commitAttempts = 0
  const api = {
    async docAdoptOutput(input: any) { calls.push(input.kind); return { ok: true } },
    async docCommitOcr(input: any) {
      calls.push('commit'); commitAttempts += 1
      return commitAttempts === 1 ? { ok: false, error: 'temporary database lock' } : { ok: true, data: { historyId: 82 } }
    },
  }
  await assert.rejects(persistOcrResult(api, p), /database lock/)
  assert.equal(await persistOcrResult(api, p), 82)
  assert.deepEqual(calls, ['md', 'commit', 'md', 'commit'])
  assert.equal(calls.includes('docx'), false)
})

test('invalid persisted snapshots and failed responses cannot be reported saved', async () => {
  for (const raw of [null, {}, [], { ...payload(), version: 2 }, { ...payload(), taskId: '../../outside' }, { ...payload(), totalPages: -1 }, { ...payload(), modelId: undefined }]) {
    assert.equal(restoreFrozenOcrSave(raw), null)
  }
  const failing = {
    async docAdoptOutput() { return { ok: true } },
    async docCommitOcr() { return { ok: true, data: {} } },
  }
  await assert.rejects(persistOcrResult(failing, payload()), /有效记录/)
  await assert.rejects(persistOcrResult({ ...failing, async docAdoptOutput() { return { ok: false, error: 'source denied' } } }, payload()), /source denied/)
  await assert.rejects(persistOcrResult({ ...failing, async docCommitOcr() { return undefined } }, payload()), /历史提交失败/)
})

test('renderer recovery asks first and never passes a consumed staging handle to prepare', async () => {
  const events: string[] = []
  const api = {
    async docVerify() { events.push('verify'); return { ok: false, error: '原件缺失' } },
    async docRestoreCandidate() { events.push('candidate'); return { ok: true, data: { restoreRequired: true, asset_uid: 'asset-1', reason: 'missing' } } },
    async docRestoreOriginal(input: any) { events.push('restore:' + input.assetUid); return { ok: true, data: { asset_uid: input.assetUid, relative_path: 'x.pdf', state: 'ready' } } },
    async docDiscardStaging() { events.push('discard'); return { ok: true } },
  }
  const denied = await verifyOrRestoreStaged(api, { handle: 'h1', displayName: 'same.pdf', biz: 'pdf' }, async (text) => { assert.match(text, /缺失|损坏/); return false })
  assert.equal(denied.ok, false)
  assert.deepEqual(events, ['verify', 'candidate'])
  const accepted = await verifyOrRestoreStaged(api, { handle: 'h1', displayName: 'same.pdf', biz: 'pdf' }, async () => true)
  assert.deepEqual(accepted, { ok: true, assetUid: 'asset-1', restored: true })
  assert.deepEqual(events, ['verify', 'candidate', 'verify', 'candidate', 'restore:asset-1'])
  const normal = { ...api, async docVerify() { return { ok: true, data: { asset_uid: 'asset-2' } } } }
  assert.deepEqual(await verifyOrRestoreStaged(normal, { handle: 'h2', displayName: 'ok.pdf', biz: 'ocr' }, async () => { throw new Error('must not ask on normal verify') }), { ok: true, assetUid: 'asset-2', restored: false })
  const unavailable = { ...api, async docRestoreCandidate() { return { ok: true, data: { restoreRequired: true, asset_uid: 'asset-3', reason: 'unavailable' } } } }
  assert.equal((await verifyOrRestoreStaged(unavailable, { handle: 'h3', displayName: 'wait.pdf', biz: 'pdf' }, async () => true)).ok, false)
})

test('renderer uncertainty release stays conservative when ambiguous, cancelled, or rejected by main', async () => {
  let confirmations = 0
  let releases = 0
  const api = { async docReleaseUnsettled() { releases++; return { ok: true } } }
  const confirm = async () => { confirmations++; return true }
  assert.deepEqual(await releaseConfirmedTask(api, 'ocr', [], confirm), { ok: true, released: false })
  assert.equal((await releaseConfirmedTask(api, 'ocr', ['a', 'b'], confirm)).released, false)
  assert.equal((await releaseConfirmedTask(api, 'ocr', ['task-1'], async () => false)).released, false)
  assert.equal(confirmations + releases, 0, 'no side effect without one unambiguous explicit confirmation')
  assert.equal((await releaseConfirmedTask(api, 'ocr', ['task-1'], confirm)).released, true)
  assert.equal(confirmations, 1)
  assert.equal(releases, 1)
  const failed = { async docReleaseUnsettled() { return { ok: false, error: '已保存部分 OCR 输出' } } }
  assert.deepEqual(await releaseConfirmedTask(failed, 'ocr', ['task-2'], async () => true), { ok: false, released: false, error: '已保存部分 OCR 输出' })
})
