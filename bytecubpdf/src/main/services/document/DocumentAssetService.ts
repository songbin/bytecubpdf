/**
 * Main-process owner of document assets, per-task work copies, history
 * commits and safe deletion. All file lifecycle decisions run here; the
 * renderer never receives arbitrary unlink/read power for document flows.
 */

import fs from 'fs/promises'
import path from 'path'
import crypto from 'crypto'
import type { Database } from 'sqlite'
import { inTransaction, createMutationQueue } from './transaction'
import { copyFileHashed, hashFile, isSafeRelativeSegment, sanitizeBaseName, type FileDigest, type MediaKind } from './identity'
import { canReleaseByUserConfirmation, canTransition, recoverTaskState, type TaskState } from './taskState'
import { decideOriginalRemoval, decideLegacyFileRemoval, parseLegacySourceName } from './referencePolicy'
import { sanitizeSnapshot } from './settingsSnapshot'
import { removeFileWithinTrustedRoots, resolveWithinTrustedRoots } from './FileSystem'
import type { Biz } from '@/shared/bizTypes'

export const MAX_INPUT_BYTES = 512 * 1024 * 1024
export type { Biz } from '@/shared/bizTypes'

export interface AssetRow {
  asset_uid: string
  md5: string
  byte_size: number
  sha256: string
  media_kind: string
  extension: string
  display_name: string
  relative_path: string
  state: string
  created_at: string
}

export interface TaskOutputRow {
  task_id: string
  kind: string
  relative_path: string
  backend_name: string
}

export interface HistoryDuplicatesRow {
  id: number
  biz: string
  platformName: string
  modelName: string
  sourceLanguage: string
  targetLanguage: string
  translationEngine: string
  totalPages: number
  createdAt: string
  snapshot_json: string
  /** Read-only previews that currently resolve to a real output file. */
  preview_kinds: Array<'mono' | 'dual'>
}

export interface DuplicateWarning {
  asset_uid: string
  histories: HistoryDuplicatesRow[]
}

export interface PreparedTask {
  task_id: string
  biz: Biz
  asset_uid: string
  backend_path: string
  display_name: string
}

export interface AdoptInput {
  task_id: string
  kind: 'mono' | 'dual' | 'md' | 'docx' | 'readzip'
  backend_name: string
}

export interface PdfHistoryInput {
  sourceLanguage: string
  targetLanguage: string
  platformId: string
  platformName: string
  modelId: string
  modelName: string
  engine: string
  timeConsumed: number
  totalPages: number
  errors: readonly string[]
}

export interface OcrHistoryInput {
  platformId: string
  platformName: string
  modelId: string
  modelName: string
  timeConsumed: number
  totalPages: number
  fileType: string
}

export interface ReadHistoryInput {
  parseServiceName: string
  parseModelName: string
  timeConsumed: number
  totalPages: number
  errors: readonly string[]
}

export interface ReadProgressRow {
  history_id: number
  goal: string
  progress_step: number
  progress_detail: string
  reading_card: string
  updated_at: string
}

export interface ReadHistoryListItem {
  id: number
  sourceFile: string
  totalPages: number
  timeConsumed: number
  createdAt: string
  platformName: string
  modelName: string
  targetFile: string
  goal: string
  progress_step: number
  readUpdatedAt: string
}

export interface NewHistoryCommit {
  historyId: number
  business: Biz
  outputPaths: Array<{ kind: string; relative_path: string }>
  sourceAssetPath: string | null
}

export interface ReadResult {
  path: string | null
  displayName: string
  missing: boolean
}

export interface DeleteResult {
  rowRemoved: boolean
  outputsRemoved: number
  outputsFailed: number
  sourceRemoved: boolean
  sourceKeepReason: string
  retryable: boolean
  warnings: string[]
}

export interface LegacyDeleteResult {
  rowRemoved: boolean
  outputsRemoved: number
  outputsFailed: number
  sourceRemoved: boolean
  sourceKeepReason: string
  retryable: boolean
  warnings: string[]
}

export interface ServiceOptions {
  db: Database
  originalsDir: string
  stagingDir: string
  taskWorkDir: string
  uploadDir: string
  translateDir: string
  ocrResultMdDir: string
  ocrResultDocxDir: string
  ocrImageDir: string
  readResultDir: string
}

function now(): string {
  return new Date().toISOString()
}

export class DocumentAssetService {
  private readonly opts: ServiceOptions
  private readonly db: Database
  private enqueue = createMutationQueue()
  private deletionConflict = ''

  constructor(opts: ServiceOptions) {
    this.opts = opts
    this.db = opts.db
  }

  async initializeTables(): Promise<void> {
    await this.db.exec(`
      CREATE TABLE IF NOT EXISTS document_assets (
        asset_uid TEXT PRIMARY KEY,
        md5 TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        media_kind TEXT NOT NULL DEFAULT 'unknown',
        extension TEXT NOT NULL DEFAULT '',
        display_name TEXT NOT NULL DEFAULT '',
        relative_path TEXT NOT NULL,
        state TEXT NOT NULL DEFAULT 'ready',
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_document_assets_md5 ON document_assets(md5);
      CREATE TABLE IF NOT EXISTS history_asset_refs (
        history_id INTEGER PRIMARY KEY,
        asset_uid TEXT NOT NULL,
        source_display_name TEXT NOT NULL DEFAULT ''
      );
      CREATE TABLE IF NOT EXISTS translation_tasks (
        task_id TEXT PRIMARY KEY,
        idempotency_key TEXT NOT NULL,
        asset_uid TEXT NOT NULL,
        biz TEXT NOT NULL,
        state TEXT NOT NULL,
        backend_task_id TEXT NOT NULL DEFAULT '',
        backend_started INTEGER NOT NULL DEFAULT 0,
        input_relative_path TEXT NOT NULL DEFAULT '',
        output_prefix TEXT NOT NULL DEFAULT '',
        snapshot_json TEXT NOT NULL DEFAULT '',
        completion_json TEXT NOT NULL DEFAULT '',
        history_id INTEGER NOT NULL DEFAULT 0,
        last_error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_translation_tasks_state ON translation_tasks(state);
      CREATE TABLE IF NOT EXISTS task_outputs (
        task_id TEXT NOT NULL,
        kind TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        backend_name TEXT NOT NULL DEFAULT '',
        PRIMARY KEY (task_id, kind)
      );
      CREATE TABLE IF NOT EXISTS history_deletions (
        operation_id TEXT PRIMARY KEY,
        history_id INTEGER NOT NULL,
        asset_uid TEXT NOT NULL DEFAULT '',
        source_root_kind TEXT NOT NULL DEFAULT '',
        source_relative_path TEXT NOT NULL DEFAULT '',
        remove_source INTEGER NOT NULL DEFAULT 0,
        state TEXT NOT NULL DEFAULT 'pending',
        last_error TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS task_release_audits (
        release_id TEXT PRIMARY KEY,
        task_id TEXT NOT NULL,
        previous_state TEXT NOT NULL,
        action TEXT NOT NULL,
        released_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_task_release_audits_task ON task_release_audits(task_id);
      CREATE TABLE IF NOT EXISTS read_progress (
        history_id INTEGER PRIMARY KEY,
        goal TEXT NOT NULL DEFAULT '',
        progress_step INTEGER NOT NULL DEFAULT 1,
        progress_detail TEXT NOT NULL DEFAULT '',
        reading_card TEXT NOT NULL DEFAULT '',
        updated_at TEXT NOT NULL
      );
    `)
  }

  // ============================ staging ============================

  async stageFile(sourcePath: string, displayName: string, biz: Biz, maxBytes: number = MAX_INPUT_BYTES): Promise<{ handle: string; md5: string; size: number }> {
    return this.enqueue('stageFile', async () => {
      const limit = Number.isSafeInteger(maxBytes) && maxBytes > 0 ? maxBytes : MAX_INPUT_BYTES
      const stat = await fs.stat(sourcePath)
      if (!stat.isFile()) throw new Error('外部文件无效或不是普通文件')
      if (stat.size > limit) throw new Error(`输入文件超过 ${Math.round(limit / (1024 * 1024))} MiB 上限，请拆分或压缩后重试`)
      const ext = path.extname(sanitizeBaseName(displayName)).toLowerCase()
      const allowed = biz === 'ocr' ? ['.pdf', '.png', '.jpg', '.jpeg'] : ['.pdf']
      if (!allowed.includes(ext)) throw new Error(biz === 'ocr' ? '仅支持 PDF、JPG、JPEG 或 PNG 文件' : '仅支持 PDF 文件')
      await fs.mkdir(this.opts.stagingDir, { recursive: true })
      const handle = crypto.randomBytes(12).toString('hex')
      const file = path.join(this.opts.stagingDir, `${handle}${ext}`)
      let digest: FileDigest
      try {
        // 单遍复制+大小上限+MD5/SHA-256：副本与摘要严格同源，不修改或删除用户选中文件。
        digest = await copyFileHashed(sourcePath, file, limit)
        const json = path.join(this.opts.stagingDir, `${handle}.json`)
        await fs.writeFile(json, JSON.stringify({
          version: 1, handle, biz, md5: digest.md5, sha256: digest.sha256, byteSize: digest.byteSize,
          displayName: sanitizeBaseName(displayName), stagedAt: now(),
        }), { encoding: 'utf8', flag: 'wx' })
      } catch (error) {
        await fs.rm(file, { force: true }).catch(() => undefined)
        throw error
      }
      return { handle, md5: digest.md5, size: digest.byteSize }
    })
  }

  /** A registered original may be re-prepared only from validated bytes, never from a swapped staging path. */
  private async readStagingMeta(handle: string, strictFormat: boolean = true): Promise<{ file: string; meta: any }> {
    if (!/^[a-f0-9]{24}$/.test(handle)) throw new Error('无效的暂存句柄')
    const json = path.join(this.opts.stagingDir, `${handle}.json`)
    const raw = await fs.readFile(json, 'utf8')
    const meta = JSON.parse(raw)
    if (!meta || meta.handle !== handle || typeof meta.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(meta.sha256) || typeof meta.md5 !== 'string' || !/^[a-f0-9]{32}$/.test(meta.md5) || !Number.isSafeInteger(meta.byteSize) || meta.byteSize < 0 || !['pdf', 'ocr', 'read'].includes(meta.biz)) {
      throw new Error('暂存信息无效，请重新选择文件')
    }
    const ext = path.extname(String(meta.displayName ?? '')).toLowerCase()
    const validExtensions = meta.biz === 'ocr' ? ['.pdf', '.png', '.jpg', '.jpeg'] : ['.pdf']
    if (strictFormat && !validExtensions.includes(ext)) throw new Error('暂存文件的格式无效，请重新选择文件')
    const file = path.join(this.opts.stagingDir, `${handle}${ext}`)
    const checked = await this.readTaskOutput(this.opts.stagingDir, `${handle}${ext}`)
    if (!checked.path) throw new Error('暂存文件缺失，请重新选择文件')
    return { file: checked.path, meta }
  }

  private async discardStagingMeta(handle: string): Promise<void> {
    if (!/^[a-f0-9]{24}$/.test(handle)) return
    try {
      const staged = await this.readStagingMeta(handle, false)
      const extension = path.extname(staged.file)
      const removal = await removeFileWithinTrustedRoots(path.join(this.opts.stagingDir, `${handle}${extension}`), [this.opts.stagingDir])
      // Only forget the handle after its file is gone (or already missing), never leak an unowned selection or touch canonical.
      if (!removal.removed && removal.reason !== 'missing') return
      await fs.rm(path.join(this.opts.stagingDir, `${handle}.json`), { force: true }).catch(() => undefined)
    } catch { /* 已回收或无效句柄：不触及其它文件 */ }
  }

  // ============================ assets ============================

  private async ensureAssetFromPath(absPath: string, displayName: string, mediaKind: MediaKind, digest: FileDigest): Promise<AssetRow> {
    const existing = await this.db.get<AssetRow>(
      `SELECT * FROM document_assets WHERE md5 = ? AND byte_size = ? AND sha256 = ?`,
      digest.md5,
      digest.byteSize,
      digest.sha256,
    )
    if (existing) {
      // 快路径：已登记副本在场且指纹一致 → 直接复用
      if (!isSafeRelativeSegment(existing.relative_path)) throw new Error('原件登记路径无效，请显式恢复')
      const file = path.join(this.opts.originalsDir, existing.relative_path)
      const present = await this.readTaskOutput(this.opts.originalsDir, existing.relative_path)
      if (present.path) {
        const presentDigest = await hashFile(present.path).catch(() => null)
        if (presentDigest && presentDigest.md5 === digest.md5 && presentDigest.sha256 === digest.sha256 && presentDigest.byteSize === digest.byteSize) {
          return existing
        }
        // 在场但损坏：保守报告，不自动假装 ready 覆盖，也不留下多份 suffix 副本
        throw new Error('应用内原件与登记指纹不一致（可能损坏），请显式恢复后重试')
      }
      // Missing originals are never re-created by staging another upload: that could race an in-progress cleanup.
      // Explicit restore requires the same content and never overwrites an unverified object.
      throw new Error('登记原件缺失，请通过显式恢复入口还原后再继续')
    }

    await fs.mkdir(this.opts.originalsDir, { recursive: true })
    const sanitized = sanitizeBaseName(displayName)
    const ext = path.extname(sanitized).toLowerCase()
    const relative = `${digest.md5}${ext}`
    const target = path.join(this.opts.originalsDir, relative)
    // 原件目录仅以受控相对名落盘；已存在且字节相同的登记/中断清理文件可安全复用，其它对象一律拒绝。
    if (await fs.lstat(target).then(() => true).catch(() => false)) {
      const verifiedExisting = await this.readTaskOutput(this.opts.originalsDir, relative)
      const existingDigest = verifiedExisting.path ? await hashFile(verifiedExisting.path).catch(() => null) : null
      if (!existingDigest || existingDigest.md5 !== digest.md5 || existingDigest.sha256 !== digest.sha256 || existingDigest.byteSize !== digest.byteSize) {
        throw new Error('原件目录存在同名冲突副本，拒绝覆盖，请通过显式恢复处理')
      }
    } else {
      await this.copyNewAsset(absPath, target, digest)
    }
    const assetUid = crypto.randomUUID()
    const row: AssetRow = {
      asset_uid: assetUid,
      md5: digest.md5,
      byte_size: digest.byteSize,
      sha256: digest.sha256,
      media_kind: mediaKind,
      extension: ext,
      display_name: sanitized,
      relative_path: relative,
      state: 'ready',
      created_at: now(),
    }
    await this.db.run(
      `INSERT INTO document_assets (asset_uid, md5, byte_size, sha256, media_kind, extension, display_name, relative_path, state, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      row.asset_uid,
      row.md5,
      row.byte_size,
      row.sha256,
      row.media_kind,
      row.extension,
      row.display_name,
      row.relative_path,
      row.state,
      row.created_at,
    )
    return row
  }

  /** Stage + fresh hash + no-overwrite link. A failure leaves no partial final original. */
  private async copyNewAsset(absPath: string, target: string, expected: FileDigest): Promise<void> {
    if (!isSafeRelativeSegment(path.basename(target))) throw new Error('原件名称无效')
    const staging = path.join(this.opts.originalsDir, `.asset-${crypto.randomUUID()}.tmp`)
    try {
      const copied = await copyFileHashed(absPath, staging, MAX_INPUT_BYTES)
      if (copied.md5 !== expected.md5 || copied.sha256 !== expected.sha256 || copied.byteSize !== expected.byteSize) {
        throw new Error('原件复制期间内容发生变化，请重新选择文件')
      }
      await fs.link(staging, target).catch(async (error: NodeJS.ErrnoException) => {
        if (error.code !== 'EPERM' && error.code !== 'ENOSYS' && error.code !== 'EOPNOTSUPP') throw error
        await fs.copyFile(staging, target, fs.constants.COPYFILE_EXCL)
      })
    } finally {
      await fs.rm(staging, { force: true }).catch(() => undefined)
    }
  }

  async verifyStaging(handle: string, displayName: string, biz: Biz): Promise<{ asset_uid: string; md5: string; byteSize: number }> {
    return this.enqueue('verifyStaging', async () => {
      const { file, meta } = await this.readStagingMeta(handle)
      const digest = await hashFile(file)
      if (digest.md5 !== String(meta.md5) || digest.sha256 !== meta.sha256 || digest.byteSize !== Number(meta.byteSize)) {
        throw new Error('文件校验失败，请重新选择文件')
      }
      if (meta.biz !== biz) throw new Error('暂存文件用途与当前操作不匹配')
      if (biz !== 'ocr' && path.extname(file).toLowerCase() !== '.pdf') throw new Error('PDF任务仅支持 .pdf 暂存文件')
      const kind: MediaKind = biz === 'ocr' ? 'unknown' : 'pdf'
      const asset = await this.ensureAssetFromPath(file, displayName || meta.displayName, kind, digest)
      // 暂存件保留到 prepareTask 成功后再清理：用户取消提醒/预检失败后可重试，
      // 不产生孤儿暂存也不阻塞二次翻译。
      return { asset_uid: asset.asset_uid, md5: asset.md5, byteSize: asset.byte_size }
    })
  }

  /**
   * After a normal verify fails, inspect only the app-owned staging copy to tell the UI whether
   * identical bytes can explicitly restore a missing or damaged registered original. No write here.
   */
  async restoreCandidate(handle: string, biz: Biz): Promise<{ restoreRequired: boolean; asset_uid?: string; display_name?: string; reason?: 'missing' | 'fingerprint-mismatch' | 'unavailable' }> {
    return this.enqueue('restoreCandidate', async () => {
      const staged = await this.readStagingMeta(handle)
      if (staged.meta.biz !== biz) return { restoreRequired: false }
      const digest = await hashFile(staged.file)
      if (digest.md5 !== staged.meta.md5 || digest.sha256 !== staged.meta.sha256 || digest.byteSize !== Number(staged.meta.byteSize)) return { restoreRequired: false }
      const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE md5 = ? AND byte_size = ? AND sha256 = ?`, digest.md5, digest.byteSize, digest.sha256)
      if (!asset || !isSafeRelativeSegment(asset.relative_path)) return { restoreRequired: false }
      const deleting = await this.db.get<{ id: string }>(
        `SELECT operation_id AS id FROM history_deletions WHERE asset_uid = ? AND state IN ('pending','blocked') AND remove_source = 1 LIMIT 1`,
        asset.asset_uid,
      )
      const liveTasks = await this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM translation_tasks WHERE asset_uid = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`, asset.asset_uid)
      if (deleting || Number(liveTasks?.c ?? 0) > 0) return { restoreRequired: false, asset_uid: asset.asset_uid, display_name: asset.display_name, reason: 'unavailable' }
      const checked = await this.readTaskOutput(this.opts.originalsDir, asset.relative_path)
      if (!checked.path) {
        // Directory/symlink at the registered location is not automatically removed by restore.
        if (await fs.lstat(path.join(this.opts.originalsDir, asset.relative_path)).then(() => true).catch(() => false)) return { restoreRequired: false }
        return { restoreRequired: true, asset_uid: asset.asset_uid, display_name: asset.display_name, reason: 'missing' }
      }
      const current = await hashFile(checked.path).catch(() => null)
      if (current && current.md5 === asset.md5 && current.sha256 === asset.sha256 && current.byteSize === asset.byte_size) return { restoreRequired: false }
      return { restoreRequired: true, asset_uid: asset.asset_uid, display_name: asset.display_name, reason: 'fingerprint-mismatch' }
    })
  }

  /** Restore a registered original from the app's own verified staged copy; damaged app copies are quarantined, not destroyed. */
  async restoreOriginal(assetUid: string, trustedStage: { handle: string; biz: Biz }): Promise<AssetRow> {
    return this.enqueue('restoreOriginal', async () => {
      const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, assetUid)
      if (!asset) throw new Error('原件记录不存在')
      if (!isSafeRelativeSegment(asset.relative_path)) throw new Error('原件登记路径无效')
      const liveTasks = await this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM translation_tasks WHERE asset_uid = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`, assetUid)
      if (Number(liveTasks?.c ?? 0) > 0) throw new Error('该原件仍被进行中或未确认的任务使用，请先确认任务结束，再恢复原件')
      const deleting = await this.db.get<{ id: string }>(
        `SELECT operation_id AS id FROM history_deletions WHERE asset_uid = ? AND state IN ('pending','blocked') AND remove_source = 1 LIMIT 1`,
        asset.asset_uid,
      )
      if (deleting) throw new Error('该原件仍有未完成的清理操作，请先到历史中确认清理结果后再恢复')
      // Only a main-process staged copy can supply restore bytes; accept no renderer-supplied paths.
      const staged = await this.readStagingMeta(trustedStage.handle)
      const metadata = staged.meta
      if (!metadata || !Number.isSafeInteger(metadata.byteSize) || metadata.byteSize < 0 || metadata.biz !== trustedStage.biz || typeof metadata.sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(metadata.sha256)) throw new Error('恢复来源不是当前应用受控的暂存副本')
      const file = staged.file
      const digest = await hashFile(file)
      if (digest.md5 !== String(metadata.md5) || digest.byteSize !== Number(metadata.byteSize) || digest.sha256 !== metadata.sha256) throw new Error('暂存副本指纹不一致')
      if (digest.md5 !== asset.md5 || digest.byteSize !== asset.byte_size || digest.sha256 !== asset.sha256) {
        throw new Error('所选文件与原件的指纹不一致，无法恢复')
      }
      const target = path.join(this.opts.originalsDir, asset.relative_path)
      const targetInfo = await this.readTaskOutput(this.opts.originalsDir, asset.relative_path)
      let damagedToQuarantine: string | null = null
      if (targetInfo.path) {
        const presentDigest = await hashFile(targetInfo.path).catch(() => null)
        if (!presentDigest || presentDigest.md5 !== asset.md5 || presentDigest.sha256 !== asset.sha256 || presentDigest.byteSize !== asset.byte_size) {
          damagedToQuarantine = targetInfo.path
        } else {
          await this.db.run(`UPDATE document_assets SET state = 'ready' WHERE asset_uid = ?`, asset.asset_uid)
          await this.discardStagingMeta(trustedStage.handle)
          return { ...asset, state: 'ready' }
        }
      } else if (await fs.lstat(target).then(() => true).catch(() => false)) {
        throw new Error('原件恢复位置被不可信对象占用，拒绝覆盖')
      }
      await fs.mkdir(this.opts.originalsDir, { recursive: true })
      const temp = path.join(this.opts.originalsDir, `.restore-${crypto.randomUUID()}.tmp`)
      let quarantined: string | null = null
      try {
        // Verify a fresh temporary copy while the existing damaged copy is still untouched. Fallback copies from this verified temp.
        const copied = await copyFileHashed(file, temp)
        if (copied.md5 !== asset.md5 || copied.sha256 !== asset.sha256 || copied.byteSize !== asset.byte_size) throw new Error('恢复副本与原件指纹不一致')
        if (damagedToQuarantine) {
          const quarantineDir = path.join(this.opts.originalsDir, '.quarantine')
          await fs.mkdir(quarantineDir, { recursive: true })
          const backup = path.join(quarantineDir, `${asset.relative_path}.${crypto.randomUUID()}.bak`)
          await fs.rename(damagedToQuarantine, backup)
          quarantined = backup
          console.warn('原件损坏副本已隔离保留:', backup)
        }
        try {
          await fs.link(temp, target).catch(async (error: NodeJS.ErrnoException) => {
            // FAT 等文件系统不支持硬链接时排他复制；同刻出现的目标绝不覆盖。
            if (error.code !== 'EPERM' && error.code !== 'ENOSYS' && error.code !== 'EOPNOTSUPP') throw error
            await fs.copyFile(temp, target, fs.constants.COPYFILE_EXCL)
          })
        } catch (error) {
          if (quarantined && !(await fs.lstat(target).then(() => true).catch(() => false))) await fs.rename(quarantined, target).catch(() => undefined)
          throw error
        }
      } finally {
        await fs.rm(temp, { force: true }).catch(() => undefined)
      }
      await this.db.run(`UPDATE document_assets SET state = 'ready' WHERE asset_uid = ?`, asset.asset_uid)
      await this.discardStagingMeta(trustedStage.handle)
      return { ...asset, state: 'ready' }
    })
  }

  async originalInfo(assetUid: string): Promise<{ missing: boolean; absolutePath: string; displayName: string }> {
    const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, assetUid)
    if (!asset) return { missing: true, absolutePath: '', displayName: '' }
    const absolutePath = path.join(this.opts.originalsDir, asset.relative_path)
    const missing = !(await fs.stat(absolutePath).then(s => s.isFile()).catch(() => false))
    return { missing, absolutePath, displayName: asset.display_name }
  }

  // 供 IPC 侧做返回前有界校验的受信根目录
  originalsRoot(): string { return this.opts.originalsDir }
  stagingRoot(): string { return this.opts.stagingDir }
  translateRoot(): string { return this.opts.translateDir }
  uploadRoot(): string { return this.opts.uploadDir }
  ocrMdRoot(): string { return this.opts.ocrResultMdDir }
  ocrDocxRoot(): string { return this.opts.ocrResultDocxDir }
  ocrImageRoot(): string { return this.opts.ocrImageDir }
  readRoot(): string { return this.opts.readResultDir }

  /** 精读解析编排用的受控任务输入路径：只认本任务工作副本，不接受渲染层路径。 */
  async readTaskInputPath(taskId: string): Promise<string> {
    if (!/^[0-9a-f-]{36}$/.test(taskId)) throw new Error('任务标识无效')
    const row = await this.db.get<{ biz: string; state: string; input_relative_path: string }>(
      `SELECT biz, state, input_relative_path FROM translation_tasks WHERE task_id = ?`,
      taskId,
    )
    if (!row) throw new Error('任务不存在')
    if (row.biz !== 'read') throw new Error('任务不属于精读业务')
    if (row.state !== 'prepared' && row.state !== 'running') throw new Error(`任务状态不允许启动解析（当前 ${row.state}）`)
    if (!isSafeRelativeSegment(row.input_relative_path.split(/[\\/]/).pop() ?? '')) throw new Error('任务输入路径无效')
    const inputAbs = path.join(this.opts.taskWorkDir, taskId, row.input_relative_path)
    const checked = await this.readTaskOutput(path.dirname(inputAbs), path.basename(inputAbs))
    if (!checked.path) throw new Error('任务输入副本缺失，请重新发起解析')
    return checked.path
  }

  async translateBizOf(historyId: number): Promise<Biz | null> {
    if (!Number.isSafeInteger(historyId) || historyId <= 0) return null
    const row = await this.db.get<{ ext1: string }>(`SELECT ext1 FROM translate_history WHERE id = ?`, historyId)
    if (!row) return null
    return row.ext1 === 'ocr' ? 'ocr' : row.ext1 === 'read' ? 'read' : 'pdf'
  }

  /** 解析记录（Tab 2）：read 业务的任务级历史（含失败/取消），按任务状态+时间倒序。 */
  async listReadParseTasks(limit: number = 100): Promise<Array<{
    taskId: string
    displayName: string
    state: string
    historyId: number
    updatedAt: string
    lastError: string
  }>> {
    const safeLimit = Math.min(200, Math.max(1, Math.floor(Number(limit) || 100)))
    return this.db.all<Array<{
      taskId: string
      displayName: string
      state: string
      historyId: number
      updatedAt: string
      lastError: string
    }>>(
      `SELECT t.task_id AS taskId,
              COALESCE(a.display_name, t.input_relative_path) AS displayName,
              t.state,
              t.history_id AS historyId,
              t.updated_at AS updatedAt,
              t.last_error AS lastError
       FROM translation_tasks t
       LEFT JOIN document_assets a ON a.asset_uid = t.asset_uid
       WHERE t.biz = 'read'
       ORDER BY t.updated_at DESC
       LIMIT ?`,
      safeLimit,
    )
  }

  /** 精读工作台/列表的主记录视图：translate_history(read) 左联 read_progress。 */
  async listReadHistories(page: number, pageSize: number): Promise<{ rows: ReadHistoryListItem[]; total: number }> {
    const safePage = Math.max(1, Math.floor(Number(page) || 1))
    const safeSize = Math.min(100, Math.max(1, Math.floor(Number(pageSize) || 20)))
    const totalRow = await this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM translate_history WHERE ext1 = 'read'`)
    const rows = await this.db.all<ReadHistoryListItem[]>(
      `SELECT th.id, th.sourceFile, th.totalPages, th.timeConsumed, th.createdAt,
              th.platformName, th.modelName, th.targetFile,
              COALESCE(rp.goal, '') AS goal, COALESCE(rp.progress_step, 1) AS progress_step,
              COALESCE(rp.updated_at, th.createdAt) AS readUpdatedAt
       FROM translate_history th
       LEFT JOIN read_progress rp ON rp.history_id = th.id
       WHERE th.ext1 = 'read'
       ORDER BY COALESCE(rp.updated_at, th.createdAt) DESC, th.id DESC
       LIMIT ? OFFSET ?`,
      safeSize,
      (safePage - 1) * safeSize,
    )
    return { rows, total: Number(totalRow?.c ?? 0) }
  }

  async readHistoryMeta(historyId: number): Promise<{ displayName: string; totalPages: number; createdAt: string; parseServiceName: string; parseModelName: string } | null> {
    if (!Number.isSafeInteger(historyId) || historyId <= 0) return null
    const row = await this.db.get<{ sourceFile: string; totalPages: number; createdAt: string; platformName: string; modelName: string }>(
      `SELECT sourceFile, totalPages, createdAt, platformName, modelName FROM translate_history WHERE id = ? AND ext1 = 'read'`,
      historyId,
    )
    if (!row) return null
    return {
      displayName: row.sourceFile,
      totalPages: Number(row.totalPages ?? 0),
      createdAt: row.createdAt,
      parseServiceName: row.platformName,
      parseModelName: row.modelName,
    }
  }

  // ============================ tasks ============================

  private async setTaskState(taskId: string, state: TaskState, error: string = ''): Promise<void> {
    const row = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
    if (!row) throw new Error('任务不存在')
    if (row.state !== state && !canTransition(row.state as TaskState, state)) {
      throw new Error(`任务状态不允许从 ${row.state} 变为 ${state}`)
    }
    await this.db.run(
      `UPDATE translation_tasks SET state = ?, last_error = ?, updated_at = ? WHERE task_id = ?`,
      state,
      error,
      now(),
      taskId,
    )
  }

  private generateIdempotencyKey(assetUid: string, md5: string, biz: Biz, snapshot: unknown): string {
    // Identity must not contain the one-time staging handle: the same prepared task can be resumed after recycling it.
    return crypto
      .createHash('sha256')
      .update(`${biz}|${assetUid}|${md5}|${JSON.stringify(snapshot)}`)
      .digest('hex')
  }

  async prepareTask(input: {
    handle?: string
    assetUid?: string
    displayName: string
    biz: Biz
    snapshot: unknown
  }): Promise<PreparedTask> {
    return this.enqueue('prepareTask', async () => {
      const { handle, assetUid, displayName, biz, snapshot } = input
      const cleanSnapshot = sanitizeSnapshot(biz, snapshot)

      // OCR/精读保守串行：解析服务无可靠取消协议且共用落地目录，存在未确认任务时拒绝新任务。
      // 例外：prepared/preparing 尚未启动后端的旧任务可安全终结并清理，避免死锁。
      if (biz === 'ocr' || biz === 'read') {
        const taskLabel = biz === 'ocr' ? '识别' : '精读解析'
        const unsettled = await this.db.get<{ task_id: string; state: string }>(
          `SELECT task_id, state FROM translation_tasks
           WHERE biz = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')
           ORDER BY created_at DESC LIMIT 1`,
          biz,
        )
        if (unsettled) {
          if (unsettled.state === 'prepared' || unsettled.state === 'preparing') {
            await this.setTaskState(unsettled.task_id, 'cancelled', 'superseded-before-start')
            await this.cleanupTaskWorkDir(unsettled.task_id)
          } else {
            throw new Error(unsettled.state === 'unknown' || unsettled.state === 'cancelling'
              ? `存在状态未知的${taskLabel}任务，请稍后重试`
              : `当前已有${taskLabel}任务正在处理，请等待完成后再试`)
          }
        }
      }

      let asset: AssetRow
      let sourceAbs: string
      let digest: FileDigest
      let meta: any = null
      if (assetUid) {
        const row = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, assetUid)
        if (!row) throw new Error('原件记录不存在，请重新选择文件')
        sourceAbs = path.join(this.opts.originalsDir, row.relative_path)
        if (!isSafeRelativeSegment(row.relative_path)) throw new Error('原件登记路径无效')
        const checked = await this.readTaskOutput(this.opts.originalsDir, row.relative_path)
        if (!checked.path) throw new Error('应用内原件缺失，请重新选择文件')
        digest = await hashFile(checked.path)
        if (digest.md5 !== row.md5 || digest.sha256 !== row.sha256 || digest.byteSize !== row.byte_size) {
          throw new Error('应用内原件与登记指纹不一致，请先恢复或重新选择文件')
        }
        if (row.state !== 'ready') throw new Error('应用内原件当前不可用，请重新选择文件')
        if (handle) {
          // validate staged companion without changing ownership; only the verified staging file is recycled on success.
          const staged = await this.readStagingMeta(handle, false)
          if (staged.meta.md5 !== digest.md5 || staged.meta.sha256 !== digest.sha256 || Number(staged.meta.byteSize) !== digest.byteSize) throw new Error('暂存副本与原件不一致，请重新选择文件')
          if (staged.meta.biz !== biz) throw new Error('暂存文件用途与当前操作不匹配')
        }
        asset = row
        meta = { displayName: displayName || row.display_name }
      } else if (handle) {
        const staged = await this.readStagingMeta(handle)
        sourceAbs = staged.file
        meta = staged.meta
        if (meta.biz !== biz) throw new Error('暂存文件用途与当前操作不匹配')
        if (biz !== 'ocr' && path.extname(sourceAbs).toLowerCase() !== '.pdf') throw new Error('PDF任务仅支持 .pdf 暂存文件')
        digest = await hashFile(sourceAbs)
        if (digest.md5 !== String(meta.md5) || digest.sha256 !== meta.sha256 || digest.byteSize !== Number(meta.byteSize)) throw new Error('文件校验失败，请重新选择文件')
        asset = await this.ensureAssetFromPath(sourceAbs, displayName || meta.displayName, biz === 'ocr' ? 'unknown' : 'pdf', digest)
      } else {
        throw new Error('缺少文件句柄或原件标识')
      }

      const idempotencyKey = this.generateIdempotencyKey(asset.asset_uid, digest.md5, biz, cleanSnapshot)
      // 幂等只约束尚未终结的同一操作；用户确认继续后，已成功/失败/取消的旧任务绝不阻止新版本。
      const existing = await this.db.get<{ task_id: string; state: string }>(
        `SELECT task_id, state FROM translation_tasks
         WHERE idempotency_key = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`,
        idempotencyKey,
      )
      if (existing) {
        if (existing.state === 'prepared') {
          const assetRow = await this.db.get<{ display_name: string; asset_uid: string; input_relative_path: string }>(
            `SELECT t.asset_uid, a.display_name, t.input_relative_path
             FROM translation_tasks t
             JOIN document_assets a ON a.asset_uid = t.asset_uid
             WHERE t.task_id = ?`,
            existing.task_id,
          )
          return {
            task_id: existing.task_id,
            biz,
            asset_uid: assetRow?.asset_uid ?? '',
            backend_path: assetRow
              ? path.join(this.opts.taskWorkDir, existing.task_id, assetRow.input_relative_path)
              : path.join(this.opts.taskWorkDir, existing.task_id, 'input', this.outputStem(existing.task_id, meta?.displayName || displayName)),
            display_name: assetRow?.display_name || sanitizeBaseName(displayName),
          }
        }
        throw new Error('相同文件与设置的任务已在处理中，请稍候')
      }

      const taskId = crypto.randomUUID()
      const inputRelative = path.join('input', this.outputStem(taskId, meta?.displayName || displayName))
      const inputAbs = path.join(this.opts.taskWorkDir, taskId, inputRelative)
      try {
        await fs.mkdir(path.dirname(inputAbs), { recursive: true })
        const workDigest = await copyFileHashed(sourceAbs, inputAbs, MAX_INPUT_BYTES)
        if (workDigest.md5 !== digest.md5 || workDigest.sha256 !== digest.sha256 || workDigest.byteSize !== digest.byteSize) throw new Error('任务副本与原件的指纹不一致，请重试')
        await this.db.run(
          `INSERT INTO translation_tasks
           (task_id, idempotency_key, asset_uid, biz, state, backend_task_id, backend_started,
            input_relative_path, output_prefix, snapshot_json, completion_json, history_id, last_error, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'prepared', '', 0, ?, ?, ?, '', 0, '', ?, ?)`,
          taskId,
          idempotencyKey,
          asset.asset_uid,
          biz,
          inputRelative,
          this.outputStem(taskId, meta?.displayName || displayName),
          JSON.stringify(cleanSnapshot),
          now(),
          now(),
        )
      } catch (error) {
        await this.cleanupTaskWorkDir(taskId)
        throw error
      }
      if (handle) {
        // 成功后回收独立暂存导入副本；已登记原件属于资产库，不能在此删除。
        // 若副本回收失败仍保留任务；留存的句柄无法通过指纹校验或被换选清掉，避免悬空登记。
        await this.discardStagingMeta(handle)
      }
      return { task_id: taskId, biz, asset_uid: asset.asset_uid, backend_path: inputAbs, display_name: asset.display_name }
    })
  }

  private outputStem(taskId: string, displayName: string): string {
    const base = sanitizeBaseName(path.basename(String(displayName ?? '')) || 'doc')
    const ext = this.safeMediaExtension(displayName)
    const stem = ext && base.toLowerCase().endsWith(ext) ? base.slice(0, -ext.length) : base
    // 唯一任务前缀保留扩展名：后端按 .pdf/.png 等区分输入；领养输出同样保留可打开的类型。
    const safeStem = stem.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/, '').slice(0, 36) || 'doc'
    const extSuffix = ext || (path.extname(base).toLowerCase().match(/^\.[a-z0-9]{1,9}$/)?.[0] ?? '')
    return `${taskId}-${safeStem}${extSuffix}`
  }

  private safeMediaExtension(name: string): string {
    const ext = path.extname(String(name ?? '')).toLowerCase()
    if (ext === '.pdf' || ext === '.md') return ext
    if (ext === '.jpg' || ext === '.jpeg') return '.jpg'
    if (ext === '.png' || ext === '.docx') return ext
    return ''
  }

  private async validatedTaskName(taskId: string, kind: string, backendName: string): Promise<string> {
    const ext = kind === 'mono' || kind === 'dual' ? '.pdf' : kind === 'md' ? '.md' : kind === 'docx' ? '.docx' : kind === 'readzip' ? '.zip' : ''
    const taskStem = String(taskId ?? '').toLowerCase().replace(/[^a-z0-9-]/g, '')
    if (!ext || taskStem.length !== 36) throw new Error('任务输出类型无效')
    const lower = String(backendName ?? '').toLowerCase()
    let suffix: string
    if (kind === 'mono' || kind === 'dual') {
      // 两个引擎命名不同，仅供白名单后缀识别；改名只使用受控任务标识，不把用户文件名拼进磁盘路径。
      const rawStem = lower.endsWith('.pdf') ? lower.slice(0, -4) : ''
      const isDual = kind === 'dual' ? /(?:\.dual|[-_]dual)$/.test(rawStem) : !/(?:\.dual|[-_]dual)$/.test(rawStem)
      if (!rawStem || !isDual) throw new Error('后端返回的输出类型或扩展名无效')
      suffix = kind === 'dual' ? '-dual.pdf' : '-mono.pdf'
    } else if (kind === 'md') {
      if (!lower.endsWith('.md')) throw new Error('后端返回的输出类型或扩展名无效')
      suffix = '.md'
    } else if (kind === 'readzip') {
      if (!lower.endsWith('.zip')) throw new Error('后端返回的输出类型或扩展名无效')
      suffix = '.zip'
    } else {
      if (!lower.endsWith('.docx')) throw new Error('后端返回的输出类型或扩展名无效')
      suffix = '.docx'
    }
    return `${taskStem}${suffix}`
  }

  async markRunning(taskId: string, backendTaskId: string): Promise<void> {
    return this.enqueue('markRunning', async () => {
      const row = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!row) return // 任务已清理，幂等忽略
      if (row.state === 'prepared' || row.state === 'preparing') {
        await this.setTaskState(taskId, 'running')
      } else if (row.state !== 'running') {
        // 已取消/已终结的晚到事件不得复活任务
        throw new Error(`任务状态不允许启动（当前 ${row.state}）`)
      }
      await this.db.run(
        `UPDATE translation_tasks SET backend_task_id = ?, backend_started = 1, updated_at = ? WHERE task_id = ?`,
        String(backendTaskId ?? ''),
        now(),
        taskId,
      )
    })
  }

  async markCancelling(taskId: string): Promise<void> {
    return this.enqueue('markCancelling', async () => {
      const row = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!row) return
      if (row.state === 'prepared' || row.state === 'preparing') {
        await this.setTaskState(taskId, 'cancelled')
        await this.cleanupTaskWorkDir(taskId)
        return
      }
      // adopting means outputs are already owned by this task and only local persistence remains.
      // A cancel/stop notification must not discard those outputs or move them into an intermediate state.
      if (row.state === 'running') await this.setTaskState(taskId, 'cancelling')
    })
  }

  async markFailed(taskId: string, error: string): Promise<void> {
    return this.enqueue('markFailed', async () => {
      const current = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!current) return
      // 不支持“取消中又变失败”：cancelling 的结果仍需 unknown/cancelled 的保守保护。
      if (current.state === 'cancelling' || current.state === 'unknown') return
      if (current.state === 'failed') return
      await this.setTaskState(taskId, 'failed', error)
      await this.cleanupTaskWorkDir(taskId)
    })
  }

  async markUnknown(taskId: string, error: string): Promise<void> {
    return this.enqueue('markUnknown', async () => {
      const row = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!row) return
      // 终态、已取消、未知均不因迟到/重复通知改变；已结束的 adopting 保存失败不能自动当 unknown。
      if (row.state === 'unknown' || row.state === 'failed' || row.state === 'cancelled' || row.state === 'succeeded' || row.state === 'prepared' || row.state === 'adopting') return
      await this.setTaskState(taskId, 'unknown', error)
    })
  }

  /**
   * Explicit emergency exit for an uncertain OCR run, only after its owner confirms the backend stopped.
   * Late stream/backend events never call this; it never records a successful result or deletes history/outputs.
   */
  async releaseUnsettledTask(taskId: string, biz: Biz): Promise<{ released: boolean; previousState?: TaskState }> {
    return this.enqueue('releaseUnsettledTask', async () => {
      if (biz !== 'ocr' && biz !== 'pdf' && biz !== 'read') throw new Error('业务类型无效')
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(taskId)) throw new Error('任务标识无效')
      const row = await this.db.get<{ biz: string; state: string; history_id: number }>(`SELECT biz, state, history_id FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!row) throw new Error('任务不存在')
      if (row.biz !== biz) throw new Error('任务不属于当前业务')
      if (Number(row.history_id) > 0) throw new Error('此任务已经提交成功历史，不能作为未完成任务解除保护')
      // A retryable save/commit must not be abandoned as if this were an orphaned running backend.
      if (await this.db.get<{ task_id: string }>(`SELECT task_id FROM task_outputs WHERE task_id = ? LIMIT 1`, taskId)) {
        throw new Error('已保存部分 OCR 输出，请先重试保存已完成结果，不要解除保护')
      }
      if (!canReleaseByUserConfirmation(row.state as TaskState)) throw new Error('只有状态未知或取消中的任务才能按确认停止释放')
      await inTransaction(this.db, async () => {
        const result = await this.db.run(
          `UPDATE translation_tasks SET state = 'cancelled', last_error = ?, updated_at = ? WHERE task_id = ? AND state = ?`,
          'user-confirmed-backend-stopped', now(), taskId, row.state,
        )
        if (Number(result.changes) !== 1) throw new Error('任务状态已变化，请刷新后再次确认')
        await this.db.run(
          `INSERT INTO task_release_audits (release_id, task_id, previous_state, action, released_at) VALUES (?, ?, ?, ?, ?)`,
          crypto.randomUUID(), taskId, row.state, 'user-confirmed-backend-stopped', now(),
        )
      })
      await this.cleanupTaskWorkDir(taskId)
      return { released: true, previousState: row.state as TaskState }
    })
  }

  async markCancelled(taskId: string): Promise<void> {
    return this.enqueue('markCancelled', async () => {
      await this.setTaskState(taskId, 'cancelled')
      await this.cleanupTaskWorkDir(taskId)
    })
  }

  private async cleanupTaskWorkDir(taskId: string): Promise<void> {
    if (!/^[0-9a-f-]{36}$/.test(taskId)) return
    try {
      await fs.rm(path.join(this.opts.taskWorkDir, taskId), { recursive: true, force: true })
    } catch (error) {
      // Cleanup failure must not be mistaken for successful cleanup; retry on explicit finished/startup reconciliation.
      console.warn('任务工作副本清理未完成:', error instanceof Error ? error.message : String(error))
    }
  }

  async taskState(taskId: string): Promise<TaskState | null> {
    const row = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
    return row ? row.state as TaskState : null
  }

  async taskExists(taskId: string): Promise<boolean> {
    const row = await this.db.get<{ task_id: string }>(`SELECT task_id FROM translation_tasks WHERE task_id = ?`, taskId)
    return Boolean(row)
  }

  async cleanupFinishedTask(taskId: string): Promise<void> {
    return this.enqueue('cleanupFinishedTask', async () => {
      const row = await this.db.get<{ state: string }>(`SELECT state FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!row) return
      if (row.state === 'succeeded' || row.state === 'cancelled' || row.state === 'failed') {
        await this.cleanupTaskWorkDir(taskId)
      }
    })
  }

  // ============================ adoption & history ============================

  async adoptOutput(input: AdoptInput): Promise<void> {
    return this.enqueue('adoptOutput', async () => {
      const row = await this.db.get<{ biz: string; state: string }>(
        `SELECT biz, state FROM translation_tasks WHERE task_id = ?`,
        input.task_id,
      )
      if (!row) throw new Error('任务不存在')
      // 允许 adopting 幂等重放（保存失败重试只重放剩余步骤）
      if (row.state !== 'running' && row.state !== 'unknown' && row.state !== 'adopting') {
        throw new Error(`任务状态不允许领养输出（当前 ${row.state}）`)
      }
      const expected = row.biz === 'ocr'
        ? ['md', 'docx']
        : row.biz === 'read'
          ? ['readzip']
          : input.kind === 'mono' ? ['mono'] : ['mono', 'dual']
      if (!expected.includes(input.kind)) throw new Error(`输出类型 ${input.kind} 与业务 ${row.biz} 不符`)

      const landing =
        row.biz === 'ocr'
          ? input.kind === 'md'
            ? this.opts.ocrResultMdDir
            : this.opts.ocrResultDocxDir
          : row.biz === 'read'
            ? this.opts.readResultDir
            : this.opts.translateDir
      if (!isSafeRelativeSegment(input.backend_name)) throw new Error('后端返回的文件名无效')
      const sourcePath = path.join(landing, input.backend_name)
      // 领养只认本任务允许目录内的普通文件，不碰别人与后端共享资源
      if (!resolveWithinTrustedRoots(sourcePath, [landing])) throw new Error('后端输出路径越界，拒绝领养')
      const existingRow = await this.db.get<TaskOutputRow>(
        `SELECT * FROM task_outputs WHERE task_id = ? AND kind = ?`,
        input.task_id,
        input.kind,
      )
      // 已领养的重放以登记的最终输出为准：原后端文件已改名，甚至用户已删掉旧历史也不会再要求它存在。
      if (existingRow) {
        if (!existingRow.relative_path.startsWith(`${input.task_id}-`)) throw new Error('已登记输出不属于当前任务，拒绝沿用')
        const present = await this.readTaskOutput(landing, existingRow.relative_path)
        if (present.missing) throw new Error('本任务输出文件缺失，请保留记录稍后重试')
        await this.db.run(`UPDATE translation_tasks SET state = 'adopting', updated_at = ? WHERE task_id = ?`, now(), input.task_id)
        return
      }
      // A late/retried UI callback can only claim an existing regular output in this task's controlled directory.
      // OCR's backend names are display-name/timestamp-based (not task-id-based), so the per-task DB row/state is
      // the ownership boundary; never require a renderer-controlled task-id prefix here.
      const sourceInfo = await this.readTaskOutput(landing, input.backend_name)
      if (!sourceInfo.path) throw new Error('后端输出文件不存在或路径无效，请稍后重试')
      // 输出类型和唯一最终名由主进程派生；不把渲染层文件名拼入磁盘最终名，防覆盖其它任务。
      const finalName = await this.validatedTaskName(input.task_id, input.kind, input.backend_name)
      const finalPath = path.join(landing, finalName)
      const finalExists = await fs.lstat(finalPath).then(s => s.isFile() && !s.isSymbolicLink()).catch(() => false)
      const sourceStat = await fs.lstat(sourcePath).catch(() => null)
      if (!finalExists) {
        if (!sourceStat || !sourceStat.isFile() || sourceStat.isSymbolicLink()) {
          throw new Error('后端未生成对应输出文件，请稍后重试')
        }
        if (await fs.realpath(sourcePath).catch(() => null) === null) throw new Error('后端输出路径无效')
        // rename 不替换已有本任务 final，也不跨任务/跨目录。
        await fs.rename(sourcePath, finalPath)
      }
      await this.db.run(
        `INSERT INTO task_outputs (task_id, kind, relative_path, backend_name)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(task_id, kind) DO UPDATE SET relative_path = excluded.relative_path, backend_name = excluded.backend_name`,
        input.task_id,
        input.kind,
        finalName,
        input.backend_name,
      )
      await this.db.run(`UPDATE translation_tasks SET state = 'adopting', updated_at = ? WHERE task_id = ?`, now(), input.task_id)
    })
  }

  async commitPdfHistory(taskId: string, input: PdfHistoryInput): Promise<NewHistoryCommit> {
    return this.enqueue('commitPdfHistory', async () => {
      const task = await this.db.get<{
        asset_uid: string
        state: string
        history_id: number
        snapshot_json: string
      }>(`SELECT asset_uid, state, history_id, snapshot_json FROM translation_tasks WHERE task_id = ?`, taskId)
      if (!task) throw new Error('任务不存在')
      if (task.history_id > 0) {
        return { historyId: task.history_id, business: 'pdf', outputPaths: [], sourceAssetPath: null }
      }
      // 允许 adopting（重试只重放提交）/ running（完成后首次提交）。
      // unknown 表示后端结果未知：绝不凭未知隐式写成功历史，需显式恢复/重试路径。
      if (task.state !== 'adopting' && task.state !== 'running') {
        throw new Error(`任务状态不允许提交历史（当前 ${task.state}）`)
      }

      const mono = await this.db.get<TaskOutputRow>(`SELECT * FROM task_outputs WHERE task_id = ? AND kind = 'mono'`, taskId)
      if (!mono) throw new Error('单语译文尚未落盘，无法提交历史')
      const dual = await this.db.get<TaskOutputRow>(`SELECT * FROM task_outputs WHERE task_id = ? AND kind = 'dual'`, taskId)
      const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, task.asset_uid)
      if (!asset) throw new Error('原件记录缺失，无法提交历史')
      const snapshot = task.snapshot_json ? JSON.parse(task.snapshot_json) : {}
      const errorsJson = input.errors.length ? JSON.stringify(input.errors) : ''
      const engine = String(input.engine || snapshot.engine || '')
      const sourceLang = String(input.sourceLanguage || snapshot.source_language || '')
      const targetLang = String(input.targetLanguage || snapshot.target_language || '')
      const targetFile = mono.relative_path
      const ext2 = dual ? dual.relative_path : ''
      const ext6 = JSON.stringify(snapshot)

      const historyId = await inTransaction(this.db, async () => {
        const result = await this.db.run(
          `INSERT INTO translate_history
           (platformId, platformName, modelId, modelName, sourceFile, targetFile,
            sourceLanguage, targetLanguage, timeConsumed, totalPages, translationEngine,
            ext1, ext2, ext3, ext4, ext5, ext6)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pdf', ?, '', '', ?, ?)`,
          String(input.platformId ?? ''),
          String(input.platformName ?? ''),
          String(input.modelId ?? ''),
          String(input.modelName ?? ''),
          asset.display_name,
          targetFile,
          sourceLang,
          targetLang,
          Math.max(0, Math.round(input.timeConsumed)),
          Math.max(0, Math.floor(input.totalPages)),
          engine,
          ext2,
          errorsJson,
          ext6,
        )
        if (!Number.isSafeInteger(result.lastID) || Number(result.lastID) <= 0) {
          throw new Error('历史记录未返回有效标识')
        }
        const id = Number(result.lastID)
        await this.db.run(
          `INSERT INTO history_asset_refs (history_id, asset_uid, source_display_name) VALUES (?, ?, ?)`,
          id,
          task.asset_uid,
          asset.display_name,
        )
        await this.db.run(
          `UPDATE translation_tasks SET state = 'succeeded', history_id = ?, completion_json = ?, updated_at = ? WHERE task_id = ?`,
          id,
          JSON.stringify({ history_id: id }),
          now(),
          taskId,
        )
        return id
      })

      const outputs: Array<{ kind: string; relative_path: string }> = [{ kind: 'mono', relative_path: mono.relative_path }]
      if (dual) outputs.push({ kind: 'dual', relative_path: dual.relative_path })
      await this.cleanupTaskWorkDir(taskId)
      const sourceAbs = path.join(this.opts.originalsDir, asset.relative_path)
      return {
        historyId,
        business: 'pdf',
        outputPaths: outputs,
        sourceAssetPath: sourceAbs,
      }
    })
  }

  async commitOcrHistory(taskId: string, input: OcrHistoryInput): Promise<NewHistoryCommit> {
    return this.enqueue('commitOcrHistory', async () => {
      const task = await this.db.get<{ asset_uid: string; state: string; history_id: number; snapshot_json: string }>(
        `SELECT asset_uid, state, history_id, snapshot_json FROM translation_tasks WHERE task_id = ?`,
        taskId,
      )
      if (!task) throw new Error('任务不存在')
      if (task.history_id > 0) return { historyId: task.history_id, business: 'ocr', outputPaths: [], sourceAssetPath: null }
      // OCR 成功仅指领养+事务提交完整成功；unknown 不得隐式写成功历史
      if (task.state !== 'adopting' && task.state !== 'running') {
        throw new Error(`任务状态不允许提交历史（当前 ${task.state}）`)
      }
      const md = await this.db.get<TaskOutputRow>(`SELECT * FROM task_outputs WHERE task_id = ? AND kind = 'md'`, taskId)
      if (!md) throw new Error('Markdown 结果尚未落盘，无法提交历史')
      const docx = await this.db.get<TaskOutputRow>(`SELECT * FROM task_outputs WHERE task_id = ? AND kind = 'docx'`, taskId)
      const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, task.asset_uid)
      if (!asset) throw new Error('原件记录缺失，无法提交历史')
      const snapshot = task.snapshot_json ? JSON.parse(task.snapshot_json) : {}
      const ext6 = JSON.stringify(snapshot)

      const historyId = await inTransaction(this.db, async () => {
        const result = await this.db.run(
          `INSERT INTO translate_history
           (platformId, platformName, modelId, modelName, sourceFile, targetFile,
            sourceLanguage, targetLanguage, timeConsumed, totalPages, translationEngine,
            ext1, ext2, ext3, ext4, ext5, ext6)
           VALUES (?, ?, ?, ?, ?, '', '', '', ?, ?, '', 'ocr', ?, ?, ?, '', ?)`,
          String(input.platformId ?? ''),
          String(input.platformName ?? ''),
          String(input.modelId ?? ''),
          String(input.modelName ?? ''),
          asset.display_name,
          Math.max(0, Math.round(input.timeConsumed)),
          Math.max(0, Math.floor(input.totalPages)),
          String(input.fileType ?? ''),
          docx ? docx.relative_path : '',
          md.relative_path,
          ext6,
        )
        if (!Number.isSafeInteger(result.lastID) || Number(result.lastID) <= 0) {
          throw new Error('历史记录未返回有效标识')
        }
        const id = Number(result.lastID)
        await this.db.run(
          `INSERT INTO history_asset_refs (history_id, asset_uid, source_display_name) VALUES (?, ?, ?)`,
          id,
          task.asset_uid,
          asset.display_name,
        )
        await this.db.run(
          `UPDATE translation_tasks SET state = 'succeeded', history_id = ?, completion_json = ?, updated_at = ? WHERE task_id = ?`,
          id,
          JSON.stringify({ history_id: id }),
          now(),
          taskId,
        )
        return id
      })

      const outputs: Array<{ kind: string; relative_path: string }> = [{ kind: 'md', relative_path: md.relative_path }]
      if (docx) outputs.push({ kind: 'docx', relative_path: docx.relative_path })
      await this.cleanupTaskWorkDir(taskId)
      return {
        historyId,
        business: 'ocr',
        outputPaths: outputs,
        sourceAssetPath: path.join(this.opts.originalsDir, asset.relative_path),
      }
    })
  }

  /**
   * Commit a finished read-parse task. The MinerU result zip was already
   * adopted into readResultDir; here we extract the bounded working set
   * (markdown + content list + images) into a per-task extract folder, then
   * write the history row, asset ref and read_progress seed in one
   * transaction. Replays (retry after a failed extraction/commit) are
   * idempotent: unknown/failed tasks never commit.
   */
  async commitReadHistory(taskId: string, input: ReadHistoryInput): Promise<NewHistoryCommit> {
    return this.enqueue('commitReadHistory', async () => {
      const task = await this.db.get<{ asset_uid: string; state: string; history_id: number; snapshot_json: string }>(
        `SELECT asset_uid, state, history_id, snapshot_json FROM translation_tasks WHERE task_id = ?`,
        taskId,
      )
      if (!task) throw new Error('任务不存在')
      if (task.history_id > 0) return { historyId: task.history_id, business: 'read', outputPaths: [], sourceAssetPath: null }
      if (task.state !== 'adopting' && task.state !== 'running') {
        throw new Error(`任务状态不允许提交历史（当前 ${task.state}）`)
      }
      const zip = await this.db.get<TaskOutputRow>(`SELECT * FROM task_outputs WHERE task_id = ? AND kind = 'readzip'`, taskId)
      if (!zip) throw new Error('解析结果包尚未落盘，无法提交历史')
      const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, task.asset_uid)
      if (!asset) throw new Error('原件记录缺失，无法提交历史')
      const snapshot = task.snapshot_json ? JSON.parse(task.snapshot_json) : {}

      const extractDir = path.join(this.opts.readResultDir, `${taskId}-extract`)
      const extracted = await this.extractReadPackage(zip.relative_path, extractDir, taskId)
      const errorsJson = input.errors.length ? JSON.stringify(input.errors) : ''
      const ext6 = JSON.stringify(snapshot)
      // 优先用调用方提供的页数；未提供（0）时取解析 content_list 统计的实际页数
      const totalPages = Math.max(0, Math.floor(input.totalPages)) || extracted.totalPages

      const historyId = await inTransaction(this.db, async () => {
        const result = await this.db.run(
          `INSERT INTO translate_history
           (platformId, platformName, modelId, modelName, sourceFile, targetFile,
            sourceLanguage, targetLanguage, timeConsumed, totalPages, translationEngine,
            ext1, ext2, ext3, ext4, ext5, ext6)
           VALUES (?, ?, ?, ?, ?, ?, '', '', ?, ?, ?, 'read', ?, '', ?, '', ?)`,
          String(input.parseServiceName ?? 'MinerU'),
          String(input.parseServiceName ?? 'MinerU'),
          String(input.parseModelName ?? ''),
          String(input.parseModelName ?? ''),
          asset.display_name,
          zip.relative_path,
          Math.max(0, Math.round(input.timeConsumed)),
          totalPages,
          'MinerU',
          zip.relative_path,
          extracted.mdRelativePath,
          ext6,
        )
        if (!Number.isSafeInteger(result.lastID) || Number(result.lastID) <= 0) {
          throw new Error('历史记录未返回有效标识')
        }
        const id = Number(result.lastID)
        await this.db.run(
          `INSERT INTO history_asset_refs (history_id, asset_uid, source_display_name) VALUES (?, ?, ?)`,
          id,
          task.asset_uid,
          asset.display_name,
        )
        await this.db.run(
          `INSERT INTO read_progress (history_id, goal, progress_step, progress_detail, reading_card, updated_at)
           VALUES (?, '', 1, '', '', ?)`,
          id,
          now(),
        )
        await this.db.run(
          `UPDATE translation_tasks SET state = 'succeeded', history_id = ?, completion_json = ?, updated_at = ? WHERE task_id = ?`,
          id,
          JSON.stringify({ history_id: id }),
          now(),
          taskId,
        )
        return id
      })

      await this.cleanupTaskWorkDir(taskId)
      return {
        historyId,
        business: 'read',
        outputPaths: [{ kind: 'readzip', relative_path: zip.relative_path }],
        sourceAssetPath: path.join(this.opts.originalsDir, asset.relative_path),
      }
    })
  }

  /**
   * Zip-slip-safe bounded extraction of a MinerU result package. Only the
   * markdown, content_list.json and images/ entries are materialized; every
   * target path must resolve inside the per-task extract folder.
   */
  private async extractReadPackage(zipRelative: string, extractDir: string, taskId: string): Promise<{ mdRelativePath: string; totalPages: number }> {
    const packed = await this.readTaskOutput(this.opts.readResultDir, zipRelative)
    if (!packed.path) throw new Error('解析结果包缺失，请稍后重试')
    const JSZip = (await import('jszip')).default
    const zip = await JSZip.loadAsync(await fs.readFile(packed.path))
    const names = Object.keys(zip.files).filter(name => !zip.files[name].dir)
    const mdEntries = names.filter(name => name.toLowerCase().endsWith('.md'))
    const contentListEntry = names.find(name => name.toLowerCase().endsWith('content_list.json')) ?? null
    const imageEntries = names.filter(name => {
      const lower = name.toLowerCase()
      const idx = lower.lastIndexOf('images/')
      return idx >= 0 && idx + 'images/'.length < name.length
    })
    if (mdEntries.length === 0) throw new Error('解析结果包中未找到 Markdown 文件')
    const mdName = mdEntries.find(name => /full\.md$/i.test(name))
      ?? mdEntries.sort((a, b) => a.split('/').length - b.split('/').length || a.length - b.length)[0]

    const targetWithin = (targetName: string): string => {
      const target = path.join(extractDir, targetName)
      if (!resolveWithinTrustedRoots(target, [extractDir])) throw new Error('解析结果包含非法路径，已拒绝解包')
      return target
    }

    await fs.mkdir(extractDir, { recursive: true })
    const mdText = await zip.files[mdName].async('string')
    await fs.writeFile(targetWithin(`${taskId}.md`), mdText, { encoding: 'utf8' })

    let totalPages = 0
    if (contentListEntry) {
      const raw = await zip.files[contentListEntry].async('string')
      try {
        const parsed = JSON.parse(raw)
        if (Array.isArray(parsed)) {
          let maxPage = -1
          for (const item of parsed) {
            const idx = Number((item as { page_idx?: unknown })?.page_idx)
            if (Number.isSafeInteger(idx) && idx > maxPage) maxPage = idx
          }
          totalPages = maxPage + 1
        }
      } catch { /* 解析失败不阻断提交；原始 JSON 仍保留给渲染层 */ }
      await fs.writeFile(targetWithin(`${taskId}.content_list.json`), raw, { encoding: 'utf8' })
    }
    // fs.writeFile 不建父目录：MinerU 结果包的图片统一在 images/ 下，先建目录再写
    await fs.mkdir(path.join(extractDir, 'images'), { recursive: true })
    for (const name of imageEntries.slice(0, 500)) {
      const idx = name.toLowerCase().lastIndexOf('images/')
      const rel = 'images/' + name.slice(idx + 'images/'.length)
      const segments = rel.split('/')
      if (segments.some(seg => seg !== 'images' && !isSafeRelativeSegment(seg))) continue
      const data = await zip.files[name].async('nodebuffer')
      await fs.writeFile(targetWithin(rel), data)
    }
    return { mdRelativePath: `${taskId}-extract/${taskId}.md`, totalPages }
  }

  /** 精读进度（D4：主进程单写）。整文档式更新，字段级白名单校验。 */
  async getReadProgress(historyId: number): Promise<ReadProgressRow | null> {
    if (!Number.isSafeInteger(historyId) || historyId <= 0) return null
    return (await this.db.get<ReadProgressRow>(`SELECT * FROM read_progress WHERE history_id = ?`, historyId)) ?? null
  }

  async updateReadProgress(
    historyId: number,
    patch: { goal?: string; progressStep?: number; progressDetail?: unknown; readingCard?: unknown },
  ): Promise<ReadProgressRow> {
    return this.enqueue('updateReadProgress', async () => {
      const row = await this.db.get<ReadProgressRow>(`SELECT * FROM read_progress WHERE history_id = ?`, historyId)
      if (!row) throw new Error('精读记录不存在')
      const next = {
        goal: patch.goal !== undefined ? String(patch.goal ?? '').slice(0, 200) : row.goal,
        progress_step: patch.progressStep !== undefined
          ? (Number.isSafeInteger(patch.progressStep) && Number(patch.progressStep) >= 1 && Number(patch.progressStep) <= 4 ? Number(patch.progressStep) : row.progress_step)
          : row.progress_step,
        progress_detail: patch.progressDetail !== undefined
          ? JSON.stringify(patch.progressDetail ?? {}).slice(0, 256 * 1024)
          : row.progress_detail,
        reading_card: patch.readingCard !== undefined
          ? JSON.stringify(patch.readingCard ?? {}).slice(0, 512 * 1024)
          : row.reading_card,
        updated_at: now(),
      }
      await this.db.run(
        `UPDATE read_progress SET goal = ?, progress_step = ?, progress_detail = ?, reading_card = ?, updated_at = ? WHERE history_id = ?`,
        next.goal, next.progress_step, next.progress_detail, next.reading_card, next.updated_at, historyId,
      )
      return { ...row, ...next }
    })
  }

  // ============================ reads ============================

  async readForRecord(historyId: number, kind: string): Promise<ReadResult> {
    const biz = await this.db.get<{ ext1: string }>(`SELECT ext1 FROM translate_history WHERE id = ?`, historyId)
    if (!biz) return { path: null, displayName: '', missing: true }
    if (biz.ext1 === 'ocr') {
      if (kind === 'md') {
        // 新记录走 task_outputs 专用受控解析（UUID 名不套 legacy basename 规则）
        const taskOutput = await this.db.get<TaskOutputRow>(
          `SELECT o.* FROM task_outputs o
           JOIN translation_tasks t ON t.task_id = o.task_id
           WHERE t.history_id = ? AND o.kind = 'md'`,
          historyId,
        )
        if (taskOutput) return this.readTaskOutput(this.opts.ocrResultMdDir, taskOutput.relative_path)
        const row = await this.db.get<{ ext4: string }>(`SELECT ext4 FROM translate_history WHERE id = ?`, historyId)
        if (!row?.ext4) return { path: null, displayName: '', missing: true }
        return this.legacyRead(this.opts.ocrResultMdDir, row.ext4)
      }
      if (kind === 'docx') {
        const taskOutput = await this.db.get<TaskOutputRow>(
          `SELECT o.* FROM task_outputs o
           JOIN translation_tasks t ON t.task_id = o.task_id
           WHERE t.history_id = ? AND o.kind = 'docx'`,
          historyId,
        )
        if (taskOutput) return this.readTaskOutput(this.opts.ocrResultDocxDir, taskOutput.relative_path)
        const row = await this.db.get<{ ext3: string }>(`SELECT ext3 FROM translate_history WHERE id = ?`, historyId)
        if (!row?.ext3) return { path: null, displayName: '', missing: true }
        return this.legacyRead(this.opts.ocrResultDocxDir, row.ext3)
      }
      if (kind === 'source') {
        const ref = await this.db.get<{ asset_uid: string; source_display_name: string }>(
          `SELECT asset_uid, source_display_name FROM history_asset_refs WHERE history_id = ?`,
          historyId,
        )
        if (ref) return this.readOriginal(ref.asset_uid, ref.source_display_name)
        const row = await this.db.get<{ sourceFile: string; ext2: string }>(
          `SELECT sourceFile, ext2 FROM translate_history WHERE id = ?`,
          historyId,
        )
        if (!row) return { path: null, displayName: '', missing: true }
        const root = row.ext2 === 'image' ? this.opts.ocrImageDir : this.opts.uploadDir
        return this.legacyRead(root, row.sourceFile)
      }
      return { path: null, displayName: '', missing: true }
    }
    if (biz.ext1 === 'read') {
      const task = await this.db.get<{ task_id: string }>(`SELECT task_id FROM translation_tasks WHERE history_id = ?`, historyId)
      if (kind === 'md' || kind === 'readmd') {
        // 精读底稿：解包目录内的 {taskId}.md（zip 解包时已受控写入）
        if (!task) return { path: null, displayName: '', missing: true }
        return this.readTaskOutput(this.opts.readResultDir, `${task.task_id}-extract/${task.task_id}.md`)
      }
      if (kind === 'readzip') {
        const output = task
          ? await this.db.get<TaskOutputRow>(`SELECT * FROM task_outputs WHERE task_id = ? AND kind = 'readzip'`, task.task_id)
          : null
        if (!output) return { path: null, displayName: '', missing: true }
        return this.readTaskOutput(this.opts.readResultDir, output.relative_path)
      }
      if (kind === 'source') {
        const ref = await this.db.get<{ asset_uid: string; source_display_name: string }>(
          `SELECT asset_uid, source_display_name FROM history_asset_refs WHERE history_id = ?`,
          historyId,
        )
        if (ref) return this.readOriginal(ref.asset_uid, ref.source_display_name)
        return { path: null, displayName: '', missing: true }
      }
      return { path: null, displayName: '', missing: true }
    }
    // pdf business
    if (kind === 'source') {
      const ref = await this.db.get<{ asset_uid: string; source_display_name: string }>(
        `SELECT asset_uid, source_display_name FROM history_asset_refs WHERE history_id = ?`,
        historyId,
      )
      if (ref) return this.readOriginal(ref.asset_uid, ref.source_display_name)
      const row = await this.db.get<{ sourceFile: string }>(`SELECT sourceFile FROM translate_history WHERE id = ?`, historyId)
      if (!row) return { path: null, displayName: '', missing: true }
      return this.legacyRead(this.opts.uploadDir, row.sourceFile)
    }
    if (kind === 'mono' || kind === 'dual') {
      const taskOutput = await this.db.get<TaskOutputRow>(
        `SELECT o.* FROM task_outputs o
         JOIN translation_tasks t ON t.task_id = o.task_id
         WHERE t.history_id = ? AND o.kind = ?`,
        historyId,
        kind,
      )
      if (taskOutput) {
        return this.readTaskOutput(this.opts.translateDir, taskOutput.relative_path)
      }
      const row = await this.db.get<{ targetFile: string; ext2: string }>(
        `SELECT targetFile, ext2 FROM translate_history WHERE id = ?`,
        historyId,
      )
      if (!row) return { path: null, displayName: '', missing: true }
      const name = kind === 'mono' ? row.targetFile : row.ext2
      if (!name) return { path: null, displayName: '', missing: true }
      return this.legacyRead(this.opts.translateDir, String(name))
    }
    return { path: null, displayName: '', missing: true }
  }

  /**
   * 新记录任务输出的专用受控解析：完整 UUID 名不套 legacy basename 规则，
   * 但仍须在 landing 目录内、为普通文件、拒绝符号链接/重解析点。
   */
  private async readTaskOutput(root: string, name: string): Promise<ReadResult> {
    if (typeof name !== 'string' || !name) return { path: null, displayName: '', missing: true }
    const file = path.join(root, name)
    if (!resolveWithinTrustedRoots(file, [root])) return { path: null, displayName: '', missing: true }
    let stat: Awaited<ReturnType<typeof fs.lstat>>
    try {
      stat = await fs.lstat(file)
    } catch {
      return { path: null, displayName: name, missing: true }
    }
    if (!stat.isFile() || stat.isSymbolicLink()) return { path: null, displayName: name, missing: true }
    const real = await fs.realpath(file).catch(() => null)
    if (!real || path.resolve(real) !== path.resolve(file)) return { path: null, displayName: name, missing: true }
    return { path: file, displayName: name, missing: false }
  }

  /** 按任务身份只读解析已经领养的本任务输出；不接收渲染层提供的文件路径。 */
  async readTaskOutputForPreview(taskId: string, kind: string): Promise<ReadResult> {
    if (!/^[0-9a-f-]{36}$/.test(taskId)) return { path: null, displayName: '', missing: true }
    const output = await this.db.get<TaskOutputRow>(
      `SELECT o.* FROM task_outputs o JOIN translation_tasks t ON t.task_id = o.task_id
       WHERE o.task_id = ? AND o.kind = ? AND t.history_id >= 0`,
      taskId, kind,
    )
    if (!output) return { path: null, displayName: '', missing: true }
    const root = kind === 'mono' || kind === 'dual' ? this.opts.translateDir
      : kind === 'md' ? this.opts.ocrResultMdDir
      : kind === 'readzip' ? this.opts.readResultDir
      : this.opts.ocrResultDocxDir
    return this.readTaskOutput(root, output.relative_path)
  }

  private async readOriginal(assetUid: string, displayName: string): Promise<ReadResult> {
    const info = await this.originalInfo(assetUid)
    if (info.missing) return { path: null, displayName: info.displayName || displayName, missing: true }
    const checked = await this.readTaskOutput(this.opts.originalsDir, info.absolutePath.slice(this.opts.originalsDir.length + 1))
    return checked.missing ? checked : { ...checked, displayName: info.displayName || displayName }
  }

  /** Explicitly discard a staged selection that has not been registered as an original. */
  async discardStaging(handle: string): Promise<boolean> {
    return this.enqueue('discardStaging', async () => {
      if (!/^[a-f0-9]{24}$/.test(handle)) return false
      const json = path.join(this.opts.stagingDir, `${handle}.json`)
      let meta: { displayName?: string } | null = null
      try { meta = JSON.parse(await fs.readFile(json, 'utf8')) } catch { return false }
      let removed = false
      const file = path.join(this.opts.stagingDir, `${handle}${this.safeMediaExtension(String(meta?.displayName ?? ''))}`)
      if (resolveWithinTrustedRoots(file, [this.opts.stagingDir])) {
        const res = await removeFileWithinTrustedRoots(file, [this.opts.stagingDir])
        if (res.removed) removed = true
      }
      await fs.rm(json, { force: true }).catch(() => undefined)
      return removed
    })
  }

  private async legacyRead(root: string, name: string): Promise<ReadResult> {
    const info = parseLegacySourceName(name)
    if (info.status !== 'ok') return { path: null, displayName: '', missing: true }
    const file = path.join(root, name)
    // 有界解析：仅接受仍在旧目录范围内的普通文件，拒绝符号链接/重解析点
    const resolvedRoot = path.resolve(root)
    const resolvedFile = path.resolve(file)
    if (resolvedFile !== resolvedRoot && !resolvedFile.startsWith(resolvedRoot + path.sep)) {
      return { path: null, displayName: name, missing: true }
    }
    let stat: Awaited<ReturnType<typeof fs.lstat>>
    try {
      stat = await fs.lstat(file)
    } catch {
      return { path: null, displayName: name, missing: true }
    }
    if (!stat.isFile() || stat.isSymbolicLink()) return { path: null, displayName: name, missing: true }
    const real = await fs.realpath(file).catch(() => null)
    if (!real || path.resolve(real) !== resolvedFile) return { path: null, displayName: name, missing: true }
    return { path: file, displayName: name, missing: false }
  }

  async readTextBounded(absPath: string, kind: 'md' | 'docx' | 'pdf', maxBytes: number): Promise<{ ok: boolean; text?: string; error?: string }> {
    // 读取仅限 md；docx/pdf 走系统应用打开，避免历史字符串拼接与超大内容进入渲染进程。
    // 该入口仅由 doc:read-text（历史ID+kind 主进程解析）调用，不接收 renderer 任意路径。
    if (kind !== 'md') return { ok: false, error: '该文件类型不支持文本读取，请用系统应用打开' }
    const stat = await fs.stat(absPath).catch(() => null)
    if (!stat || !stat.isFile()) return { ok: false, error: '文件不存在' }
    if (stat.size > maxBytes) return { ok: false, error: `文件超过 ${maxBytes} 字节上限` }
    try {
      const text = await fs.readFile(absPath, 'utf8')
      return { ok: true, text }
    } catch (error) {
      return { ok: false, error: `读取失败: ${error instanceof Error ? error.message : String(error)}` }
    }
  }

  // ============================ duplicate warnings ============================

  /** Resume a pending deletion by explicit record id only. True means both record and requested cleanup finished. */
  async resumeInterruptedDeletion(historyId: number): Promise<boolean> {
    const row = await this.db.get<{ source_root_kind: string; remove_source: number }>(
      `SELECT source_root_kind, remove_source FROM history_deletions
       WHERE history_id = ? AND state = 'pending' ORDER BY created_at DESC LIMIT 1`,
      historyId,
    )
    if (!row) return false
    const removeSource = Number(row.remove_source) === 1
    const result = row.source_root_kind === 'legacy'
      ? await this.deleteLegacyHistory(historyId, removeSource)
      : await this.deleteHistory(historyId, removeSource)
    if (!result.rowRemoved || result.retryable) return false
    // Both successful physical cleanup and deliberately kept originals (opt-out, shared history, conservative legacy)
    // retire the operation. A blocked or interrupted original cleanup leaves pending/blocked and is never done.
    const open = await this.db.get<{ operation_id: string }>(
      `SELECT operation_id FROM history_deletions WHERE history_id = ? AND state IN ('pending','blocked') LIMIT 1`,
      historyId,
    )
    return !open
  }

  async unsettledBizTasks(biz: Biz): Promise<Array<{ task_id: string; state: string }>> {
    return this.db.all<Array<{ task_id: string; state: string }>>(
      `SELECT task_id, state FROM translation_tasks
       WHERE biz = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`,
      biz,
    )
  }

  /** Distinguish asset-store rows from legacy rows/deletion retries so renderers pick the right path. */
  async historyKind(historyId: number): Promise<'new' | 'legacy' | 'retry-original' | 'missing'> {
    const history = await this.db.get<{ ext1: string }>(`SELECT ext1 FROM translate_history WHERE id = ?`, historyId)
    if (!history) {
      const pending = await this.db.get<{ asset_uid: string; source_root_kind: string }>(
        `SELECT asset_uid, source_root_kind FROM history_deletions
         WHERE history_id = ? AND state IN ('pending','blocked') ORDER BY created_at DESC LIMIT 1`,
        historyId,
      )
      return pending?.source_root_kind === 'originals' && Boolean(pending.asset_uid) ? 'retry-original' : 'missing'
    }
    const legacyDeletion = await this.db.get<{ source_root_kind: string }>(
      `SELECT source_root_kind FROM history_deletions WHERE history_id = ? AND state = 'pending' ORDER BY created_at DESC LIMIT 1`,
      historyId,
    )
    if (legacyDeletion?.source_root_kind === 'legacy') return 'legacy'
    const ref = await this.db.get<{ history_id: number }>(
      `SELECT history_id FROM history_asset_refs WHERE history_id = ?`,
      historyId,
    )
    return ref ? 'new' : 'legacy'
  }

  /** 兼容旧调用方（按 md5 提醒）时解析资产身份；仅返回指纹完全一致的登记资产。 */
  async assetUidByMd5(md5: string): Promise<string> {
    const row = await this.db.get<{ asset_uid: string }>(`SELECT asset_uid FROM document_assets WHERE md5 = ? LIMIT 1`, md5)
    return row?.asset_uid ?? ''
  }

  /**
   * 按资产身份查同原件成功历史（不用裸 md5，防摘要碰撞串档）。
   * 旧记录只读核对仍留在旧存储里的原件；不迁移旧行、不把缺失或改动过的文件报成匹配。
   */
  async duplicateWarnings(assetUid: string, biz: Biz): Promise<DuplicateWarning> {
    const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, assetUid)
    if (!asset) return { asset_uid: '', histories: [] }
    const rows = await this.db.all<HistoryDuplicatesRow[]>(
      `SELECT h.id, h.biz, h.platformName, h.modelName, h.sourceLanguage, h.targetLanguage,
              h.translationEngine, h.totalPages, h.createdAt, h.snapshot_json
       FROM (
         SELECT th.id, th.ext1 AS biz, th.platformName, th.modelName, th.sourceLanguage, th.targetLanguage,
                th.translationEngine, th.totalPages, th.createdAt, th.ext6 AS snapshot_json
         FROM history_asset_refs ref
         JOIN translate_history th ON th.id = ref.history_id
         WHERE ref.asset_uid = ?
       ) h
       WHERE h.biz = ?
       ORDER BY h.createdAt DESC, h.id DESC`,
      asset.asset_uid,
      biz,
    )
    type LegacyDuplicate = HistoryDuplicatesRow & { sourceFile: string; legacyExt: string }
    const legacy = await this.db.all<LegacyDuplicate[]>(
      `SELECT th.id, th.ext1 AS biz, th.platformName, th.modelName, th.sourceLanguage, th.targetLanguage,
              th.translationEngine, th.totalPages, th.createdAt, '' AS snapshot_json, th.sourceFile, th.ext2 AS legacyExt
       FROM translate_history th
       LEFT JOIN history_asset_refs ref ON ref.history_id = th.id
       WHERE th.ext1 = ? AND ref.history_id IS NULL`,
      biz,
    )
    const verified = new Map<string, boolean>()
    for (const old of legacy) {
      const root = biz === 'ocr' && old.legacyExt === 'image' ? this.opts.ocrImageDir : this.opts.uploadDir
      const candidate = await this.legacyRead(root, old.sourceFile)
      if (!candidate.path) continue
      // 先读已解析的受信路径并只读核对；用缓存避免同一旧文件重复扫描。
      if (!verified.has(candidate.path)) {
        let matches = false
        try {
          const stat = await fs.lstat(candidate.path)
          if (stat.isFile() && !stat.isSymbolicLink() && stat.size === asset.byte_size) {
            const digest = await hashFile(candidate.path)
            matches = digest.md5 === asset.md5 && digest.sha256 === asset.sha256 && digest.byteSize === asset.byte_size
          }
        } catch {
          matches = false
        }
        verified.set(candidate.path, matches)
      }
      if (verified.get(candidate.path)) {
        rows.push({
          id: old.id, biz: old.biz, platformName: old.platformName, modelName: old.modelName,
          sourceLanguage: old.sourceLanguage, targetLanguage: old.targetLanguage,
          translationEngine: old.translationEngine, totalPages: old.totalPages, createdAt: old.createdAt,
          snapshot_json: '', preview_kinds: [],
        })
      }
    }
    rows.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')) || Number(b.id) - Number(a.id))
    return { asset_uid: asset.asset_uid, histories: await this.attachPreviewKinds(rows) }
  }

  /**
   * The warning/popover lists are shortcuts to existing work. Advertise only PDF outputs that the bounded
   * reader can actually resolve now; never expose their paths or trust renderer-provided paths.
   */
  private async attachPreviewKinds(rows: HistoryDuplicatesRow[]): Promise<HistoryDuplicatesRow[]> {
    return Promise.all(rows.map(async row => {
      const preview_kinds: Array<'mono' | 'dual'> = []
      if (row.biz === 'pdf') {
        for (const kind of ['mono', 'dual'] as const) {
          try {
            if ((await this.readForRecord(row.id, kind)).path) preview_kinds.push(kind)
          } catch { /* Unresolvable output is omitted, not reported as an available preview. */ }
        }
      }
      return { ...row, preview_kinds }
    }))
  }

  /**
   * All successful histories of the SAME original as one record, for the history-page version navigator.
   * New records resolve through their registered asset; legacy rows are grouped by real byte comparison,
   * never by file name. When identity cannot be verified only the record itself is listed (resolved=false).
   */
  async relatedHistories(historyId: number): Promise<{ historyId: number; biz: Biz; resolved: boolean; histories: HistoryDuplicatesRow[] }> {
    const row = await this.db.get<{ ext1: string; sourceFile: string; ext2: string }>(
      `SELECT ext1, sourceFile, ext2 FROM translate_history WHERE id = ?`, historyId,
    )
    if (!row) throw new Error('记录不存在')
    const biz: Biz = row.ext1 === 'ocr' ? 'ocr' : row.ext1 === 'read' ? 'read' : 'pdf'
    const ref = await this.db.get<{ asset_uid: string }>(`SELECT asset_uid FROM history_asset_refs WHERE history_id = ?`, historyId)
    // 精读记录必经资产库创建；无引用时保守返回自身，避免误用 pdf/ocr 的 legacy 根
    if (biz === 'read' && !ref) {
      const current: HistoryDuplicatesRow = {
        id: historyId, biz, platformName: '', modelName: '', translationEngine: '',
        sourceLanguage: '', targetLanguage: '', totalPages: 0, createdAt: '', snapshot_json: '', preview_kinds: [],
      }
      return { historyId, biz, resolved: false, histories: [current] }
    }
    let warnings: DuplicateWarning | null = null
    if (ref) {
      warnings = await this.duplicateWarnings(ref.asset_uid, biz)
    } else {
      const root = biz === 'ocr' && row.ext2 === 'image' ? this.opts.ocrImageDir : this.opts.uploadDir
      const own = await this.legacyRead(root, row.sourceFile)
      let digest: FileDigest | null = null
      if (own.path) {
        try { digest = await hashFile(own.path) } catch { digest = null }
      }
      if (digest) {
        const asset = await this.db.get<AssetRow>(
          `SELECT asset_uid FROM document_assets WHERE md5 = ? AND byte_size = ? AND sha256 = ?`,
          digest.md5, digest.byteSize, digest.sha256,
        )
        if (asset) warnings = await this.duplicateWarnings(asset.asset_uid, biz)
      }
      if (!warnings) warnings = await this.groupLegacyByBytes(historyId, biz, digest)
    }
    const current: HistoryDuplicatesRow = {
      id: historyId, biz, platformName: '', modelName: '', translationEngine: '',
      sourceLanguage: '', targetLanguage: '', totalPages: 0, createdAt: '', snapshot_json: '', preview_kinds: [],
    }
    if (!warnings.histories.some(entry => entry.id === historyId)) warnings.histories.unshift(current)
    warnings.histories.sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')) || Number(b.id) - Number(a.id))
    return { historyId, biz, resolved: warnings.histories.length > 1 || Boolean(ref), histories: warnings.histories }
  }

  /** Legacy rows share an identity only when their stored files compare byte-identical (bounded: size gate first). */
  private async groupLegacyByBytes(historyId: number, biz: Biz, digest: FileDigest | null): Promise<DuplicateWarning> {
    const rows = await this.db.all<Array<{ id: number; sourceFile: string; ext2: string; platformName: string; modelName: string; translationEngine: string; sourceLanguage: string; targetLanguage: string; totalPages: number; createdAt: string }>>(
      `SELECT th.id, th.sourceFile, th.ext2, th.platformName, th.modelName, th.translationEngine,
              th.sourceLanguage, th.targetLanguage, th.totalPages, th.createdAt
       FROM translate_history th
       LEFT JOIN history_asset_refs ref ON ref.history_id = th.id
       WHERE (th.ext1 = ? OR (? = 'pdf' AND th.ext1 = '')) AND ref.history_id IS NULL
       ORDER BY th.createdAt DESC, th.id DESC`,
      biz, biz,
    )
    const verified = new Map<string, boolean>()
    const matched: HistoryDuplicatesRow[] = []
    for (const old of rows) {
      const isSelf = old.id === historyId
      if (!isSelf && !digest) continue // Without verifiable own bytes, no other row can be grouped with it.
      const root = biz === 'ocr' && old.ext2 === 'image' ? this.opts.ocrImageDir : this.opts.uploadDir
      const candidate = await this.legacyRead(root, old.sourceFile)
      let matches = isSelf
      if (!isSelf && candidate.path) {
        if (!verified.has(candidate.path)) {
          try {
            const stat = await fs.lstat(candidate.path)
            if (stat.isFile() && !stat.isSymbolicLink() && stat.size === digest!.byteSize) {
              const other = await hashFile(candidate.path)
              matches = other.md5 === digest!.md5 && other.sha256 === digest!.sha256
            }
          } catch { matches = false }
          verified.set(candidate.path, matches)
        } else {
          matches = verified.get(candidate.path) ?? false
        }
      }
      if (matches || isSelf) {
        matched.push({
          id: old.id, biz, platformName: old.platformName, modelName: old.modelName,
          sourceLanguage: old.sourceLanguage, targetLanguage: old.targetLanguage,
          translationEngine: old.translationEngine, totalPages: old.totalPages, createdAt: old.createdAt,
          snapshot_json: '', preview_kinds: [],
        })
      }
    }
    return { asset_uid: '', histories: matched }
  }

  // ============================ deletion ============================

  async deleteHistory(historyId: number, removeSource: boolean): Promise<DeleteResult> {
    return this.enqueue('deleteHistory', async () => {
      const history = await this.db.get<{ ext1: string }>(`SELECT ext1 FROM translate_history WHERE id = ?`, historyId)
      if (!history) {
        return { rowRemoved: false, outputsRemoved: 0, outputsFailed: 0, sourceRemoved: false, sourceKeepReason: 'record-missing', retryable: false, warnings: [] }
      }
      const ref = await this.db.get<{ asset_uid: string }>(`SELECT asset_uid FROM history_asset_refs WHERE history_id = ?`, historyId)
      const warnings: string[] = []

      // Never drop the final reference from a live row. Only a retry for the same record after a confirmed
      // unrecoverable cleanup failure may continue record-only deletion when the user again checked cleanup.
      let retryBlockedAsset: string | null = null
      if (ref && removeSource) {
        const earlier = await this.db.get<{ state: string; asset_uid: string; remove_source: number }>(
          `SELECT state, asset_uid, remove_source FROM history_deletions
           WHERE history_id = ? AND asset_uid = ? AND state = 'blocked' AND remove_source = 1
           ORDER BY created_at DESC LIMIT 1`,
          historyId, ref.asset_uid,
        )
        if (earlier) {
          const stillReferenced = await this.db.get<{ id: number }>(
            `SELECT id FROM history_asset_refs WHERE asset_uid = ? AND history_id != ?`,
            ref.asset_uid, historyId,
          )
          if (stillReferenced) retryBlockedAsset = ref.asset_uid
        }
      }
      const opId = await this.beginDeletionOperation(historyId, 'asset-store', removeSource)
      if (!ref) {
        const exported = await this.db.get<{ task_id: string }>(`SELECT task_id FROM translation_tasks WHERE history_id = ? LIMIT 1`, historyId)
        if (exported) {
          await this.db.run(`UPDATE history_deletions SET state = 'blocked', last_error = ?, updated_at = ? WHERE operation_id = ?`, 'missing-asset-reference', now(), opId)
          return { rowRemoved: false, outputsRemoved: 0, outputsFailed: 0, sourceRemoved: false, sourceKeepReason: 'missing-asset-reference', retryable: false, warnings: ['此历史缺少原件关联登记，已保留记录、输出与原件以便核对，不自动清理'] }
        }
      }

      const outputs = await this.db.all<(TaskOutputRow & { source_root: string })[]>(
        `SELECT o.task_id, o.kind, o.relative_path, o.backend_name,
                CASE o.kind WHEN 'mono' THEN 'translate' WHEN 'dual' THEN 'translate' WHEN 'md' THEN 'ocr-md' WHEN 'readzip' THEN 'read' ELSE 'ocr-docx' END AS source_root
         FROM task_outputs o
         JOIN translation_tasks t ON t.task_id = o.task_id
         WHERE t.history_id = ?`,
        historyId,
      )
      let outputsRemoved = 0
      let outputsFailed = 0
      const readTaskIds: string[] = []
      for (const output of outputs) {
        if (!isSafeRelativeSegment(output.relative_path)) {
          warnings.push(`输出记录名称无效，已保留记录待重试: ${output.kind}`)
          outputsFailed += 1
          continue
        }
        const root =
          output.kind === 'mono' || output.kind === 'dual'
            ? this.opts.translateDir
            : output.kind === 'md'
              ? this.opts.ocrResultMdDir
              : output.kind === 'readzip'
                ? this.opts.readResultDir
                : this.opts.ocrResultDocxDir
        if (output.kind === 'readzip') readTaskIds.push(output.task_id)
        const file = path.join(root, output.relative_path)
        // 用资产身份（task_outputs 唯一文件名）删除；缺失不算失败，避免可重试循环
        const removed = await removeFileWithinTrustedRoots(file, [root])
        if (removed.removed) outputsRemoved += 1
        else if (removed.reason !== 'missing') outputsFailed += 1
      }

      // 精读解包目录随 zip 输出一并清理；失败计为可重试，避免残留孤儿目录
      for (const readTaskId of readTaskIds) {
        if (!/^[0-9a-f-]{36}$/.test(readTaskId)) continue
        const extractDir = path.join(this.opts.readResultDir, `${readTaskId}-extract`)
        const present = await fs.lstat(extractDir).then(() => true).catch(() => false)
        if (!present) continue
        try {
          await fs.rm(extractDir, { recursive: true, force: true })
          outputsRemoved += 1
        } catch {
          outputsFailed += 1
          warnings.push('精读解析内容目录清理失败，可稍后重试')
        }
      }

      let sourceRemoved = false
      let sourceKeepReason = ''
      let pendingSource: { asset_uid: string; relative_path: string } | null = null
      if (ref) {
        const refs = await this.db.all<Array<{ history_id: number; biz: string }>>(
          `SELECT ref.history_id, th.ext1 AS biz
           FROM history_asset_refs ref JOIN translate_history th ON th.id = ref.history_id
           WHERE ref.asset_uid = ? AND th.ext1 IN ('pdf','ocr','read')`,
          ref.asset_uid,
        )
        const leases = await this.db.all<Array<{ task_id: string; state: string }>>(
          `SELECT task_id, state FROM translation_tasks WHERE asset_uid = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`,
          ref.asset_uid,
        )
        const decision = decideOriginalRemoval({
          removeSource,
          ownHistoryId: historyId,
          refs: refs.map(r => ({ historyId: r.history_id, biz: r.biz as Biz })),
          leases: leases.map(l => ({ taskId: l.task_id, state: l.state as TaskState })),
        })
        sourceKeepReason = decision.reason
        if (decision.action === 'remove') {
          const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, ref.asset_uid)
          if (asset && isSafeRelativeSegment(asset.relative_path)) {
            pendingSource = { asset_uid: asset.asset_uid, relative_path: asset.relative_path }
          }
        } else if (retryBlockedAsset === ref.asset_uid) {
          // An earlier original cleanup is unrecoverable. Preserve any newer reader/task and finish only the retry row.
          sourceKeepReason = decision.reason
          warnings.push('此前原件清理受阻或存在未知任务：本次仅完成记录清理，原件及保护登记保留')
        }
      }

      // 输出删除失败保守阻止业务行删除：记录保持可重试，不出现文件在而记录失联。
      if (outputsFailed > 0) {
        await this.db.run(
          `UPDATE history_deletions SET state = 'pending', last_error = ?, updated_at = ? WHERE operation_id = ?`,
          'output-removal-failed',
          now(),
          opId,
        )
        return {
          rowRemoved: false,
          outputsRemoved,
          outputsFailed,
          sourceRemoved: false,
          sourceKeepReason: 'output-removal-failed-retryable',
          retryable: true,
          warnings,
        }
      }

      // 顺序保障：先事务删业务行/关联并持久化 pendingSource，再删原件文件；
      // 原件删除失败仅记录可重试操作，绝不出现原件已删而行悬空。
      await inTransaction(this.db, async () => {
        await this.db.run(`DELETE FROM translate_history WHERE id = ?`, historyId)
        await this.db.run(`DELETE FROM history_asset_refs WHERE history_id = ?`, historyId)
        await this.db.run(`DELETE FROM read_progress WHERE history_id = ?`, historyId)
        await this.db.run(`DELETE FROM task_outputs WHERE task_id IN (SELECT task_id FROM translation_tasks WHERE history_id = ?)`, historyId)
        await this.db.run(`DELETE FROM translation_tasks WHERE history_id = ?`, historyId)
        if (pendingSource) {
          await this.db.run(
            `UPDATE history_deletions SET asset_uid = ?, source_root_kind = 'originals', source_relative_path = ?, state = 'pending', remove_source = ?, updated_at = ? WHERE operation_id = ?`,
            pendingSource.asset_uid,
            pendingSource.relative_path,
            removeSource ? 1 : 0,
            now(),
            opId,
          )
        }
      })
      if (pendingSource) {
        const originalAbs = path.join(this.opts.originalsDir, pendingSource.relative_path)
        const removed = await removeFileWithinTrustedRoots(originalAbs, [this.opts.originalsDir])
        // Missing is already-clean: do not leave a retryable partial-failure toast for an absent file.
        sourceRemoved = removed.removed || removed.reason === 'missing'
        if (sourceRemoved) {
          // 删除资产记录前再次确认无新引用（防 ABA：同内容新恢复后旧路径被复用）
          const recheckRefs = await this.db.get<{ c: number }>(
            `SELECT COUNT(*) AS c FROM history_asset_refs WHERE asset_uid = ?`,
            pendingSource.asset_uid,
          )
          await this.finishRemovedAsset(pendingSource.asset_uid, opId)
          if (this.deletionConflict) {
            this.deletionConflict = ''
            await this.db.run(`UPDATE history_deletions SET state = 'blocked', last_error = ?, updated_at = ? WHERE operation_id = ?`, 'asset-referenced-after-check', now(), opId)
            warnings.push('清理期间出现新的任务/引用：保留原件登记，后续请人工核对后再清理')
          }
        } else {
          // 保留 pending：下次操作/启动恢复可重试。权限/越界错误不鼓励反复重试。
          const nonRetryable = removed.reason === 'path-outside-trusted-roots' || removed.reason === 'symlink-refused' || removed.reason === 'reparse-point-refused' || removed.reason === 'not-a-regular-file'
          await this.db.run(
            `UPDATE history_deletions SET state = ?, last_error = ?, updated_at = ? WHERE operation_id = ?`,
            nonRetryable ? 'blocked' : 'pending',
            removed.reason,
            now(),
            opId,
          )
          warnings.push(nonRetryable ? '原件路径不受信任，保守保留' : '原件副本清理失败，可稍后重试')
        }
      } else {
        await this.retireDeletionOperation(opId)
      }
      return {
        rowRemoved: true,
        outputsRemoved,
        outputsFailed,
        sourceRemoved,
        sourceKeepReason,
        retryable: outputsFailed > 0 || (pendingSource !== null && !sourceRemoved && warnings.some(w => w.includes('可稍后重试'))),
        warnings,
      }
    })
  }

  /**
   * Legacy row deletion: only files inside the configured legacy roots may be
   * touched. Other legacy rows pointing at the same stored name conservatively
   * keep the file. Unparseable/out-of-range paths are record-only.
   */
  async deleteLegacyHistory(historyId: number, removeSource: boolean): Promise<LegacyDeleteResult> {
    return this.enqueue('deleteLegacyHistory', async () => {
      const opId = await this.beginDeletionOperation(historyId, 'legacy', removeSource)
      const history = await this.db.get<{
        ext1: string
        sourceFile: string
        targetFile: string
        ext2: string
        ext3: string
        ext4: string
      }>(`SELECT ext1, sourceFile, targetFile, ext2, ext3, ext4 FROM translate_history WHERE id = ?`, historyId)
      if (!history) {
        await this.retireDeletionOperation(opId)
        return { rowRemoved: false, outputsRemoved: 0, outputsFailed: 0, sourceRemoved: false, sourceKeepReason: 'record-missing', retryable: false, warnings: [] }
      }
      const warnings: string[] = []
      let outputsRemoved = 0
      let outputsFailed = 0

      const attempt = async (root: string, name: string | undefined | null, label: string, legacy: boolean, col: string): Promise<'removed' | 'kept' | 'failed' | 'skipped'> => {
        if (!name) return 'skipped'
        const info = parseLegacySourceName(name)
        if (info.status !== 'ok') {
          warnings.push(`${label} 无法确认归属，仅删除记录并保留文件`)
          return 'kept'
        }
        // 旧删除严格限定在已确认的应用配置根旧存储范围：resolve 后必须仍在目录内，仅普通文件
        const file = path.join(root, name)
        if (!resolveWithinTrustedRoots(file, [root])) {
          warnings.push(`${label} 路径越界，仅删除记录并保留文件`)
          return 'kept'
        }
        const exists = await fs.stat(file).then(s => s.isFile()).catch(() => false)
        if (!exists) return 'skipped'
        // 旧记录不做精确引用计数：同名列存在其它旧行/新资产输出即保守保留并报告
        const shared = await this.db.get<{ c: number }>(
          `SELECT COUNT(*) AS c FROM translate_history WHERE id != ? AND ${col} = ?`,
          historyId,
          name,
        )
        if (Number(shared?.c ?? 0) > 0) {
          warnings.push(`${label} 与其它历史记录共用，保守保留文件`)
          return 'kept'
        }
        // 新库同业务唯一任务输出保护：旧删除不能误删新 task 输出
        const taskShared = await this.db.get<{ c: number }>(
          `SELECT COUNT(*) AS c FROM task_outputs WHERE relative_path = ?`,
          name,
        )
        if (Number(taskShared?.c ?? 0) > 0) {
          warnings.push(`${label} 与当前任务输出同名，保守保留文件`)
          return 'kept'
        }
        if (legacy) {
          const decision = decideLegacyFileRemoval({
            removeSource,
            sharedWithOtherRows: false,
            knownLegacyRoot: true,
            exists: true,
          })
          if (decision.action === 'keep') {
            warnings.push(`${label} ${decision.reason}`)
            return 'kept'
          }
        }
        // 缺失不算失败（幂等）；其它原因才算可重试失败
        const removal = await removeFileWithinTrustedRoots(file, [root])
        if (removal.removed) return 'removed'
        if (removal.reason === 'missing') return 'skipped'
        return 'failed'
      }

      if (history.ext1 === 'ocr') {
        const imageRoot = history.ext2 === 'image' ? this.opts.ocrImageDir : this.opts.uploadDir
        for (const [root, name, label, col] of [
          [this.opts.ocrResultMdDir, history.ext4, 'MD 输出', 'ext4'],
          [this.opts.ocrResultDocxDir, history.ext3, 'DOCX 输出', 'ext3'],
        ] as const) {
          const result = await attempt(root, name, label, false, col)
          if (result === 'removed') outputsRemoved += 1
          else if (result === 'failed') outputsFailed += 1
        }
        if (outputsFailed > 0) {
          await this.db.run(
            `UPDATE history_deletions SET state = 'pending', last_error = ?, updated_at = ? WHERE operation_id = ?`,
            'legacy-output-removal-failed', now(), opId,
          )
          return {
            rowRemoved: false, outputsRemoved, outputsFailed, sourceRemoved: false,
            sourceKeepReason: 'legacy-output-removal-failed-retryable', retryable: true, warnings,
          }
        }
        const sourceResult = removeSource
          ? await attempt(imageRoot, history.sourceFile, '源文件', true, 'sourceFile')
          : 'kept'
        await this.db.run(`DELETE FROM translate_history WHERE id = ?`, historyId)
        await this.retireDeletionOperation(opId)
        return {
          rowRemoved: true,
          outputsRemoved,
          outputsFailed,
          sourceRemoved: sourceResult === 'removed',
          sourceKeepReason: sourceResult,
          retryable: outputsFailed > 0,
          warnings,
        }
      }

      for (const [root, name, label, col] of [
        [this.opts.translateDir, history.targetFile, '单语译文', 'targetFile'],
        [this.opts.translateDir, history.ext2, '双语译文', 'ext2'],
      ] as const) {
        const result = await attempt(root, name, label, false, col)
        if (result === 'removed') outputsRemoved += 1
        else if (result === 'failed') outputsFailed += 1
      }
      if (outputsFailed > 0) {
        // 原生旧删除没有足够状态事务，只对确认失败的文件保守保留整条旧记录与原件供用户重试。
        await this.db.run(
          `UPDATE history_deletions SET state = 'pending', last_error = ?, updated_at = ? WHERE operation_id = ?`,
          'legacy-output-removal-failed', now(), opId,
        )
        return {
          rowRemoved: false, outputsRemoved, outputsFailed, sourceRemoved: false,
          sourceKeepReason: 'legacy-output-removal-failed-retryable', retryable: true, warnings,
        }
      }
      // 旧历史默认直接删除，原件只按用户原始选择处理；输出无法解析/缺失仍可删旧记录。
      const sourceResult = removeSource
        ? await attempt(this.opts.uploadDir, history.sourceFile, '源文件', true, 'sourceFile')
        : 'kept'
      await this.db.run(`DELETE FROM translate_history WHERE id = ?`, historyId)
      await this.retireDeletionOperation(opId)
      return {
        rowRemoved: true,
        outputsRemoved,
        outputsFailed,
        sourceRemoved: sourceResult === 'removed',
        sourceKeepReason: sourceResult,
        retryable: outputsFailed > 0,
        warnings,
      }
    })
  }

  // ============================ recovery ============================

  /** Startup scan: settle interrupted tasks conservatively, resume pending deletions. */
  async recoveryScan(): Promise<string[]> {
    const notes: string[] = []
    const tasks = await this.db.all<Array<{ task_id: string; state: string; backend_started: number; history_id: number }>>(
      `SELECT task_id, state, backend_started, history_id FROM translation_tasks WHERE state NOT IN ('succeeded','failed','cancelled')`,
    )
    for (const task of tasks) {
      const decision = recoverTaskState(task.state as TaskState, Boolean(task.backend_started), Number(task.history_id) > 0)
      if (decision.state !== task.state || decision.state === 'cancelled' || decision.state === 'failed') {
        await this.db.run(
          `UPDATE translation_tasks SET state = ?, last_error = ?, updated_at = ? WHERE task_id = ?`,
          decision.state,
          decision.reason,
          now(),
          task.task_id,
        )
      }
      if (decision.cleanupWorkDir) await this.cleanupTaskWorkDir(task.task_id)
      notes.push(`task ${task.task_id}: ${decision.reason}`)
    }
    // 真实续做遗留删除：按持久化的资产身份重放文件清理，而不是只记字符串
    const deletions = await this.db.all<Array<{
      operation_id: string
      history_id: number
      asset_uid: string
      source_root_kind: string
      source_relative_path: string
      remove_source: number
    }>>(
      `SELECT operation_id, history_id, asset_uid, source_root_kind, source_relative_path, remove_source
       FROM history_deletions WHERE state = 'pending'`,
    )
    for (const deletion of deletions) {
      const row = await this.db.get<{ id: number }>(`SELECT id FROM translate_history WHERE id = ?`, deletion.history_id)
      if (row) {
        // 行仍存在（上次事务未落地）：沿用用户原始核对选择，绝不擅自改为删除原件。
        try {
          const removeSource = Number(deletion.remove_source) === 1
          const result = deletion.source_root_kind === 'legacy'
            ? await this.deleteLegacyHistory(deletion.history_id, removeSource)
            : await this.deleteHistory(deletion.history_id, removeSource)
          if (result.rowRemoved) notes.push(`deletion ${deletion.operation_id}: replayed`)
          else notes.push(`deletion ${deletion.operation_id}: replay-retry-later`)
        } catch (error) {
          notes.push(`deletion ${deletion.operation_id}: replay-failed ${error instanceof Error ? error.message : String(error)}`)
        }
        continue
      }
      if (deletion.source_root_kind !== 'originals') {
        // 旧数据删除是尽力清理的记录操作；失败已在结果中披露，不留下永久重试队列。
        await this.retireDeletionOperation(deletion.operation_id)
        continue
      }
      if (Number(deletion.remove_source) !== 1) {
        await this.retireDeletionOperation(deletion.operation_id)
        continue
      }
      // 行已删：补做原件文件清理
      if (deletion.asset_uid && deletion.source_root_kind === 'originals' && deletion.source_relative_path) {
        const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, deletion.asset_uid)
        if (asset) {
          const refs = await this.db.all<Array<{ history_id: number }>>(
            `SELECT history_id FROM history_asset_refs WHERE asset_uid = ?`,
            deletion.asset_uid,
          )
          const leases = await this.db.all<Array<{ task_id: string; state: string }>>(
            `SELECT task_id, state FROM translation_tasks WHERE asset_uid = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`,
            deletion.asset_uid,
          )
          // 恢复期间同内容已换路径才视为新的副本；仍在同一登记路径的普通文件则重放原清理。
          if (asset.relative_path !== deletion.source_relative_path) {
            notes.push(`deletion ${deletion.operation_id}: original-was-restored-keep`)
            await this.db.run(
              `UPDATE history_deletions SET state = 'done', last_error = ?, updated_at = ? WHERE operation_id = ?`,
              'original-was-restored-keep', now(), deletion.operation_id,
            )
            continue
          }
          const orphanExport = await this.db.get<{ id: number }>(
        `SELECT t.history_id AS id FROM translation_tasks t
         JOIN translate_history th ON th.id = t.history_id
         WHERE t.asset_uid = ? AND t.state = 'succeeded' AND t.history_id > 0
         AND NOT EXISTS (SELECT 1 FROM history_asset_refs r WHERE r.history_id = t.history_id) LIMIT 1`,
        deletion.asset_uid,
      )
          if (refs.length === 0 && leases.length === 0 && !orphanExport && asset.relative_path === deletion.source_relative_path && isSafeRelativeSegment(deletion.source_relative_path)) {
            // A crash must not turn recovery into blind deletion: only still-matching registered bytes can be swept.
            const candidate = await this.readTaskOutput(this.opts.originalsDir, asset.relative_path)
            const candidateDigest = candidate.path ? await hashFile(candidate.path).catch(() => null) : null
            if (candidate.path && (!candidateDigest || candidateDigest.md5 !== asset.md5 || candidateDigest.sha256 !== asset.sha256 || candidateDigest.byteSize !== asset.byte_size)) {
              await this.db.run(`UPDATE history_deletions SET state = 'blocked', last_error = ?, updated_at = ? WHERE operation_id = ?`, 'original-bytes-changed', now(), deletion.operation_id)
              notes.push(`deletion ${deletion.operation_id}: original-fingerprint-changed-keep`)
              continue
            }
            const removed = await removeFileWithinTrustedRoots(
              path.join(this.opts.originalsDir, deletion.source_relative_path),
              [this.opts.originalsDir],
            )
            if (removed.removed || removed.reason === 'missing') {
              await this.db.run(`DELETE FROM document_assets WHERE asset_uid = ?`, deletion.asset_uid)
              await this.db.run(`DELETE FROM translation_tasks WHERE asset_uid = ? AND state = 'succeeded' AND history_id > 0 AND NOT EXISTS (SELECT 1 FROM history_asset_refs WHERE history_id = translation_tasks.history_id)`, deletion.asset_uid)
            } else if (removed.reason === 'not-a-regular-file' || removed.reason === 'symlink-refused' || removed.reason === 'reparse-point-refused') {
              // 不把被占位/损坏的路径当成功完成，也不删除资产身份；只标记需人工处理。
              await this.db.run(
                `UPDATE history_deletions SET state = 'blocked', last_error = ?, updated_at = ? WHERE operation_id = ?`,
                removed.reason, now(), deletion.operation_id,
              )
              notes.push(`deletion ${deletion.operation_id}: original-path-obstructed-keep`)
              continue
            } else {
              // 清理失败保留 pending：不丢资产身份，可重试，防 ABA
              await this.db.run(
                `UPDATE history_deletions SET state = 'pending', last_error = ?, updated_at = ? WHERE operation_id = ?`,
                removed.reason,
                now(),
                deletion.operation_id,
              )
              notes.push(`deletion ${deletion.operation_id}: pending-retry-available`)
              continue
            }
          } else if (refs.length > 0 || leases.length > 0 || orphanExport) {
            // A concurrent/new reference (or a succeeded export whose registration is inconsistent) still has a
            // reader. Do not report this interrupted original cleanup as done while retaining the asset and bytes.
            await this.db.run(
              `UPDATE history_deletions SET state = 'blocked', last_error = ?, updated_at = ? WHERE operation_id = ?`,
              orphanExport ? 'missing-asset-reference' : 'original-kept-by-reference', now(), deletion.operation_id,
            )
            notes.push(`deletion ${deletion.operation_id}: original-kept-by-reference`)
            continue
          }
        }
      }
      await this.retireDeletionOperation(deletion.operation_id)
      notes.push(`deletion ${deletion.operation_id}: retired`)
    }
    return notes
  }

  /** 由用户显式重试已经删掉历史行、仅剩原件清理的幂等操作；不自行删已经 blocked 的对象。 */
  async retryPendingDeletion(historyId: number): Promise<boolean> {
    return this.enqueue('retryPendingDeletion', async () => {
      // 优先重试可处理的未完成操作；同记录早先失败的旧日志不应遮蔽后一次已成功或仍待处理的删除。
      const deletion = await this.db.get<{
        operation_id: string; history_id: number; asset_uid: string; source_root_kind: string;
        source_relative_path: string; remove_source: number; state: string
      }>(
        `SELECT operation_id, history_id, asset_uid, source_root_kind, source_relative_path, remove_source, state
         FROM history_deletions WHERE history_id = ? AND state IN ('pending','blocked','done')
         ORDER BY CASE state WHEN 'pending' THEN 0 WHEN 'blocked' THEN 1 ELSE 2 END, created_at DESC LIMIT 1`,
        historyId,
      )
      if (!deletion) return false
      // Prioritize still-open work: a retryable blocked removal must not be hidden behind an earlier done log.
      const existing = await this.db.get<{ id: number }>(`SELECT id FROM translate_history WHERE id = ?`, historyId)
      // 记录仍在时由 resumeInterruptedDeletion 在队列外调用幂等删除入口；这里只续做已删除记录的原件清理，避免嵌套入队。
      if (existing) return false
      if (deletion.source_root_kind !== 'originals' || Number(deletion.remove_source) !== 1 || !deletion.asset_uid) return deletion.state === 'done'
      const asset = await this.db.get<AssetRow>(`SELECT * FROM document_assets WHERE asset_uid = ?`, deletion.asset_uid)
      if (!asset) {
        if (deletion.state === 'done') return true
        // A missing registration alone is not proof that a succeeded export has no reader. Do not sweep a path
        // unless it is missing; an existing file without its registration must be left untouched for reconciliation.
        const stillOccupied = await fs.lstat(path.join(this.opts.originalsDir, deletion.source_relative_path)).then(() => true).catch(() => false)
        if ((deletion.state === 'blocked' || deletion.state === 'pending') && !stillOccupied) {
          // 资产身份与文件路径都已不存在：没有可清理原件，仅关闭过期的待处理日志。
          await this.retireDeletionOperation(deletion.operation_id, 'original-already-absent')
          return true
        }
        return false
      }
      if (asset.relative_path !== deletion.source_relative_path) {
        // The registration moved to a different copy; never delete the new copy under an old deletion log.
        await this.retireDeletionOperation(deletion.operation_id, 'original-registration-changed')
        return false
      }
      if (asset) {
        const refs = await this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM history_asset_refs WHERE asset_uid = ?`, asset.asset_uid)
        const leases = await this.db.get<{ c: number }>(
          `SELECT COUNT(*) AS c FROM translation_tasks WHERE asset_uid = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown')`,
          asset.asset_uid,
        )
        if (Number(refs?.c ?? 0) > 0 || Number(leases?.c ?? 0) > 0 || !isSafeRelativeSegment(asset.relative_path)) return false
        // An obstructed path was never deleted. After the user repairs it, only the original registered bytes may be swept.
        const candidate = await this.readTaskOutput(this.opts.originalsDir, asset.relative_path)
        const candidateDigest = candidate.path ? await hashFile(candidate.path).catch(() => null) : null
        if (!candidateDigest || candidateDigest.md5 !== asset.md5 || candidateDigest.sha256 !== asset.sha256 || candidateDigest.byteSize !== asset.byte_size) {
          await this.db.run(`UPDATE history_deletions SET state = ?, last_error = ?, updated_at = ? WHERE operation_id = ?`, 'blocked', candidate.path ? 'original-bytes-changed' : 'path-obstructed', now(), deletion.operation_id)
          return false
        }
        const removed = await removeFileWithinTrustedRoots(path.join(this.opts.originalsDir, asset.relative_path), [this.opts.originalsDir])
        if (!removed.removed && removed.reason !== 'missing') {
          await this.db.run(`UPDATE history_deletions SET state = ?, last_error = ?, updated_at = ? WHERE operation_id = ?`, 'blocked', removed.reason, now(), deletion.operation_id)
          return false
        }
        await this.finishRemovedAsset(asset.asset_uid, deletion.operation_id)
        if (this.deletionConflict) {
          this.deletionConflict = ''
          await this.db.run(`UPDATE history_deletions SET state = 'blocked', last_error = ?, updated_at = ? WHERE operation_id = ?`, 'asset-referenced-after-check', now(), deletion.operation_id)
          return false
        }
      } else {
        await this.retireDeletionOperation(deletion.operation_id)
      }
      return true
    })
  }

  /** No file deletion beyond this point: finish identity cleanup only if no reader/task has since claimed the asset. */
  private async finishRemovedAsset(assetUid: string, operationId: string): Promise<void> {
    // Called only from already serialized deletion operations; never enqueue again (self-wait deadlock).
    this.deletionConflict = ''
    await inTransaction(this.db, async () => {
        const refs = await this.db.get<{ c: number }>(`SELECT COUNT(*) AS c FROM history_asset_refs WHERE asset_uid = ?`, assetUid)
        const leases = await this.db.get<{ c: number }>(
          `SELECT COUNT(*) AS c FROM translation_tasks WHERE asset_uid = ? AND state IN ('preparing','prepared','running','adopting','cancelling','unknown','succeeded')`,
          assetUid,
        )
        if (Number(refs?.c ?? 0) > 0 || Number(leases?.c ?? 0) > 0) {
          // 业务服务串行且只按 assetUid 创建任务：此时看到活跃引用即表示原件可能已被并发使用，绝不伪装已清理。
          this.deletionConflict = 'asset-referenced-after-check'
          return
        }
        await this.db.run(`DELETE FROM document_assets WHERE asset_uid = ?`, assetUid)
        await this.db.run(`DELETE FROM translation_tasks WHERE asset_uid = ? AND state = 'succeeded' AND history_id > 0`, assetUid)
        await this.db.run(`UPDATE history_deletions SET state = 'done', updated_at = ? WHERE operation_id = ?`, now(), operationId)
    })
  }

  async pendingDeletionOperations(): Promise<Array<{ operation_id: string; history_id: number; state: string }>> {
    return this.db.all<Array<{ operation_id: string; history_id: number; state: string }>>(
      `SELECT operation_id, history_id, state FROM history_deletions WHERE state IN ('pending','blocked')`,
    )
  }

  /** 删除操作先落日志再动文件：中断/部分失败后可按 history_id 重试续做。 */
  private async beginDeletionOperation(historyId: number, sourceRootKind: string, removeSource: boolean): Promise<string> {
    const operationId = crypto.randomUUID()
    // An explicit retry supersedes earlier failed attempts of the same record; old pending logs must not later
    // make a finished deletion look unfinished or shadow the checked original cleanup.
    await this.db.run(
      `UPDATE history_deletions SET state = 'superseded', updated_at = ? WHERE history_id = ? AND state IN ('pending','blocked')`,
      now(), historyId,
    )
    await this.db.run(
      `INSERT INTO history_deletions
       (operation_id, history_id, asset_uid, source_root_kind, source_relative_path, remove_source, state, last_error, created_at, updated_at)
       VALUES (?, ?, '', ?, '', ?, 'pending', '', ?, ?)`,
      operationId,
      historyId,
      sourceRootKind,
      removeSource ? 1 : 0,
      now(),
      now(),
    )
    return operationId
  }

  async retireDeletionOperation(operationId: string, note: string = ''): Promise<void> {
    await this.db.run(`UPDATE history_deletions SET state = 'done', last_error = ?, updated_at = ? WHERE operation_id = ?`, note, now(), operationId)
  }
}
