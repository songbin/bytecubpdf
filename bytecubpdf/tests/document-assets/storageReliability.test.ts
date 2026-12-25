import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sqlite3 from 'sqlite3'
import { open } from 'sqlite'
import { DocumentAssetService, MAX_INPUT_BYTES } from '../../src/main/services/document/DocumentAssetService'
import { hashFile } from '../../src/main/services/document/identity'

async function fixture(t: any) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'docsvc-reliability-'))
  const db = await open({ filename: path.join(root, 'test.db'), driver: sqlite3.Database })
  const service = new DocumentAssetService({
    db, stagingDir: path.join(root, 'staging'), originalsDir: path.join(root, 'originals'), taskWorkDir: path.join(root, 'work'),
    uploadDir: path.join(root, 'upload'), translateDir: path.join(root, 'translated'), ocrResultMdDir: path.join(root, 'ocr-md'),
    ocrResultDocxDir: path.join(root, 'ocr-docx'), ocrImageDir: path.join(root, 'ocr-image'),
  })
  for (const dir of [service.stagingRoot(), service.originalsRoot(), service.translateRoot(), service.ocrMdRoot(), service.ocrDocxRoot()]) await fs.mkdir(dir, { recursive: true })
  await db.exec(`CREATE TABLE translate_history (id INTEGER PRIMARY KEY AUTOINCREMENT, platformId TEXT NOT NULL DEFAULT '', platformName TEXT NOT NULL DEFAULT '', modelId TEXT NOT NULL DEFAULT '', modelName TEXT NOT NULL DEFAULT '', sourceFile TEXT NOT NULL DEFAULT '', targetFile TEXT NOT NULL DEFAULT '', sourceLanguage TEXT NOT NULL DEFAULT '', targetLanguage TEXT NOT NULL DEFAULT '', timeConsumed INTEGER NOT NULL DEFAULT 0, totalPages INTEGER NOT NULL DEFAULT 0, translationEngine TEXT NOT NULL DEFAULT '', ext1 TEXT NOT NULL DEFAULT '', ext2 TEXT NOT NULL DEFAULT '', ext3 TEXT NOT NULL DEFAULT '', ext4 TEXT NOT NULL DEFAULT '', ext5 TEXT NOT NULL DEFAULT '', ext6 TEXT NOT NULL DEFAULT '', ext8 TEXT NOT NULL DEFAULT '', createdAt DATETIME DEFAULT CURRENT_TIMESTAMP)`)
  await service.initializeTables()
  t.after(async () => { await db.close(); await fs.rm(root, { recursive: true, force: true }) })
  return { root, db, service }
}

async function stageInput(f: any, name: string, content: Buffer | string, biz: 'pdf' | 'ocr' = 'pdf') {
  const input = path.join(f.root, `input-${Math.random().toString(16).slice(2)}-${name}`)
  await fs.writeFile(input, content)
  return { input, ...(await f.service.stageFile(input, name, biz)) }
}

async function completePdf(f: any, uid: string, snapshot: Record<string, unknown> = { engine: 'pdfmath' }, suffix = 'mono') {
  const prepared = await f.service.prepareTask({ assetUid: uid, displayName: 'document.pdf', biz: 'pdf', snapshot })
  await f.service.markRunning(prepared.task_id, 'backend')
  const backendName = suffix === 'dual' ? 'output.dual.pdf' : 'output.mono.pdf'
  await fs.writeFile(path.join(f.service.translateRoot(), backendName), `result-${prepared.task_id}-${suffix}`)
  await f.service.adoptOutput({ task_id: prepared.task_id, kind: suffix, backend_name: backendName })
  const commit = await f.service.commitPdfHistory(prepared.task_id, {
    platformId: 'p', platformName: 'P', modelId: 'm', modelName: 'M', engine: 'pdfmath', sourceLanguage: 'en', targetLanguage: 'zh', totalPages: 2, timeConsumed: 1, errors: [],
  })
  return { prepared, commit }
}

test('verified staging is retained until prepare and recycled without touching canonical or other selections', async t => {
  const f = await fixture(t)
  const content = Buffer.from('%PDF-1.7 stable content')
  const first = await stageInput(f, 'first.pdf', content)
  const stored = await f.service.verifyStaging(first.handle, 'first.pdf', 'pdf')
  const prepared = await f.service.prepareTask({ assetUid: stored.asset_uid, handle: first.handle, displayName: 'first.pdf', biz: 'pdf', snapshot: { engine: 'pdfmath' } })
  assert.ok(prepared.task_id)
  assert.equal(await fs.stat(path.join(f.service.stagingRoot(), `${first.handle}.pdf`)).then(() => true, () => false), false)
  assert.equal(Buffer.compare(await fs.readFile(path.join(f.service.originalsRoot(), `${stored.md5}.pdf`)), content), 0)
  // The same selection is prepared again after its first task consumed the staging handle.
  const repeated = await f.service.prepareTask({ assetUid: stored.asset_uid, displayName: 'first.pdf', biz: 'pdf', snapshot: { engine: 'pdfmath' } })
  assert.equal(repeated.task_id, prepared.task_id, 'unfinished same-settings preparation is idempotent even after its staging handle is recycled')
  assert.equal(repeated.backend_path, prepared.backend_path)
  assert.equal(await fs.stat(prepared.backend_path).then(s => s.isFile()), true)
  // An unregistered selection can be discarded without touching canonical or a registered copy.
  const second = await stageInput(f, 'renamed.pdf', content)
  const alsoRegistered = await stageInput(f, 'another.pdf', content)
  await f.service.verifyStaging(alsoRegistered.handle, 'another.pdf', 'pdf')
  assert.equal(await f.service.discardStaging(second.handle), true)
  assert.equal(await fs.stat(path.join(f.service.stagingRoot(), `${second.handle}.pdf`)).then(() => true, () => false), false)
  assert.equal(await fs.stat(path.join(f.service.stagingRoot(), `${alsoRegistered.handle}.pdf`)).then(() => true, () => false), true)
  assert.equal((await f.db.get<any>('SELECT COUNT(*) AS c FROM document_assets')).c, 1)
  assert.equal(await fs.stat(path.join(f.service.originalsRoot(), `${stored.md5}.pdf`)).then(s => s.isFile()), true)
})

test('staging honours file purpose, extension and bounded copying without creating partial originals', async t => {
  const f = await fixture(t)
  const input = await stageInput(f, 'picture.png', Buffer.from('not a pdf'), 'ocr')
  await assert.rejects(f.service.verifyStaging(input.handle, 'picture.png', 'pdf'), /格式无效|用途与当前操作不匹配/)
  // A staged PDF is valid for image recognition, while a PNG cannot bypass the PDF purpose boundary.
  const pdfAsOcr = await stageInput(f, 'typed.pdf', 'pdf bytes', 'ocr')
  await assert.rejects(f.service.verifyStaging(pdfAsOcr.handle, 'typed.pdf', 'pdf'), /用途与当前操作不匹配/)
  await assert.rejects(f.service.stageFile(input.input, 'bad.exe', 'pdf'), /仅支持 PDF/)
  // Bounded copy stops once a tiny budget is exceeded and leaves no staging copy or metadata behind.
  const huge = path.join(f.root, 'oversize.pdf')
  await fs.writeFile(huge, '12345')
  const before = await fs.readdir(f.service.stagingRoot())
  await assert.rejects(f.service.stageFile(huge, 'oversize.pdf', 'pdf', 4), /上限/)
  assert.deepEqual(await fs.readdir(f.service.stagingRoot()), before)
  const verified = await f.service.verifyStaging(pdfAsOcr.handle, 'typed.pdf', 'ocr')
  assert.ok(verified.asset_uid)
  assert.equal((await f.db.get<any>('SELECT COUNT(*) AS c FROM document_assets')).c, 1)
  assert.equal(MAX_INPUT_BYTES, 512 * 1024 * 1024)
})

test('restore accepts only the app staged matching bytes and never writes into a symlink or directory', async t => {
  const f = await fixture(t)
  const bytes = Buffer.from('recoverable canonical bytes')
  const seeded = await stageInput(f, 'source.pdf', bytes)
  const original = await f.service.verifyStaging(seeded.handle, 'source.pdf', 'pdf')
  const canonical = path.join(f.service.originalsRoot(), `${original.md5}.pdf`)
  await fs.rm(canonical)
  const staged = await stageInput(f, 'restore.pdf', bytes)
  const restored = await f.service.restoreOriginal(original.asset_uid, { handle: staged.handle, biz: 'pdf' })
  assert.equal(restored.state, 'ready')
  assert.equal(Buffer.compare(await fs.readFile(canonical), bytes), 0)
  assert.equal(await fs.stat(path.join(f.service.stagingRoot(), `${staged.handle}.pdf`)).then(() => true, () => false), false)
  // A missing canonical with a directory at its path is left untouched even when a valid copy is staged.
  await fs.rm(canonical); await fs.mkdir(canonical)
  const blocked = await stageInput(f, 'restore-again.pdf', bytes)
  await assert.rejects(f.service.restoreOriginal(original.asset_uid, { handle: blocked.handle, biz: 'pdf' }), /不可信|显式恢复|冲突|占用/)
  assert.equal((await fs.stat(canonical)).isDirectory(), true)
  await fs.rm(canonical, { recursive: true })
  const wrong = await stageInput(f, 'wrong.pdf', 'different bytes')
  await assert.rejects(f.service.restoreOriginal(original.asset_uid, { handle: wrong.handle, biz: 'pdf' }), /指纹不一致/)
  assert.equal(await fs.stat(canonical).then(() => true, () => false), false)
  // Corrupt or replaced staging content is also rejected.
  const corrupted = await stageInput(f, 'good.pdf', bytes)
  await fs.writeFile(path.join(f.service.stagingRoot(), `${corrupted.handle}.pdf`), 'tampered')
  await assert.rejects(f.service.restoreOriginal(original.asset_uid, { handle: corrupted.handle, biz: 'pdf' }), /指纹不一致|暂存副本/)
  assert.equal(await fs.stat(canonical).then(() => true, () => false), false)
})

test('dual versions, checked cleanup and repeat uploads preserve independent outputs and release stale leases', async t => {
  const f = await fixture(t)
  const bytes = Buffer.from('two versions of the same original')
  const input = await stageInput(f, 'paper.pdf', bytes)
  const verified = await f.service.verifyStaging(input.handle, 'paper.pdf', 'pdf')
  const one = await completePdf(f, verified.asset_uid, { engine: 'babeldoc', enable_dual: true }, 'mono')
  const dualPrepared = await f.service.prepareTask({ assetUid: verified.asset_uid, displayName: 'paper.pdf', biz: 'pdf', snapshot: { engine: 'babeldoc', enable_dual: true } })
  await f.service.markRunning(dualPrepared.task_id, 'backend2')
  for (const [kind, backendName] of [['mono', 'output.mono.pdf'], ['dual', 'output.dual.pdf']] as const) {
    await fs.writeFile(path.join(f.service.translateRoot(), backendName), `${kind}-${dualPrepared.task_id}`)
    await f.service.adoptOutput({ task_id: dualPrepared.task_id, kind, backend_name: backendName })
  }
  const dual = await f.service.commitPdfHistory(dualPrepared.task_id, { platformId: 'p', platformName: 'P', modelId: 'm', modelName: 'M', engine: 'babeldoc', sourceLanguage: 'en', targetLanguage: 'zh', totalPages: 2, timeConsumed: 1, errors: [] })
  assert.notEqual(one.commit.historyId, dual.historyId)
  const outputs = await f.db.all<any[]>('SELECT task_id, kind, relative_path FROM task_outputs ORDER BY task_id, kind')
  assert.equal(outputs.length, 3)
  assert.equal(new Set(outputs.map(row => row.relative_path)).size, 3)
  for (const row of outputs) assert.equal(await fs.stat(path.join(f.service.translateRoot(), row.relative_path)).then(s => s.isFile()), true)
  const warnings = await f.service.duplicateWarnings(verified.asset_uid, 'pdf')
  assert.equal(warnings.histories.length, 2)
  assert.deepEqual(warnings.histories.map(row => row.snapshot_json).map(snapshot => JSON.parse(snapshot).enable_dual), [true, true])
  const del1 = await f.service.deleteHistory(one.commit.historyId, true)
  assert.equal(del1.rowRemoved, true)
  assert.equal(del1.sourceRemoved, false)
  assert.deepEqual(await f.service.pendingDeletionOperations(), [], 'a completed deletion must not leave an older failed attempt pending')
  assert.equal(await fs.stat(path.join(f.service.translateRoot(), outputs.find(row => row.task_id === dualPrepared.task_id && row.kind === 'dual')!.relative_path)).then(s => s.isFile()), true)
  const del2 = await f.service.deleteHistory(dual.historyId, true)
  assert.equal(del2.rowRemoved, true)
  assert.equal(del2.sourceRemoved, true)
  assert.equal((await f.db.get<any>('SELECT COUNT(*) AS c FROM document_assets')).c, 0)
  assert.equal((await f.db.get<any>('SELECT COUNT(*) AS c FROM translation_tasks')).c, 0)
  assert.equal((await f.db.get<any>('SELECT COUNT(*) AS c FROM task_outputs')).c, 0)
  // Re-uploading after explicit last deletion builds a fresh identity, never resurrecting the old record.
  const again = await stageInput(f, 'renamed.pdf', bytes)
  const reused = await f.service.verifyStaging(again.handle, 'renamed.pdf', 'pdf')
  assert.notEqual(reused.asset_uid, verified.asset_uid)
  assert.equal((await f.db.get<any>('SELECT COUNT(*) AS c FROM document_assets')).c, 1)
})

test('blocked last original cannot be deleted again while an unsettled task uses the asset; successful sweep clears once safe', async t => {
  const f = await fixture(t)
  const bytes = Buffer.from('blocked but recoverable')
  const input = await stageInput(f, 'blocked.pdf', bytes)
  const verified = await f.service.verifyStaging(input.handle, 'blocked.pdf', 'pdf')
  const one = await completePdf(f, verified.asset_uid, { engine: 'pdfmath' }, 'mono')
  const asset = await f.db.get<any>('SELECT * FROM document_assets WHERE asset_uid = ?', verified.asset_uid)
  const original = path.join(f.service.originalsRoot(), asset.relative_path)
  const originalBytes = await fs.readFile(original)
  await fs.rm(original); await fs.mkdir(original)
  const blocked = await f.service.deleteHistory(one.commit.historyId, true)
  assert.equal(blocked.rowRemoved, true)
  assert.equal(blocked.sourceRemoved, false)
  assert.equal((await f.db.get<any>('SELECT state FROM history_deletions WHERE history_id = ?', one.commit.historyId)).state, 'blocked')
  assert.equal(await f.service.retryPendingDeletion(one.commit.historyId), false)
  // Restore actual bytes. An unknown lease from another operation still blocks retry and preserves both bytes and row.
  await fs.rm(original, { recursive: true }); await fs.writeFile(original, originalBytes)
  await f.db.run(`INSERT INTO translation_tasks (task_id, idempotency_key, asset_uid, biz, state, created_at, updated_at) VALUES ('unknown-lease','k',?,'pdf','unknown',datetime('now'),datetime('now'))`, verified.asset_uid)
  assert.equal(await f.service.retryPendingDeletion(one.commit.historyId), false)
  assert.equal(await fs.stat(original).then(s => s.isFile()), true)
  assert.ok(await f.db.get<any>('SELECT asset_uid FROM document_assets WHERE asset_uid = ?', verified.asset_uid))
  // After the external task is explicitly resolved, retry finishes. Recovery ignores blocked removals.
  // Replacing a blocked path with another ordinary file never counts as cleanup: it is kept, not silently destroyed.
  await fs.rm(original); await fs.writeFile(original, 'different bytes placed at the registered path')
  await f.db.run(`UPDATE translation_tasks SET state = 'cancelled' WHERE task_id = 'unknown-lease'`)
  assert.equal(await f.service.retryPendingDeletion(one.commit.historyId), false)
  assert.equal(await fs.readFile(original, 'utf8'), 'different bytes placed at the registered path')
  // Restoring the actual bytes allows the explicit retry to finish; recovery ignores blocked removals.
  await fs.writeFile(original, originalBytes)
  await f.service.recoveryScan()
  assert.equal(await fs.stat(original).then(s => s.isFile()), true)
  assert.equal(await f.service.retryPendingDeletion(one.commit.historyId), true)
  assert.equal(await fs.stat(original).then(() => true, () => false), false)
  assert.equal(await f.db.get<any>('SELECT asset_uid FROM document_assets WHERE asset_uid = ?', verified.asset_uid), undefined)
  assert.equal(await f.service.retryPendingDeletion(one.commit.historyId), true, 'an already completed cleanup is idempotent')
})

test('explicit recovery restores missing originals and quarantines damaged bytes without destroying them', async t => {
  const f = await fixture(t)
  const bytes = Buffer.from('authoritative original bytes, restorable from verified staging')
  const first = await stageInput(f, 'paper.pdf', bytes)
  const asset = await f.service.verifyStaging(first.handle, 'paper.pdf', 'pdf')
  const original = path.join(f.service.originalsRoot(), `${asset.md5}.pdf`)
  await fs.rm(original)

  const staged = await stageInput(f, 'same-bytes.pdf', bytes)
  const candidate = await f.service.restoreCandidate(staged.handle, 'pdf')
  assert.deepEqual(candidate, { restoreRequired: true, asset_uid: asset.asset_uid, display_name: 'paper.pdf', reason: 'missing' })
  assert.equal(await fs.stat(original).then(() => true, () => false), false, 'inspection does not write the original')
  assert.equal((await f.service.restoreOriginal(asset.asset_uid, { handle: staged.handle, biz: 'pdf' })).state, 'ready')
  assert.deepEqual(await fs.readFile(original), bytes)
  assert.equal(await fs.stat(path.join(f.service.stagingRoot(), `${staged.handle}.pdf`)).then(() => true, () => false), false)
  assert.equal(await fs.stat(path.join(f.service.stagingRoot(), `${staged.handle}.json`)).then(() => true, () => false), false)

  // The damaged app copy is preserved in quarantine while only verified matching bytes replace its registered path.
  await fs.writeFile(original, 'corrupt old bytes')
  const stagedDamaged = await stageInput(f, 'damaged-source.pdf', bytes)
  const damagedCandidate = await f.service.restoreCandidate(stagedDamaged.handle, 'pdf')
  assert.equal(damagedCandidate.restoreRequired, true)
  assert.equal(damagedCandidate.reason, 'fingerprint-mismatch')
  assert.equal((await f.service.restoreOriginal(asset.asset_uid, { handle: stagedDamaged.handle, biz: 'pdf' })).state, 'ready')
  assert.deepEqual(await fs.readFile(original), bytes)
  const quarantined = path.join(f.service.originalsRoot(), '.quarantine')
  const backups = await fs.readdir(quarantined)
  assert.equal(backups.length, 1)
  assert.equal(await fs.readFile(path.join(quarantined, backups[0]), 'utf8'), 'corrupt old bytes')

  // A pending explicit-cleanup operation or a live task forbids restoring into the path that lifecycle may sweep.
  const opId = '11111111-2222-4333-8444-555555555555'
  await f.db.run(
    `INSERT INTO history_deletions (operation_id, history_id, asset_uid, source_root_kind, source_relative_path, remove_source, state, last_error, created_at, updated_at)
     VALUES (?, 1, ?, 'originals', ?, 1, 'blocked', 'path-obstructed', datetime('now'), datetime('now'))`,
    opId, asset.asset_uid, `${asset.md5}.pdf`,
  )
  await fs.rm(original)
  const whileCleaning = await stageInput(f, 'during-cleanup.pdf', bytes)
  assert.equal((await f.service.restoreCandidate(whileCleaning.handle, 'pdf')).reason, 'unavailable')
  await assert.rejects(f.service.restoreOriginal(asset.asset_uid, { handle: whileCleaning.handle, biz: 'pdf' }), /清理操作/)
  assert.equal(await fs.stat(original).then(() => true, () => false), false)
  await f.db.run('DELETE FROM history_deletions WHERE operation_id = ?', opId)
  // Re-establish a healthy original before checking that an already running task prevents another restore.
  const afterCleanup = await stageInput(f, 'after-cleanup.pdf', bytes)
  await f.service.restoreOriginal(asset.asset_uid, { handle: afterCleanup.handle, biz: 'pdf' })
  assert.deepEqual(await fs.readFile(original), bytes)

  const prepared = await f.service.prepareTask({ assetUid: asset.asset_uid, displayName: 'paper.pdf', biz: 'pdf', snapshot: { engine: 'pdfmath' } })
  const whileActive = await stageInput(f, 'during-task.pdf', bytes)
  assert.equal((await f.service.restoreCandidate(whileActive.handle, 'pdf')).reason, 'unavailable')
  await assert.rejects(f.service.restoreOriginal(asset.asset_uid, { handle: whileActive.handle, biz: 'pdf' }), /进行中/)
  assert.equal(await f.service.taskState(prepared.task_id), 'prepared')
})

test('already absent last original is a completed cleanup, while an obstructed original never reports success', async t => {
  const f = await fixture(t)
  const bytes = Buffer.from('last original may already be missing')
  const one = await stageInput(f, 'one.pdf', bytes)
  const verified = await f.service.verifyStaging(one.handle, 'one.pdf', 'pdf')
  const completed = await completePdf(f, verified.asset_uid, { engine: 'pdfmath' }, 'mono')
  const [asset] = await f.db.all<any[]>('SELECT relative_path FROM document_assets WHERE asset_uid = ?', verified.asset_uid)
  const original = path.join(f.service.originalsRoot(), asset.relative_path)
  await fs.rm(original)
  const missing = await f.service.deleteHistory(completed.commit.historyId, true)
  assert.equal(missing.rowRemoved, true)
  assert.equal(missing.sourceRemoved, true)
  assert.equal(missing.retryable, false)
  assert.equal(await f.db.get<any>('SELECT asset_uid FROM document_assets WHERE asset_uid = ?', verified.asset_uid), undefined)

  const two = await stageInput(f, 'two.pdf', Buffer.from('obstructed canonical is not success'))
  const second = await f.service.verifyStaging(two.handle, 'two.pdf', 'pdf')
  const next = await completePdf(f, second.asset_uid, { engine: 'pdfmath' }, 'mono')
  const [asset2] = await f.db.all<any[]>('SELECT relative_path FROM document_assets WHERE asset_uid = ?', second.asset_uid)
  const canonical = path.join(f.service.originalsRoot(), asset2.relative_path)
  await fs.rm(canonical)
  await fs.mkdir(canonical)
  const operation = '22222222-3333-4444-8555-666666666666'
  await assert.rejects(f.service.restoreOriginal(second.asset_uid, { handle: two.handle, biz: 'pdf' }), /不可信|显式恢复|冲突|占用/)
  // Simulate a process interrupted after the row transaction left an original-cleanup operation pending.
  await f.db.run('DELETE FROM history_asset_refs WHERE asset_uid = ?', second.asset_uid)
  await f.db.run(
    `INSERT INTO history_deletions (operation_id, history_id, asset_uid, source_root_kind, source_relative_path, remove_source, state, last_error, created_at, updated_at)
     VALUES (?, ?, ?, 'originals', ?, 1, 'pending', '', datetime('now'), datetime('now'))`,
    operation, next.commit.historyId, second.asset_uid, asset2.relative_path,
  )
  // Recovery must not delete a task row or registration for a still-exported history with a missing ref row.
  await f.service.recoveryScan()
  assert.equal((await f.service.pendingDeletionOperations()).some(op => op.history_id === next.commit.historyId && op.state === 'blocked'), true)
  assert.equal((await fs.stat(canonical)).isDirectory(), true)
  assert.ok(await f.db.get<any>('SELECT asset_uid FROM document_assets WHERE asset_uid = ?', second.asset_uid))
  assert.ok(await f.db.get<any>('SELECT task_id FROM translation_tasks WHERE task_id = ?', next.prepared.task_id), 'succeeded task tied to existing history is not swept')
  assert.ok(await f.db.get<any>('SELECT id FROM translate_history WHERE id = ?', next.commit.historyId), 'history with inconsistent reference is not silently removed')
  assert.equal(await f.service.retryPendingDeletion(next.commit.historyId), false)
  assert.equal(await fs.stat(canonical).then(s => s.isDirectory()), true)
})

test('OCR uncertainty release requires explicit action and never abandons saved or active outputs', async t => {
  const f = await fixture(t)
  const bytes = Buffer.from('ocr release contract')
  const input = await stageInput(f, 'scan.pdf', bytes, 'ocr')
  const ocr = await f.service.prepareTask({ handle: input.handle, displayName: 'scan.pdf', biz: 'ocr', snapshot: { threads: 3 } })
  await f.service.markRunning(ocr.task_id, '')
  await assert.rejects(f.service.releaseUnsettledTask(ocr.task_id, 'pdf'), /任务不属于当前业务/)
  await assert.rejects(f.service.releaseUnsettledTask(ocr.task_id, 'ocr'), /只有状态未知或取消中的任务/)
  await f.service.markUnknown(ocr.task_id, '网络中断')
  assert.equal(await f.service.taskState(ocr.task_id), 'unknown')
  const firstAsset = await f.db.get<any>('SELECT asset_uid FROM document_assets LIMIT 1')
  await assert.rejects(f.service.prepareTask({ assetUid: firstAsset.asset_uid, displayName: 'scan.pdf', biz: 'ocr', snapshot: { threads: 3 } }), /状态未知/)

  const released = await f.service.releaseUnsettledTask(ocr.task_id, 'ocr')
  assert.deepEqual(released, { released: true, previousState: 'unknown' })
  assert.equal(await f.service.taskState(ocr.task_id), 'cancelled')
  const audit = await f.db.all<any[]>('SELECT task_id, previous_state, action FROM task_release_audits WHERE task_id = ?', ocr.task_id)
  assert.deepEqual(audit, [{ task_id: ocr.task_id, previous_state: 'unknown', action: 'user-confirmed-backend-stopped' }])
  assert.equal(await f.service.releaseUnsettledTask(ocr.task_id, 'ocr').then(() => 'unexpected', () => 'rejected'), 'rejected')
  assert.equal(await fs.stat(path.join(f.service.originalsRoot(), `${input.md5}.pdf`)).then(s => s.isFile()), true)
  assert.equal((await f.service.unsettledBizTasks('ocr')).length, 0)

  // PDF has the same explicit exit; only an unsettled task of the matching business may be released.
  const pdf = await f.service.prepareTask({ assetUid: firstAsset.asset_uid, displayName: 'scan.pdf', biz: 'pdf', snapshot: { engine: 'pdfmath' } })
  await f.service.markRunning(pdf.task_id, '')
  await f.service.markUnknown(pdf.task_id, '连接中断')
  assert.equal((await f.service.unsettledBizTasks('pdf'))[0]?.task_id, pdf.task_id)
  assert.deepEqual(await f.service.releaseUnsettledTask(pdf.task_id, 'pdf'), { released: true, previousState: 'unknown' })
  assert.equal((await f.service.unsettledBizTasks('pdf')).length, 0)
  assert.equal((await f.db.get<any>('SELECT previous_state FROM task_release_audits WHERE task_id = ?', pdf.task_id)).previous_state, 'unknown')
  assert.equal(await fs.stat(path.join(f.service.originalsRoot(), `${input.md5}.pdf`)).then(s => s.isFile()), true)

  const retry = await f.service.prepareTask({ assetUid: (await f.db.get<any>('SELECT asset_uid FROM document_assets LIMIT 1')).asset_uid, displayName: 'scan.pdf', biz: 'ocr', snapshot: { threads: 3 } })
  assert.notEqual(retry.task_id, ocr.task_id)
  // Never discard a task with an already-adopted output; unknown → adopting may still be a valid completed save.
  await f.service.markRunning(retry.task_id, '')
  await f.service.markUnknown(retry.task_id, '连接中断，可能已落盘')
  const mdName = `${retry.task_id}-scan.md`
  await fs.writeFile(path.join(f.service.ocrMdRoot(), mdName), '# saved output')
  await f.service.adoptOutput({ task_id: retry.task_id, kind: 'md', backend_name: mdName })
  assert.equal(await f.service.taskState(retry.task_id), 'adopting')
  // Cancelling a local save never discards already-adopted outputs or moves back to pre-commit states.
  await f.service.markCancelling(retry.task_id)
  assert.equal(await f.service.taskState(retry.task_id), 'adopting')
  await assert.rejects(f.service.releaseUnsettledTask(retry.task_id, 'ocr'), /部分 OCR 输出/)
  assert.equal(await f.service.taskState(retry.task_id), 'adopting')
  const preview = await f.service.readTaskOutputForPreview(retry.task_id, 'md')
  assert.equal(preview.missing, false)
  assert.equal(await fs.readFile(preview.path!, 'utf8'), '# saved output')
})
