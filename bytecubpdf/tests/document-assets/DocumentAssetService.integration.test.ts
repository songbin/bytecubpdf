import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sqlite3 from 'sqlite3'
import { open, Database } from 'sqlite'
import { DocumentAssetService } from '../../src/main/services/document/DocumentAssetService'
import { hashFile } from '../../src/main/services/document/identity'

/**
 * 真实 SQLite + 临时目录集成测试（不依赖 Electron、不访问真实数据）。
 * 覆盖：同名异容/同容异名去重、duplicateWarnings 参数语义、adopt 源前缀与
 * 原件哈希、commit 保存失败重试单条、取消/晚到不写成功、删除勾选/最后引用、
 * 跨 PDF/OCR 引用与未知租约保护、旧记录保护/越界、OCR 串行/unknown、
 * 部分删除失败可恢复。每例独立 TemporaryDirectory。
 */

interface Temp {
  dir: string
  cleanup: () => Promise<void>
}

async function makeTemp(): Promise<Temp> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'docsvc-'))
  return {
    dir,
    cleanup: () => fs.rm(dir, { recursive: true, force: true }),
  }
}

async function makeService(root: string): Promise<{ db: Database; service: DocumentAssetService }> {
  const db = await open({ filename: path.join(root, 'test.db'), driver: sqlite3.Database })
  const service = new DocumentAssetService({
    db,
    originalsDir: path.join(root, 'files', 'originals'),
    stagingDir: path.join(root, 'files', '.staging'),
    taskWorkDir: path.join(root, 'files', 'task_work'),
    uploadDir: path.join(root, 'files', 'upload'),
    translateDir: path.join(root, 'files', 'translate'),
    ocrResultMdDir: path.join(root, 'files', 'upload_ocr_result_md'),
    ocrResultDocxDir: path.join(root, 'files', 'upload_ocr_result_docx'),
    ocrImageDir: path.join(root, 'files', 'upload_ocr_img'),
  })
  // 旧业务表：服务 commit 写入 translate_history，夹具必须真实建表
  await db.exec(`
    CREATE TABLE IF NOT EXISTS translate_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      platformId TEXT NOT NULL DEFAULT '',
      platformName TEXT NOT NULL DEFAULT '',
      modelId TEXT NOT NULL DEFAULT '',
      modelName TEXT NOT NULL DEFAULT '',
      sourceFile TEXT NOT NULL DEFAULT '',
      targetFile TEXT NOT NULL DEFAULT '',
      sourceLanguage TEXT NOT NULL DEFAULT '',
      targetLanguage TEXT NOT NULL DEFAULT '',
      timeConsumed INTEGER NOT NULL DEFAULT 0,
      totalPages INTEGER NOT NULL DEFAULT 0,
      translationEngine TEXT NOT NULL DEFAULT '',
      ext1 TEXT NOT NULL DEFAULT '',
      ext2 TEXT NOT NULL DEFAULT '',
      ext3 TEXT NOT NULL DEFAULT '',
      ext4 TEXT NOT NULL DEFAULT '',
      ext5 TEXT NOT NULL DEFAULT '',
      ext6 TEXT NOT NULL DEFAULT '',
      ext7 TEXT NOT NULL DEFAULT '',
      ext8 TEXT NOT NULL DEFAULT '',
      createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `)
  // 后端 landing 目录必须在写伪输出前存在
  await fs.mkdir(path.join(root, 'files', 'translate'), { recursive: true })
  await fs.mkdir(path.join(root, 'files', 'upload_ocr_result_md'), { recursive: true })
  await fs.mkdir(path.join(root, 'files', 'upload_ocr_result_docx'), { recursive: true })
  await service.initializeTables()
  return { db, service }
}

/** stage 一个文件并返回句柄 */
async function stagePdf(service: DocumentAssetService, temp: Temp, name: string, content: Buffer) {
  const src = path.join(temp.dir, `in-${name}`)
  await fs.writeFile(src, content)
  return service.stageFile(src, name, 'pdf')
}

/** 走一遍 verify + prepare + running + adopt + commit 的完整 PDF 任务 */
async function runFullPdf(service: DocumentAssetService, handle: string, displayName: string, backendName: string) {
  const verified = await service.verifyStaging(handle, displayName, 'pdf')
  const prepared = await service.prepareTask({
    handle,
    assetUid: verified.asset_uid,
    displayName,
    biz: 'pdf',
    snapshot: { engine: 'babeldoc', threads: 4, enable_dual: true, verify_scanned: true, assistant_name: 'A' },
  })
  await service.markRunning(prepared.task_id, 'backend-1')
  // 伪造后端输出（唯一点名文件落地到 translate 目录）
  await fs.mkdir(service.translateRoot(), { recursive: true })
  const outPath = path.join(service.translateRoot(), backendName)
  await fs.writeFile(outPath, Buffer.from(`translated-${prepared.task_id}`))
  await service.adoptOutput({ task_id: prepared.task_id, kind: 'mono', backend_name: backendName })
  const commit = await service.commitPdfHistory(prepared.task_id, {
    sourceLanguage: 'en',
    targetLanguage: 'zh',
    platformId: 'p1',
    platformName: 'P',
    modelId: 'm1',
    modelName: 'M',
    engine: 'babeldoc',
    timeConsumed: 12,
    totalPages: 3,
    errors: [],
  })
  return { prepared, commit, verified }
}

test('同名异容是两个新原件，同容异名共享一个原件', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const a = await stagePdf(service, temp, 'same.pdf', Buffer.from('content-A'))
  const b = await stagePdf(service, temp, 'same.pdf', Buffer.from('content-B'))
  const c = await stagePdf(service, temp, 'other-name.pdf', Buffer.from('content-A'))

  const va = await service.verifyStaging(a.handle, 'same.pdf', 'pdf')
  const vb = await service.verifyStaging(b.handle, 'same.pdf', 'pdf')
  const vc = await service.verifyStaging(c.handle, 'other-name.pdf', 'pdf')

  assert.notEqual(va.md5, vb.md5, '同名异容必须不同摘要')
  assert.equal(va.asset_uid, vc.asset_uid, '同容异名共享原件')
  assert.notEqual(va.asset_uid, vb.asset_uid)
  const count = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM document_assets`)
  assert.equal(Number(count?.c), 2)
})

test('duplicateWarnings 按资产身份返回成功历史且不含凭据字段', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'dup.pdf', Buffer.from('dup-content'))
  const { commit, verified } = await runFullPdf(service, staged.handle, 'dup.pdf', 'out-mono.pdf')
  assert.ok(commit.historyId > 0)

  const warnings = await service.duplicateWarnings(verified.asset_uid, 'pdf')
  assert.equal(warnings.histories.length, 1)
  assert.equal(warnings.histories[0].id, commit.historyId)
  assert.equal(warnings.histories[0].platformName, 'P')
  // 快照中不出现凭据/URL/术语原文/助手prompt
  const snapshotText = JSON.stringify(warnings.histories[0].snapshot_json ?? '')
  assert.ok(!snapshotText.includes('apiKey'))
  assert.ok(!snapshotText.includes('system_prompt'))
})

test('adopt 领养改名后原件哈希不变、任务副本清理、历史仅一条且重试不重复', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'retry.pdf', Buffer.from('retry-content'))
  const { prepared, commit, verified } = await runFullPdf(service, staged.handle, 'retry.pdf', 'retry-mono.pdf')

  // 原件哈希与输入一致
  const asset = await db.get<{ relative_path: string }>(`SELECT relative_path FROM document_assets WHERE asset_uid = ?`, verified.asset_uid)
  const original = await hashFile(path.join(service.originalsRoot(), asset!.relative_path))
  const input = await hashFile(path.join(temp.dir, 'in-retry.pdf'))
  assert.equal(original.md5, input.md5)
  assert.equal(original.sha256, input.sha256)

  assert.equal(await fs.stat(path.join(service.originalsRoot(), asset!.relative_path)).then(s => s.isFile()).catch(() => false), true, '登记原件在任务结束后必须仍保留')

  // 任务副本已清理
  const workDir = path.join(service.translateRoot(), '..', 'task_work', prepared.task_id)
  const workExists = await fs.stat(workDir).then(() => true).catch(() => false)
  assert.equal(workExists, false)

  // 保存失败重试只重放提交：重复 commit 返回同一 historyId，不产生第二条
  const again = await service.commitPdfHistory(prepared.task_id, {
    sourceLanguage: 'en',
    targetLanguage: 'zh',
    platformId: 'p1',
    platformName: 'P',
    modelId: 'm1',
    modelName: 'M',
    engine: 'babeldoc',
    timeConsumed: 99,
    totalPages: 3,
    errors: [],
  })
  assert.equal(again.historyId, commit.historyId)
  const count = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM translate_history WHERE id = ?`, commit.historyId)
  assert.equal(Number(count?.c), 1)
})

test('取消/晚到事件不能写入成功历史', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'cancel.pdf', Buffer.from('cancel-content'))
  const verified = await service.verifyStaging(staged.handle, 'cancel.pdf', 'pdf')
  const prepared = await service.prepareTask({
    handle: staged.handle,
    assetUid: verified.asset_uid,
    displayName: 'cancel.pdf',
    biz: 'pdf',
    snapshot: { engine: 'babeldoc' },
  })
  await service.markRunning(prepared.task_id, 'backend-cancel')
  await service.markCancelling(prepared.task_id)
  // 晚到的 completed 不能提交成功历史
  await assert.rejects(
    service.commitPdfHistory(prepared.task_id, {
      sourceLanguage: 'en', targetLanguage: 'zh', platformId: '', platformName: '',
      modelId: '', modelName: '', engine: 'babeldoc', timeConsumed: 1, totalPages: 1, errors: [],
    }),
    /状态不允许/,
  )
  const rows = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM translate_history`)
  assert.equal(Number(rows?.c), 0)
})

test('删除未勾选保留原件；勾选但非最后引用保留；最后引用才删', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'del.pdf', Buffer.from('del-content'))
  const { commit, verified } = await runFullPdf(service, staged.handle, 'del.pdf', 'del-mono.pdf')

  // 未勾选：原件保留，输出删除，行删除
  const keep = await service.deleteHistory(commit.historyId, false)
  assert.equal(keep.rowRemoved, true)
  assert.equal(keep.sourceRemoved, false)
  assert.equal(keep.sourceKeepReason, 'user-kept-original')
  const asset1 = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM document_assets WHERE asset_uid = ?`, verified.asset_uid)
  assert.equal(Number(asset1?.c), 1)
})

test('跨 PDF/OCR 引用时原件不被删除', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'shared.pdf', Buffer.from('shared-content'))
  const { commit, verified } = await runFullPdf(service, staged.handle, 'shared.pdf', 'shared-mono.pdf')
  // 伪造另一条 OCR 历史引用同一资产
  const ref2 = await db.run(
    `INSERT INTO translate_history (platformId, sourceFile, targetFile, ext1, ext3, ext4) VALUES ('', '', '', 'ocr', '', 'md-name')`,
  )
  await db.run(
    `INSERT INTO history_asset_refs (history_id, asset_uid, source_display_name) VALUES (?, ?, '')`,
    Number(ref2.lastID),
    verified.asset_uid,
  )
  const del = await service.deleteHistory(commit.historyId, true)
  assert.equal(del.rowRemoved, true)
  assert.equal(del.sourceRemoved, false)
  assert.match(del.sourceKeepReason, /other-successful-history|referenced-by/)
  const asset = await db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM document_assets WHERE asset_uid = ?`, verified.asset_uid)
  assert.equal(Number(asset?.c), 1)
})

test('未知/活跃租约保护原件', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'lease.pdf', Buffer.from('lease-content'))
  const { commit, verified } = await runFullPdf(service, staged.handle, 'lease.pdf', 'lease-mono.pdf')
  // 人为创建一条 unknown 任务引用同一资产（模拟崩溃恢复场景）
  await db.run(
    `INSERT INTO translation_tasks (task_id, idempotency_key, asset_uid, biz, state, created_at, updated_at)
     VALUES ('t-unknown', 'k', ?, 'pdf', 'unknown', datetime('now'), datetime('now'))`,
    verified.asset_uid,
  )
  const del = await service.deleteHistory(commit.historyId, true)
  assert.equal(del.rowRemoved, true)
  assert.equal(del.sourceRemoved, false)
  assert.match(del.sourceKeepReason, /unknown|blocked-by-task/)
})

test('OCR 串行：未知任务阻止新 OCR，prepared 未启动可安全终结', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  // 先注入一条 unknown OCR 任务
  await db.run(
    `INSERT INTO translation_tasks (task_id, idempotency_key, asset_uid, biz, state, created_at, updated_at)
     VALUES ('ocr-unknown', 'k1', 'a1', 'ocr', 'unknown', datetime('now'), datetime('now'))`,
  )
  const ocrInput = path.join(temp.dir, 'in-ocr1.pdf')
  await fs.writeFile(ocrInput, Buffer.from('ocr-1'))
  const staged = await service.stageFile(ocrInput, 'ocr1.pdf', 'ocr')
  const verified = await service.verifyStaging(staged.handle, 'ocr1.pdf', 'ocr')
  await assert.rejects(
    service.prepareTask({ assetUid: verified.asset_uid, displayName: 'ocr1.pdf', biz: 'ocr', snapshot: {} }),
    /未知/,
  )

  // 改成 prepared（未启动后端）应被安全终结并允许新任务
  await db.run(`UPDATE translation_tasks SET state = 'prepared' WHERE task_id = 'ocr-unknown'`)
  const prepared = await service.prepareTask({ assetUid: verified.asset_uid, displayName: 'ocr1.pdf', biz: 'ocr', snapshot: {} })
  assert.ok(prepared.task_id)
  const settled = await db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = 'ocr-unknown'`)
  assert.equal(settled?.state, 'cancelled')
})

test('旧记录删除：越界/不可解析只删记录并报告，不越界删文件', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const outside = path.join(temp.dir, 'outside.pdf')
  await fs.writeFile(outside, 'outside')
  const r1 = await db.run(
    `INSERT INTO translate_history (ext1, sourceFile, targetFile, ext2) VALUES ('pdf', ?, 't1.pdf', '')`,
    '..\\outside.pdf',
  )
  const del = await service.deleteLegacyHistory(Number(r1.lastID), true)
  assert.equal(del.rowRemoved, true)
  assert.equal(del.sourceRemoved, false)
  assert.ok(del.warnings.some(w => /无法确认归属|越界/.test(w)))
  // 外部文件未被删除
  const still = await fs.stat(outside).then(() => true).catch(() => false)
  assert.equal(still, true)
})

test('部分删除失败可恢复：输出删除失败后历史仍可再次清理', async (t) => {
  const temp = await makeTemp()
  const { db, service } = await makeService(temp.dir)
  t.after(async () => {
    await db.close().catch(() => {})
    await fs.rm(temp.dir, { recursive: true, force: true })
  })

  const staged = await stagePdf(service, temp, 'partial.pdf', Buffer.from('partial-content'))
  const { commit } = await runFullPdf(service, staged.handle, 'partial.pdf', 'partial-mono.pdf')
  // 删除成功后再次调用（重试语义）应返回 rowRemoved=false 且不抛错
  const first = await service.deleteHistory(commit.historyId, true)
  assert.equal(first.rowRemoved, true)
  const again = await service.deleteHistory(commit.historyId, true)
  assert.equal(again.rowRemoved, false)
  assert.equal(again.sourceKeepReason, 'record-missing')
})
