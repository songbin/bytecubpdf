/**
 * Main-process orchestrator for read (paper close-reading) parse tasks:
 * MinerU cloud parse → adopt the result zip → commit read history.
 * Progress is broadcast to renderers; the state machine, ownership and
 * idempotent commit remain in DocumentAssetService.
 */
import type { DocumentAssetService } from './DocumentAssetService'
import { MineruClient, MineruParseCancelledError } from './MineruClient'

export class ReadParseService {
  private readonly active = new Set<string>()

  constructor(
    private readonly assets: DocumentAssetService,
    private readonly broadcast: (channel: string, payload: unknown) => void,
  ) {}

  /** Fire-and-forget start; the parse continues in the main process and reports via broadcasts. */
  async startParse(taskId: string): Promise<{ ok: boolean; error?: string }> {
    if (!/^[0-9a-f-]{36}$/.test(taskId)) return { ok: false, error: '任务标识无效' }
    if (this.active.has(taskId)) return { ok: false, error: '该解析任务已在进行中' }
    this.active.add(taskId)
    // 立即返回；run() 内的失败通过 markFailed + broadcast 报告，不挂住渲染层
    void this.run(taskId).finally(() => this.active.delete(taskId))
    return { ok: true }
  }

  private async report(taskId: string, progress: number, message: string): Promise<void> {
    this.broadcast('doc:read-progress', { taskId, progress: Math.max(0, Math.min(99, Math.round(progress))), message })
  }

  private async run(taskId: string): Promise<void> {
    try {
      const inputPath = await this.assets.readTaskInputPath(taskId)
      const client = await MineruClient.fromEnvironment()
      const startedAt = Date.now()
      const result = await client.parsePdf(inputPath, this.assets.readRoot(), {
        onProgress: (p) => { void this.report(taskId, p.progress, p.message) },
        onBatch: (batchId) => { void this.assets.markRunning(taskId, batchId).catch(() => undefined) },
        shouldCancel: async () => (await this.assets.taskState(taskId)) === 'cancelling',
      })
      // 领养结果包（running → adopting），随后提交历史（adopting → succeeded）
      await this.assets.adoptOutput({ task_id: taskId, kind: 'readzip', backend_name: result.backendName })
      await this.report(taskId, 97, '正在保存解析结果…')
      const commit = await this.assets.commitReadHistory(taskId, {
        parseServiceName: 'MinerU',
        parseModelName: 'cloud-vlm',
        timeConsumed: Math.round((Date.now() - startedAt) / 1000),
        totalPages: 0, // 0 → commit 内部从 content_list.json 统计实际页数
        errors: [],
      })
      this.broadcast('doc:read-completed', { taskId, ok: true, historyId: commit.historyId })
    } catch (error) {
      if (error instanceof MineruParseCancelledError) {
        // 取消中状态保持不变：由渲染层显式确认后走 doc:cancelled 结束
        this.broadcast('doc:read-completed', { taskId, ok: false, cancelled: true })
        return
      }
      const message = error instanceof Error ? error.message : String(error)
      await this.assets.markFailed(taskId, message).catch(() => undefined)
      this.broadcast('doc:read-completed', { taskId, ok: false, error: message })
    }
  }
}
