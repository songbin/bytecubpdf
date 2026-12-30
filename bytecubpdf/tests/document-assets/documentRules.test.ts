import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sqlite3 from 'sqlite3'
import { open, Database } from 'sqlite'
import { DocumentAssetService } from '../../src/main/services/document/DocumentAssetService'
import { hashFile } from '../../src/main/services/document/identity'

// Isolation only: every file and database below is created in a temporary dir.
async function fixture(t: any) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'docsvc-rules-'))
  const db = await open({ filename: path.join(root, 'test.db'), driver: sqlite3.Database })
  const opts = {
    db, originalsDir: path.join(root, 'files/originals'), stagingDir: path.join(root, 'files/.staging'),
    taskWorkDir: path.join(root, 'files/task_work'), uploadDir: path.join(root, 'files/upload'),
    translateDir: path.join(root, 'files/translate'), ocrResultMdDir: path.join(root, 'files/upload_ocr_result_md'),
    ocrResultDocxDir: path.join(root, 'files/upload_ocr_result_docx'), ocrImageDir: path.join(root, 'files/upload_ocr_img'),
  }
  const service = new DocumentAssetService(opts)
  for (const dir of Object.values(opts).filter(x => typeof x === 'string')) await fs.mkdir(dir, { recursive: true })
  await db.exec(`CREATE TABLE translate_history (id INTEGER PRIMARY KEY AUTOINCREMENT, platformId TEXT NOT NULL DEFAULT '', platformName TEXT NOT NULL DEFAULT '', modelId TEXT NOT NULL DEFAULT '', modelName TEXT NOT NULL DEFAULT '', sourceFile TEXT NOT NULL DEFAULT '', targetFile TEXT NOT NULL DEFAULT '', sourceLanguage TEXT NOT NULL DEFAULT '', targetLanguage TEXT NOT NULL DEFAULT '', timeConsumed INTEGER NOT NULL DEFAULT 0, totalPages INTEGER NOT NULL DEFAULT 0, translationEngine TEXT NOT NULL DEFAULT '', ext1 TEXT NOT NULL DEFAULT '', ext2 TEXT NOT NULL DEFAULT '', ext3 TEXT NOT NULL DEFAULT '', ext4 TEXT NOT NULL DEFAULT '', ext5 TEXT NOT NULL DEFAULT '', ext6 TEXT NOT NULL DEFAULT '', ext8 TEXT NOT NULL DEFAULT '', createdAt DATETIME DEFAULT CURRENT_TIMESTAMP)`)
  await service.initializeTables()
  t.after(async () => { await db.close(); await fs.rm(root, { recursive: true, force: true }) })
  return { root, db, service, opts }
}
let sequence = 0
async function importFile(f: any, name: string, content: Buffer, biz: 'pdf' | 'ocr' = 'pdf') {
  const input = path.join(f.root, `input-${++sequence}-${name}`)
  await fs.writeFile(input, content)
  const { handle } = await f.service.stageFile(input, name, biz)
  // Mirrors the real renderer: docVerify saves the asset and returns its UID.
  const verified = await f.service.verifyStaging(handle, name, biz)
  return { input, handle, uid: verified.asset_uid }
}

async function complete(f: any, file: any, name: string, snapshot: any, suffix = 'mono') {
  const backend = String(file.uid).slice(0, 8) + (suffix === 'dual' ? '-dual' : '') + '.pdf'
  // The same selected asset is used again; the first attempt consumed its staging handle.
  const prepared = await f.service.prepareTask({ assetUid: file.uid, displayName: name, biz: 'pdf', snapshot })
  assert.equal(path.extname(prepared.backend_path), '.pdf')
  await f.service.markRunning(prepared.task_id, `backend-${prepared.task_id}`)
  await fs.writeFile(path.join(f.opts.translateDir, backend), Buffer.from(`translated-${prepared.task_id}`))
  await f.service.adoptOutput({ task_id: prepared.task_id, kind: suffix === 'dual' ? 'dual' : 'mono', backend_name: backend })
  const commit = await f.service.commitPdfHistory(prepared.task_id, {
    modelId: 'm', modelName: 'M', platformId: 'p', platformName: 'P', sourceLanguage: 'en', targetLanguage: 'zh',
    engine: 'pdfmath', timeConsumed: 1, totalPages: 2, errors: [],
  })
  return { prepared, commit }
}
test('same bytes and same settings may be translated again after success, without overwriting versions', async t => {
  const f = await fixture(t)
  const input = await importFile(f, 'same.pdf', Buffer.from('same document'))
  const [asset] = await f.db.all('SELECT * FROM document_assets')
  const orig = path.join(f.service.originalsRoot(), asset.relative_path)
  const before = await hashFile(orig)
  const first = await complete(f, input, 'same.pdf', { engine: 'pdfmath', threads: 4, enable_dual: false })
  const second = await complete(f, input, 'same.pdf', { engine: 'pdfmath', threads: 4, enable_dual: false })
  assert.notEqual(first.prepared.task_id, second.prepared.task_id)
  assert.notEqual(first.commit.historyId, second.commit.historyId)
  const outputs = await f.db.all('SELECT relative_path FROM task_outputs ORDER BY relative_path')
  assert.equal(outputs.length, 2)
  assert.notEqual(outputs[0].relative_path, outputs[1].relative_path)
  for (const output of outputs) {
    assert.equal(path.extname(output.relative_path), '.pdf')
    assert.equal((await fs.stat(path.join(f.opts.translateDir, output.relative_path))).isFile(), true)
  }
  assert.deepEqual(await hashFile(orig), before)
  assert.equal((await f.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM document_assets'))?.count, 1)
  const warnings = await f.service.duplicateWarnings(input.uid, 'pdf')
  assert.equal(warnings.histories.length, 2)
})

test('a failed history transaction can be retried using the same adopted outputs and task identity', async t => {
  const f = await fixture(t)
  const input = await importFile(f, 'retry.pdf', Buffer.from('retry this document'))
  const backend = 'retry-mono.pdf'
  const prepared = await f.service.prepareTask({ assetUid: input.uid, displayName: 'retry.pdf', biz: 'pdf', snapshot: { engine: 'pdfmath', threads: 4 } })
  await f.service.markRunning(prepared.task_id, 'backend')
  await fs.writeFile(path.join(f.opts.translateDir, backend), 'translated')
  await f.service.adoptOutput({ task_id: prepared.task_id, kind: 'mono', backend_name: backend })
  await f.db.exec("CREATE TRIGGER fail_history BEFORE INSERT ON translate_history BEGIN SELECT RAISE(ABORT, 'simulated history failure'); END")
  const params = { platformId: 'p', platformName: 'P', modelId: 'm', modelName: 'M', sourceLanguage: 'en', targetLanguage: 'zh', engine: 'pdfmath', errors: [], timeConsumed: 1, totalPages: 2 }
  await assert.rejects(f.service.commitPdfHistory(prepared.task_id, params), /simulated history failure/)
  assert.equal((await f.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM translate_history'))?.count, 0)
  await f.db.exec('DROP TRIGGER fail_history')
  // Replaying adoption is safe: final output is still there and the same task row is used.
  await f.service.adoptOutput({ task_id: prepared.task_id, kind: 'mono', backend_name: backend })
  const committed = await f.service.commitPdfHistory(prepared.task_id, params)
  assert.ok(committed.historyId > 0)
  assert.equal((await f.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM translate_history'))?.count, 1)
  assert.equal((await f.service.commitPdfHistory(prepared.task_id, params)).historyId, committed.historyId)
  assert.equal((await f.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM translate_history'))?.count, 1)
  const read = await f.service.readTaskOutputForPreview(prepared.task_id, 'mono')
  assert.equal(read.missing, false)
  const readPath = read.path ?? ''
  assert.equal(path.extname(readPath), '.pdf')
})

test('output deletion failure keeps the record for retry, then the last permitted deletion removes original', async t => {
  const f = await fixture(t)
  const input = await importFile(f, 'delete.pdf', Buffer.from('delete this document'))
  const first = await complete(f, input, 'delete.pdf', { engine: 'pdfmath' })
  const second = await complete(f, input, 'delete.pdf', { engine: 'babeldoc', threads: 2 })
  const [asset] = await f.db.all('SELECT * FROM document_assets')
  const source = path.join(f.service.originalsRoot(), asset.relative_path)
  const a = await f.db.get<{ kind: string; relative_path: string }>("SELECT kind, relative_path FROM task_outputs WHERE task_id = ? AND kind = 'mono'", first.prepared.task_id)
  const b = await f.db.get<{ kind: string; relative_path: string }>("SELECT kind, relative_path FROM task_outputs WHERE task_id = ? AND kind = 'mono'", second.prepared.task_id)
  // Turn the first output into a directory to force a real failed unlink; second stays intact.
  assert.ok(a && b)
  const blocked = path.join(f.opts.translateDir, a.relative_path)
  await fs.rm(blocked); await fs.mkdir(blocked); await fs.writeFile(path.join(blocked, 'occupied'), 'x')
  const failed = await f.service.deleteHistory(first.commit.historyId, true)
  assert.equal(failed.rowRemoved, false)
  assert.equal(failed.outputsFailed, 1)
  assert.equal(failed.sourceRemoved, false)
  assert.ok(await f.db.get('SELECT id FROM translate_history WHERE id = ?', first.commit.historyId))
  assert.equal((await fs.stat(source)).isFile(), true)
  // Restore the regular output file then retry the same record: this is not the last reference.
  await fs.rm(blocked, { recursive: true, force: true })
  await fs.writeFile(blocked, 'translated')
  const kept = await f.service.deleteHistory(first.commit.historyId, true)
  assert.equal(kept.rowRemoved, true)
  assert.match(kept.sourceKeepReason, /other-successful-history/)
  assert.equal((await fs.stat(source)).isFile(), true)
  assert.equal((await fs.stat(path.join(f.opts.translateDir, b.relative_path))).isFile(), true)
  assert.equal(await f.service.readForRecord(second.commit.historyId, 'source').then(r => r.missing), false)
  // Unchecked deletion of the last record only removes that record's output, never the original.
  const keptLast = await f.service.deleteHistory(second.commit.historyId, false)
  assert.equal(keptLast.rowRemoved, true)
  assert.equal(keptLast.sourceRemoved, false)
  assert.equal((await fs.stat(source)).isFile(), true)
  assert.equal((await f.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM translate_history'))?.count, 0)
})

test('duplicate warning rows advertise only previews that currently resolve on disk', async t => {
  const f = await fixture(t)
  const file = await importFile(f, 'preview.pdf', Buffer.from('previewable history'))
  const prepared = await f.service.prepareTask({ assetUid: file.uid, displayName: 'preview.pdf', biz: 'pdf', snapshot: { engine: 'pdfmath', enable_dual: true } })
  await f.service.markRunning(prepared.task_id, 'backend')
  await fs.writeFile(path.join(f.opts.translateDir, 'preview-mono.pdf'), Buffer.from('mono'))
  await fs.writeFile(path.join(f.opts.translateDir, 'preview-dual.pdf'), Buffer.from('dual'))
  await f.service.adoptOutput({ task_id: prepared.task_id, kind: 'mono', backend_name: 'preview-mono.pdf' })
  await f.service.adoptOutput({ task_id: prepared.task_id, kind: 'dual', backend_name: 'preview-dual.pdf' })
  const commit = await f.service.commitPdfHistory(prepared.task_id, {
    modelId: 'm', modelName: 'M', platformId: 'p', platformName: 'P', sourceLanguage: 'en', targetLanguage: 'zh',
    engine: 'pdfmath', timeConsumed: 1, totalPages: 2, errors: [],
  })
  const kindsOf = (histories: Array<{ id: number; preview_kinds: string[] }>, id: number) =>
    histories.find(row => row.id === id)?.preview_kinds
  // Adoption renames outputs to task-prefixed final names; resolve through the registered paths.
  const outputsOf = async () => await f.db.all<{ kind: string; relative_path: string }[]>(
    'SELECT kind, relative_path FROM task_outputs WHERE task_id = ?', prepared.task_id,
  )
  let warnings = await f.service.duplicateWarnings(file.uid, 'pdf')
  assert.deepEqual(kindsOf(warnings.histories, commit.historyId), ['mono', 'dual'])

  // A deleted output disappears from the shortcuts instead of opening a broken preview.
  const outputs = await outputsOf()
  await fs.rm(path.join(f.opts.translateDir, outputs.find(o => o.kind === 'dual')!.relative_path))
  warnings = await f.service.duplicateWarnings(file.uid, 'pdf')
  assert.deepEqual(kindsOf(warnings.histories, commit.historyId), ['mono'])
  await fs.rm(path.join(f.opts.translateDir, outputs.find(o => o.kind === 'mono')!.relative_path))
  warnings = await f.service.duplicateWarnings(file.uid, 'pdf')
  assert.deepEqual(kindsOf(warnings.histories, commit.historyId), [])

  // OCR records of the same original never expose PDF preview shortcuts or mix into the PDF warning.
  const ocr = await f.service.prepareTask({ assetUid: file.uid, displayName: 'preview.pdf', biz: 'ocr', snapshot: { threads: 2 } })
  await f.service.markRunning(ocr.task_id, 'backend-ocr')
  await fs.writeFile(path.join(f.opts.ocrResultMdDir, 'preview.md'), '# md')
  await f.service.adoptOutput({ task_id: ocr.task_id, kind: 'md', backend_name: 'preview.md' })
  const ocrCommit = await f.service.commitOcrHistory(ocr.task_id, { platformId: 'p', platformName: 'P', modelId: 'm', modelName: 'M', timeConsumed: 1, totalPages: 1, fileType: 'pdf' })
  const ocrWarnings = await f.service.duplicateWarnings(file.uid, 'ocr')
  assert.deepEqual(kindsOf(ocrWarnings.histories, ocrCommit.historyId), [])
  assert.equal(ocrWarnings.histories.some(row => row.id === commit.historyId), false)
})

test('successful last deletion removes only its own outputs and canonical; shared cross-business record remains readable', async t => {
  const f = await fixture(t)
  const input = await importFile(f, 'shared.pdf', Buffer.from('shared pdf and ocr'))
  const pdf = await complete(f, input, 'shared.pdf', { engine: 'pdfmath' })
  const [asset] = await f.db.all('SELECT * FROM document_assets')
  const source = path.join(f.service.originalsRoot(), asset.relative_path)
  // OCR of same original via service, separate outputs.
  const ocr = await f.service.prepareTask({ assetUid: input.uid, displayName: 'shared.pdf', biz: 'ocr', snapshot: { threads: 3, layout_direction: 'left_to_right' } })
  await f.service.markRunning(ocr.task_id, '')
  await fs.writeFile(path.join(f.opts.ocrResultMdDir, 'ocr.md'), '# md')
  await f.service.adoptOutput({ task_id: ocr.task_id, kind: 'md', backend_name: 'ocr.md' })
  const o = await f.service.commitOcrHistory(ocr.task_id, { platformId: 'p', platformName: 'P', modelId: 'm', modelName: 'M', totalPages: 2, timeConsumed: 1, fileType: 'pdf' })
  const removedPdf = await f.service.deleteHistory(pdf.commit.historyId, true)
  assert.equal(removedPdf.rowRemoved, true); assert.equal(removedPdf.sourceRemoved, false)
  assert.match(removedPdf.sourceKeepReason, /other-successful-history/)
  assert.equal((await f.db.get<{ count: number }>('SELECT COUNT(*) AS count FROM translate_history WHERE ext1 = ?', 'ocr'))?.count, 1)
  assert.equal((await f.service.readForRecord(o.historyId, 'md').then(r => r.missing)), false)
  assert.equal((await fs.stat(source)).isFile(), true)
  assert.equal((await f.service.duplicateWarnings(input.uid, 'pdf')).histories.length, 0, 'OCR is not presented as a previous PDF translation')
  // Explicitly clear OCR record too: last reference, so original is removed.
  const removedOcr = await f.service.deleteHistory(o.historyId, true)
  assert.equal(removedOcr.rowRemoved, true)
  assert.equal(removedOcr.sourceRemoved, true)
  await assert.rejects(fs.stat(source), { code: 'ENOENT' })
  assert.equal(await f.service.readForRecord(o.historyId, 'md').then(r => r.missing), true)
})

test('legacy records only match readable original bytes and never hijack a newer asset', async t => {
  const f = await fixture(t)
  const original = Buffer.from('old document bytes')
  const a = await importFile(f, 'renamed.pdf', original)
  await complete(f, a, 'renamed.pdf', { engine: 'pdfmath' })
  const result = await f.db.run("INSERT INTO translate_history (ext1, sourceFile, platformName, modelName, translationEngine, sourceLanguage, targetLanguage, createdAt) VALUES ('pdf', 'old-name.pdf', 'Old', 'OldModel', 'pdfmath', 'en', 'zh', datetime('now'))")
  const oldId = Number(result.lastID)
  await fs.writeFile(path.join(f.opts.uploadDir, 'old-name.pdf'), original)
  let matches = await f.service.duplicateWarnings(a.uid, 'pdf')
  assert.equal(matches.histories.length, 2)
  assert.equal(matches.histories.find(h => h.id === oldId)?.snapshot_json, '')
  assert.ok(oldId > 0)
  assert.equal(matches.histories.find(h => h.platformName === 'Old')?.modelName, 'OldModel')
  // Same name with different content is not a match, and untouched legacy row is preserved.
  await fs.writeFile(path.join(f.opts.uploadDir, 'old-name.pdf'), Buffer.from('different'))
  matches = await f.service.duplicateWarnings(a.uid, 'pdf')
  assert.equal(matches.histories.length, 1)
  assert.equal(matches.histories[0].id, (await f.db.get<{id:number}>("SELECT id FROM translate_history WHERE ext1='pdf' ORDER BY id LIMIT 1"))?.id)
  assert.ok(await f.db.get('SELECT id FROM translate_history WHERE id = ?', oldId))
  await fs.rm(path.join(f.opts.uploadDir, 'old-name.pdf'))
  assert.equal((await f.service.duplicateWarnings(a.uid, 'pdf')).histories.length, 1)
})

test('related histories group by content identity for the per-file version navigator', async t => {
  const f = await fixture(t)
  // New records: two versions of the same original, plus a byte-identical legacy row under a different name.
  const file = await importFile(f, 'doc.pdf', Buffer.from('one original, many versions'))
  const first = await complete(f, file, 'doc.pdf', { engine: 'pdfmath' })
  const second = await complete(f, file, 'doc.pdf', { engine: 'babeldoc', threads: 2 })
  const legacy = await f.db.run("INSERT INTO translate_history (ext1, sourceFile, platformName, modelName, translationEngine, sourceLanguage, targetLanguage, createdAt) VALUES ('pdf', 'renamed-copy.pdf', 'Old', 'OldModel', 'pdfmath', 'en', 'zh', datetime('now'))")
  const legacyId = Number(legacy.lastID)
  await fs.writeFile(path.join(f.opts.uploadDir, 'renamed-copy.pdf'), Buffer.from('one original, many versions'))

  const related = await f.service.relatedHistories(second.commit.historyId)
  assert.equal(related.biz, 'pdf')
  assert.equal(related.resolved, true)
  const ids = related.histories.map(row => row.id).sort((x, y) => x - y)
  assert.deepEqual(ids, [first.commit.historyId, second.commit.historyId, legacyId].sort((x, y) => x - y))

  // Legacy rows without a registered asset still group by real bytes, across old and new ext1 spellings.
  const bytesX = Buffer.from('legacy bytes shared by two rows')
  const rowA = await f.db.run("INSERT INTO translate_history (ext1, sourceFile, platformName, createdAt) VALUES ('', 'legacy-a.pdf', 'A', datetime('now'))")
  const rowB = await f.db.run("INSERT INTO translate_history (ext1, sourceFile, platformName, createdAt) VALUES ('pdf', 'legacy-b.pdf', 'B', datetime('now'))")
  const rowC = await f.db.run("INSERT INTO translate_history (ext1, sourceFile, platformName, createdAt) VALUES ('pdf', 'legacy-c.pdf', 'C', datetime('now'))")
  await fs.writeFile(path.join(f.opts.uploadDir, 'legacy-a.pdf'), bytesX)
  await fs.writeFile(path.join(f.opts.uploadDir, 'legacy-b.pdf'), bytesX)
  await fs.writeFile(path.join(f.opts.uploadDir, 'legacy-c.pdf'), Buffer.from('different content entirely'))

  const groupA = await f.service.relatedHistories(Number(rowA.lastID))
  const groupIds = groupA.histories.map(row => row.id).sort((x, y) => x - y)
  assert.deepEqual(groupIds, [Number(rowA.lastID), Number(rowB.lastID)].sort((x, y) => x - y))
  assert.equal(groupA.resolved, true)

  // Different bytes and missing files are never grouped by name.
  const groupC = await f.service.relatedHistories(Number(rowC.lastID))
  assert.deepEqual(groupC.histories.map(row => row.id), [Number(rowC.lastID)])
  const rowD = await f.db.run("INSERT INTO translate_history (ext1, sourceFile, platformName, createdAt) VALUES ('pdf', 'missing-file.pdf', 'D', datetime('now'))")
  const groupD = await f.service.relatedHistories(Number(rowD.lastID))
  assert.deepEqual(groupD.histories.map(row => row.id), [Number(rowD.lastID)])
  assert.equal(groupD.resolved, false)
})

test('recovery respects unchecked original removal and finishes a retryable failed original deletion', async t => {
  const f = await fixture(t)
  const input = await importFile(f, 'recover.pdf', Buffer.from('durable source'))
  const first = await complete(f, input, 'recover.pdf', { engine: 'pdfmath' })
  // Simulate a crash after deleting the record row (checked original failure) but before original cleanup.
  const [asset] = await f.db.all('SELECT * FROM document_assets')
  const original = path.join(f.service.originalsRoot(), asset.relative_path)
  await f.db.run("INSERT INTO history_deletions (operation_id,history_id,asset_uid,source_root_kind,source_relative_path,remove_source,state,created_at,updated_at) VALUES ('pending-unchecked',?,?, 'originals', ?, 0, 'pending', datetime('now'), datetime('now'))", first.commit.historyId, asset.asset_uid, asset.relative_path)
  await f.db.run('DELETE FROM translate_history WHERE id = ?', first.commit.historyId)
  await f.db.run('DELETE FROM history_asset_refs WHERE history_id = ?', first.commit.historyId)
  await f.db.run('DELETE FROM task_outputs WHERE task_id = ?', first.prepared.task_id)
  await f.db.run('DELETE FROM translation_tasks WHERE task_id = ?', first.prepared.task_id)
  await f.service.recoveryScan()
  assert.equal((await fs.stat(original)).isFile(), true, 'never remove original after unchecked choice')
  assert.equal((await f.db.get<{state:string}>("SELECT state FROM history_deletions WHERE operation_id='pending-unchecked'"))?.state, 'done')

  // A checked cleanup does not run while a current task still holds the asset.
  const second = await complete(f, input, 'recover.pdf', { engine: 'pdfmath', threads: 2 })
  assert.ok(second.prepared.task_id)
  // Final row remains checked deletion; make deletion of the original fail with a directory at its canonical path.
  // FileSystem refuses non-regular files; the operation should remain pending, not delete the DB identity.
  const savedOriginal: Buffer = Buffer.from(await fs.readFile(original))
  await fs.rm(original); await fs.mkdir(original)
  const blocked = await f.service.deleteHistory(second.commit.historyId, true)
  assert.equal(blocked.rowRemoved, true)
  assert.equal(blocked.sourceRemoved, false)
  assert.ok((await f.db.get('SELECT asset_uid FROM document_assets WHERE asset_uid = ?', asset.asset_uid)))
  const pending = await f.service.pendingDeletionOperations()
  assert.ok(pending.some(p => p.history_id === second.commit.historyId))
  // An obstructed original path is never claimed cleaned. Once the file is restored, a later
  // recovery still recognises the same completed deletion and finishes safely.
  assert.equal((await f.db.get<{ state: string }>("SELECT state FROM history_deletions WHERE history_id = ?", second.commit.historyId))?.state, 'blocked')
  await f.service.recoveryScan()
  assert.equal((await fs.stat(original)).isDirectory(), true, 'recovery must not claim blocked deletion finished')
  await fs.rm(original, { recursive: true }); await fs.writeFile(original, savedOriginal)
  const retried = await f.service.retryPendingDeletion(second.commit.historyId)
  if (!retried) {
    const debugState = {
      operations: await f.db.all('SELECT history_id,state,last_error,source_root_kind,remove_source FROM history_deletions'),
      assets: await f.db.all('SELECT asset_uid,relative_path,state FROM document_assets'),
      tasks: await f.db.all('SELECT task_id,state,history_id,asset_uid FROM translation_tasks'),
      refs: await f.db.all('SELECT * FROM history_asset_refs'),
      exists: await fs.stat(original).then(s=>s.isFile(),()=>false),
    }
    assert.fail(JSON.stringify(debugState))
  }
  assert.equal(await fs.stat(original).then(() => true, () => false), false)
  assert.equal(await f.db.get('SELECT asset_uid FROM document_assets WHERE asset_uid = ?', asset.asset_uid), undefined)
})
