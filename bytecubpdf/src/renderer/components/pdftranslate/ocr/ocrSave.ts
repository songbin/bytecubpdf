/**
 * OCR history persistence is replayable from the frozen completion payload.
 * The injected API is used only by the renderer adapter and isolated tests:
 * no OCR request is re-sent when adoption or commit needs to be retried.
 */
export interface PendingOcrSave {
  version: 1
  taskId: string
  mdName: string
  docxName: string
  platformId: string
  platformName: string
  modelId: string
  modelName: string
  timeConsumed: number
  totalPages: number
  fileType: string
}

export interface OcrSaveApi {
  docAdoptOutput(input: { task_id: string; kind: 'md' | 'docx'; backend_name: string }): Promise<{ ok: boolean; error?: string } | undefined>
  docCommitOcr(input: {
    taskId: string
    history: { platformId: string; platformName: string; modelId: string; modelName: string; timeConsumed: number; totalPages: number; fileType: string }
  }): Promise<{ ok: boolean; data?: { historyId?: number }; error?: string } | undefined>
}

export function createFrozenOcrSave(input: Omit<PendingOcrSave, 'version'> & { version?: number }): PendingOcrSave {
  const text = (value: unknown) => typeof value === 'string' ? value : ''
  const count = (value: unknown) => Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : 0
  return {
    version: 1,
    taskId: text(input.taskId),
    mdName: text(input.mdName),
    docxName: text(input.docxName),
    platformId: text(input.platformId),
    platformName: text(input.platformName),
    modelId: text(input.modelId),
    modelName: text(input.modelName),
    timeConsumed: count(input.timeConsumed),
    totalPages: count(input.totalPages),
    fileType: text(input.fileType),
  }
}

export function restoreFrozenOcrSave(raw: unknown): PendingOcrSave | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null
  const input = raw as Record<string, unknown>
  if (input.version !== 1 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(String(input.taskId)) || typeof input.mdName !== 'string' || !input.mdName) return null
  if (!['platformId', 'platformName', 'modelId', 'modelName', 'docxName', 'fileType'].every(k => typeof input[k] === 'string')) return null
  if (![input.timeConsumed, input.totalPages].every(x => typeof x === 'number' && Number.isFinite(x) && x >= 0)) return null
  return { ...input } as unknown as PendingOcrSave
}

/** Validate/own a detached copy, so saving can never observe subsequent form edits. */
export async function persistOcrResult(api: OcrSaveApi, pending: PendingOcrSave): Promise<number> {
  const snapshot = restoreFrozenOcrSave(JSON.parse(JSON.stringify(pending)))
  if (!snapshot) throw new Error('待保存的识别快照无效')
  if (!/^[0-9a-f-]{36}$/.test(snapshot.taskId)) throw new Error('任务标识无效，无法保存')
  if (!snapshot.mdName) throw new Error('后端未返回 Markdown 文件')
  const mdAdopt = await api.docAdoptOutput({ task_id: snapshot.taskId, kind: 'md', backend_name: snapshot.mdName })
  if (!mdAdopt?.ok) throw new Error(mdAdopt?.error || 'Markdown 领养失败')
  if (snapshot.docxName) {
    const docxAdopt = await api.docAdoptOutput({ task_id: snapshot.taskId, kind: 'docx', backend_name: snapshot.docxName })
    if (!docxAdopt?.ok) throw new Error(docxAdopt?.error || 'DOCX 领养失败')
  }
  const commit = await api.docCommitOcr({
    taskId: snapshot.taskId,
    history: {
      platformId: snapshot.platformId,
      platformName: snapshot.platformName,
      modelId: snapshot.modelId,
      modelName: snapshot.modelName,
      timeConsumed: snapshot.timeConsumed,
      totalPages: snapshot.totalPages,
      fileType: snapshot.fileType,
    },
  })
  if (!commit?.ok) throw new Error(commit?.error || '历史提交失败')
  const id = Number(commit.data?.historyId ?? 0)
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('历史未返回有效记录标识')
  return id
}
