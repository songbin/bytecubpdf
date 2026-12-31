import { ipcMain, BrowserWindow, dialog, shell } from 'electron'
import path from 'path'
import { DocumentAssetService, type AdoptInput, type Biz, type DeleteResult, type LegacyDeleteResult, type OcrHistoryInput, type PdfHistoryInput, type PreparedTask, type ReadResult } from './services/document/DocumentAssetService'
import { ReadParseService } from './services/document/ReadParseService'
import { isBiz } from '@/shared/bizTypes'

const MAX_MD_BYTES = 20 * 1024 * 1024
const MAX_CONTENT_LIST_BYTES = 20 * 1024 * 1024

function broadcast(channel: string, payload: unknown) {
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.webContents.isDestroyed()) window.webContents.send(channel, payload)
  }
}

export function setupDocumentIpc(service: DocumentAssetService) {
  const readParseService = new ReadParseService(service, broadcast)

  ipcMain.handle('doc:stage', async (_event, payload: { filePath: string; displayName: string; biz: Biz }) => {
    try {
      if (!payload || typeof payload.filePath !== 'string' || !payload.filePath || payload.filePath.length > 4096 || typeof payload.displayName !== 'string' || payload.displayName.length > 512) {
        throw new Error('参数无效')
      }
      if (!isBiz(payload.biz)) throw new Error('业务类型无效')
      const result = await service.stageFile(payload.filePath, payload.displayName, payload.biz)
      return { ok: true, data: result }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:verify', async (_event, payload: { handle: string; displayName: string; biz: Biz }) => {
    try {
      if (!payload || typeof payload.handle !== 'string' || typeof payload.displayName !== 'string') {
        throw new Error('参数无效')
      }
      if (!isBiz(payload.biz)) throw new Error('业务类型无效')
      const result = await service.verifyStaging(payload.handle, payload.displayName, payload.biz)
      return { ok: true, data: result }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:prepare', async (_event, payload: {
    handle: string
    assetUid?: string
    displayName: string
    biz: Biz
    snapshot: unknown
  }): Promise<{ ok: boolean; data?: PreparedTask; error?: string }> => {
    try {
      if (!payload || typeof payload.displayName !== 'string') {
        throw new Error('参数无效')
      }
      if (!isBiz(payload.biz)) throw new Error('业务类型无效')
      const data = await service.prepareTask({
        handle: typeof payload.handle === 'string' ? payload.handle : undefined,
        assetUid: typeof payload.assetUid === 'string' ? payload.assetUid : undefined,
        displayName: payload.displayName,
        biz: payload.biz,
        snapshot: payload.snapshot,
      })
      return { ok: true, data }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:running', async (_event, payload: { taskId: string; backendTaskId: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') throw new Error('参数无效')
      await service.markRunning(payload.taskId, payload.backendTaskId ?? '')
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:cancelling', async (_event, payload: { taskId: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') throw new Error('参数无效')
      await service.markCancelling(payload.taskId)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:cancelled', async (_event, payload: { taskId: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') throw new Error('参数无效')
      await service.markCancelled(payload.taskId)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:failed', async (_event, payload: { taskId: string; error: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') throw new Error('参数无效')
      await service.markFailed(payload.taskId, String(payload.error ?? ''))
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:unknown', async (_event, payload: { taskId: string; error: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string' || typeof payload.error !== 'string') throw new Error('参数无效')
      const current = await service.taskState(payload.taskId)
      if (!current) throw new Error('任务不存在')
      // Ended/adopting tasks must not be turned unknown by a late UI notice; they retain save/retry state.
      if (current !== 'running' && current !== 'cancelling') return { ok: true, unchanged: true }
      await service.markUnknown(payload.taskId, payload.error)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:release-unsettled', async (_event, payload: { taskId: string; biz: Biz; explicitConfirmed: boolean }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string' || !isBiz(payload.biz) || payload.explicitConfirmed !== true) {
        throw new Error('必须明确确认相关后端任务已停止后才能解除保护')
      }
      // Only unsettled tasks (never confirmed success/outputs or active running tasks) reach the service's
      // explicit user reconciliation. A late network event can never invoke this handler itself.
      const result = await service.releaseUnsettledTask(payload.taskId, payload.biz)
      broadcast('doc:task-released', { taskId: payload.taskId, biz: payload.biz })
      return { ok: true, data: result }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:adopt-output', async (_event, payload: AdoptInput) => {
    try {
      if (!payload || typeof payload.task_id !== 'string' || typeof payload.backend_name !== 'string') {
        throw new Error('参数无效')
      }
      await service.adoptOutput(payload)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:commit-pdf', async (_event, payload: { taskId: string; history: PdfHistoryInput }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string' || !payload.history) throw new Error('参数无效')
      const commit = await service.commitPdfHistory(payload.taskId, payload.history)
      broadcast('doc:committed', { business: 'pdf', historyId: commit.historyId })
      return { ok: true, data: commit }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:commit-ocr', async (_event, payload: { taskId: string; history: OcrHistoryInput }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string' || !payload.history) throw new Error('参数无效')
      const commit = await service.commitOcrHistory(payload.taskId, payload.history)
      broadcast('doc:committed', { business: 'ocr', historyId: commit.historyId })
      return { ok: true, data: commit }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:duplicate-warnings', async (_event, payload: { assetUid?: string; md5?: string; biz: Biz }) => {
    try {
      if (!payload || (typeof payload.assetUid !== 'string' && typeof payload.md5 !== 'string') || !isBiz(payload.biz)) {
        throw new Error('参数无效')
      }
      // 优先按资产身份查询；旧调用方（按 md5）由服务内部兼容映射
      const assetUid = typeof payload.assetUid === 'string'
        ? payload.assetUid
        : await service.assetUidByMd5(String(payload.md5))
      return { ok: true, data: await service.duplicateWarnings(assetUid, payload.biz) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:history-kind', async (_event, payload: { historyId: number }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) return 'missing'
      return await service.historyKind(payload.historyId)
    } catch {
      return 'missing'
    }
  })

  ipcMain.handle('doc:unsettled-biz-tasks', async (_event, payload: { biz: Biz }) => {
    try {
      if (!payload || !isBiz(payload.biz)) throw new Error('参数无效')
      return { ok: true, data: await service.unsettledBizTasks(payload.biz) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:read-record', async (_event, payload: { historyId: number; kind: string }): Promise<ReadResult> => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) {
        return { path: null, displayName: '', missing: true }
      }
      const result = await service.readForRecord(payload.historyId, String(payload.kind ?? ''))
      if (result.path && typeof result.path === 'string') {
        // 有界解析：返回前确认在受信目录内，越界视为缺失
        const trustRoots = [
          service.originalsRoot(),
          service.translateRoot(),
          service.uploadRoot(),
          service.ocrMdRoot(),
          service.ocrDocxRoot(),
          service.ocrImageRoot(),
          service.readRoot(),
        ].map(root => root && path.resolve(root)).filter(Boolean) as string[]
        const resolved = path.resolve(result.path)
        const trusted = trustRoots.some(root => resolved === root || resolved.startsWith(root + path.sep))
        if (!trusted) return { path: null, displayName: result.displayName, missing: true }
      }
      return result
    } catch (error) {
      return { path: null, displayName: '', missing: true }
    }
  })

  ipcMain.handle('doc:read-output', async (_event, payload: { taskId: string; kind: string }): Promise<ReadResult> => {
    try {
      if (!payload || typeof payload.taskId !== 'string' || !['mono', 'dual', 'md', 'docx', 'readzip'].includes(payload.kind)) {
        return { path: null, displayName: '', missing: true }
      }
      return await service.readTaskOutputForPreview(payload.taskId, payload.kind)
    } catch {
      return { path: null, displayName: '', missing: true }
    }
  })

  ipcMain.handle('doc:open-record', async (_event, payload: { historyId: number; kind: 'md' | 'docx' }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0 || payload.kind !== 'docx') {
        return { ok: false, error: '参数无效' }
      }
      // 只打开登记的输出，绝不把渲染层传来的路径直接交给系统应用。
      const result = await service.readForRecord(payload.historyId, 'docx')
      if (!result.path) return { ok: false, error: 'Word 文件不存在或已缺失' }
      const failure = await shell.openPath(result.path)
      return failure ? { ok: false, error: failure } : { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:related-histories', async (_event, payload: { historyId: number }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) throw new Error('参数无效')
      return { ok: true, data: await service.relatedHistories(payload.historyId) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:discard-staging', async (_event, payload: { handle: string }) => {
    try {
      if (!payload || typeof payload.handle !== 'string') throw new Error('参数无效')
      return { ok: true, removed: await service.discardStaging(payload.handle) }
    } catch (error) {
      return { ok: false, removed: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:retry-pending-deletion', async (_event, payload: { historyId: number }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) throw new Error('参数无效')
      const resumed = await service.resumeInterruptedDeletion(payload.historyId)
      if (resumed) {
        broadcast('doc:deleted', { historyId: payload.historyId })
        return { ok: true, done: true }
      }
      // The row can be removed while its original/file output cleanup is still retryable. Finish only by rechecking;
      // otherwise report done:false so the UI never claims that protected or obstructed files were removed.
      return { ok: true, done: await service.retryPendingDeletion(payload.historyId) }
    } catch (error) {
      return { ok: false, done: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:read-text', async (_event, payload: { historyId: number; kind: 'md' | 'docx' | 'pdf' }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) {
        return { ok: false, error: '参数无效' }
      }
      if (payload.kind !== 'md') {
        return { ok: false, error: '该文件类型不支持文本读取，请用系统应用打开' }
      }
      // 受控读取：历史ID+kind 由主进程绑定解析并读取，renderer 不传任意绝对路径
      const resolved = await service.readForRecord(payload.historyId, payload.kind)
      if (!resolved.path) return { ok: false, error: '文件不存在或已缺失' }
      return await service.readTextBounded(resolved.path, payload.kind, MAX_MD_BYTES)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:delete-history', async (_event, payload: { historyId: number; removeSource: boolean }): Promise<DeleteResult> => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) {
        throw new Error('参数无效')
      }
      const result = await service.deleteHistory(payload.historyId, payload.removeSource === true)
      if (result.rowRemoved) broadcast('doc:deleted', { historyId: payload.historyId })
      return result
    } catch (error) {
      return {
        rowRemoved: false,
        outputsRemoved: 0,
        outputsFailed: 0,
        sourceRemoved: false,
        sourceKeepReason: 'error',
        retryable: true,
        warnings: [error instanceof Error ? error.message : String(error)],
      }
    }
  })

  ipcMain.handle('doc:delete-legacy-history', async (_event, payload: { historyId: number; removeSource: boolean }): Promise<LegacyDeleteResult> => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) {
        throw new Error('参数无效')
      }
      const result = await service.deleteLegacyHistory(payload.historyId, payload.removeSource === true)
      if (result.rowRemoved) broadcast('doc:deleted', { historyId: payload.historyId })
      return result
    } catch (error) {
      return {
        rowRemoved: false,
        outputsRemoved: 0,
        outputsFailed: 0,
        sourceRemoved: false,
        sourceKeepReason: 'error',
        retryable: true,
        warnings: [error instanceof Error ? error.message : String(error)],
      }
    }
  })

  ipcMain.handle('doc:restore-candidate', async (_event, payload: { handle: string; biz: Biz }) => {
    try {
      if (!payload || typeof payload.handle !== 'string' || !isBiz(payload.biz)) throw new Error('参数无效')
      return { ok: true, data: await service.restoreCandidate(payload.handle, payload.biz) }
    } catch (error) {
      return { ok: false, data: { restoreRequired: false }, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:restore-original', async (_event, payload: { handle: string; assetUid: string; biz?: Biz }) => {
    try {
      if (!payload || typeof payload.handle !== 'string' || typeof payload.assetUid !== 'string' || (payload.biz !== undefined && !isBiz(payload.biz))) {
        throw new Error('参数无效')
      }
      const asset = await service.restoreOriginal(payload.assetUid, { handle: payload.handle, biz: payload.biz ?? 'pdf' })
      return { ok: true, data: asset }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:original-info', async (_event, payload: { assetUid: string }) => {
    try {
      if (!payload || typeof payload.assetUid !== 'string') throw new Error('参数无效')
      return { ok: true, data: await service.originalInfo(payload.assetUid) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:task-exists', async (_event, payload: { taskId: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') return false
      return await service.taskExists(payload.taskId)
    } catch {
      return false
    }
  })

  ipcMain.handle('doc:cleanup-finished', async (_event, payload: { taskId: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') throw new Error('参数无效')
      await service.cleanupFinishedTask(payload.taskId)
      return { ok: true }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  // ============================ 论文精读（read biz） ============================

  ipcMain.handle('doc:read-parse', async (_event, payload: { taskId: string }) => {
    try {
      if (!payload || typeof payload.taskId !== 'string') throw new Error('参数无效')
      return await readParseService.startParse(payload.taskId)
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:list-read-histories', async (_event, payload: { page?: number; pageSize?: number }) => {
    try {
      const page = Number(payload?.page ?? 1)
      const pageSize = Number(payload?.pageSize ?? 20)
      return { ok: true, data: await service.listReadHistories(page, pageSize) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  /** 解析记录 Tab：read 业务任务级历史（含失败/取消）。 */
  ipcMain.handle('doc:list-read-parse-tasks', async (_event, payload: { limit?: number }) => {
    try {
      return { ok: true, data: await service.listReadParseTasks(Number(payload?.limit ?? 100)) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  /** 精读工作台底稿：markdown 全文 + content_list 块 + 图片资产基址（受信目录内的 file URL）。 */
  ipcMain.handle('doc:read-content', async (_event, payload: { historyId: number }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) throw new Error('参数无效')
      if ((await service.translateBizOf(payload.historyId)) !== 'read') throw new Error('记录不是精读解析结果')
      const md = await service.readForRecord(payload.historyId, 'md')
      if (!md.path) return { ok: true, data: { md: '', blocks: [], assetBase: '', displayName: '' } }
      const meta = await service.readHistoryMeta(payload.historyId)
      const text = await service.readTextBounded(md.path, 'md', MAX_MD_BYTES)
      if (!text.ok) throw new Error(text.error || '底稿读取失败')
      const extractDir = path.dirname(md.path)
      const contentListPath = md.path.replace(/\.md$/i, '.content_list.json')
      let blocks: unknown[] = []
      try {
        const fsMod = await import('fs/promises')
        const stat = await fsMod.stat(contentListPath)
        if (stat.isFile() && stat.size <= MAX_MD_BYTES) {
          const parsed = JSON.parse(await fsMod.readFile(contentListPath, 'utf8'))
          if (Array.isArray(parsed)) blocks = parsed.slice(0, 8000)
        }
      } catch { /* 无 content_list 时回退纯 markdown 渲染 */ }
      const assetBase = `file:///${extractDir.replace(/\\/g, '/').split('/').map((seg, i) => i === 0 ? seg : encodeURIComponent(seg)).join('/')}/`
      return { ok: true, data: { md: text.text ?? '', blocks, assetBase, displayName: meta?.displayName ?? '' } }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:read-get-progress', async (_event, payload: { historyId: number }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) throw new Error('参数无效')
      return { ok: true, data: await service.getReadProgress(payload.historyId) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  ipcMain.handle('doc:read-update-progress', async (_event, payload: {
    historyId: number
    patch: { goal?: string; progressStep?: number; progressDetail?: unknown; readingCard?: unknown }
  }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0 || !payload.patch) throw new Error('参数无效')
      return { ok: true, data: await service.updateReadProgress(payload.historyId, payload.patch) }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })

  /** 精读卡导出：主进程弹保存对话框，只写用户显式选择的路径。 */
  ipcMain.handle('doc:read-export-card', async (_event, payload: { historyId: number }) => {
    try {
      if (!payload || !Number.isSafeInteger(payload.historyId) || payload.historyId <= 0) throw new Error('参数无效')
      if ((await service.translateBizOf(payload.historyId)) !== 'read') throw new Error('记录不是精读解析结果')
      const meta = await service.readHistoryMeta(payload.historyId)
      const progress = await service.getReadProgress(payload.historyId)
      if (!meta || !progress) throw new Error('精读记录不存在')
      let card: Record<string, unknown> = {}
      try { card = JSON.parse(progress.reading_card || '{}') } catch { card = {} }
      const str = (key: string) => String(card[key] ?? '').trim()
      const lines = [
        `# 精读卡：${meta.displayName}`,
        '',
        `- 阅读目标：${progress.goal || '未设置'}`,
        `- 解析服务：${meta.parseServiceName || 'MinerU'}（页数 ${meta.totalPages}）`,
        `- 最近阅读：${progress.updated_at || meta.createdAt}`,
        '',
        '## 研究问题',
        str('question') || '_（未填写）_',
        '',
        '## 方法',
        str('method') || '_（未填写）_',
        '',
        '## 证据与结果',
        str('evidence') || '_（未填写）_',
        '',
        '## 局限',
        str('limitation') || '_（未填写）_',
        '',
        '## 与我的关系',
        str('relation') || '_（未填写）_',
        '',
        '## 我的笔记',
        str('notes') || '_（未填写）_',
        '',
      ]
      const safeName = (meta.displayName || 'paper').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\.pdf$/i, '')
      const window = BrowserWindow.getAllWindows()[0]
      const result = await dialog.showSaveDialog(window, {
        title: '导出精读卡',
        defaultPath: `精读卡-${safeName}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      })
      if (result.canceled || !result.filePath) return { ok: true, canceled: true }
      const fsMod = await import('fs/promises')
      await fsMod.writeFile(result.filePath, lines.join('\n'), { encoding: 'utf8' })
      return { ok: true, canceled: false, filePath: result.filePath }
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
  })
}

export { MAX_MD_BYTES }
