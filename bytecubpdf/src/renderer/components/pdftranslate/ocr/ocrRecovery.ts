/**
 * Renderer-only recovery adapter. Restore bytes come solely from main-process-staged input;
 * the confirmation always describes restoring the registered app copy, never a user folder.
 */
export interface RecoveryBridge {
  docVerify(input: { handle: string; displayName: string; biz: 'pdf' | 'ocr' }): Promise<{ ok: boolean; data?: { asset_uid: string }; error?: string } | undefined>
  docRestoreCandidate(input: { handle: string; biz: 'pdf' | 'ocr' }): Promise<{ ok: boolean; data?: { restoreRequired: boolean; asset_uid?: string; display_name?: string; reason?: string }; error?: string } | undefined>
  docRestoreOriginal(input: { handle: string; assetUid: string; biz: 'pdf' | 'ocr' }): Promise<{ ok: boolean; data?: { asset_uid: string; relative_path: string; state: string }; error?: string } | undefined>
  docDiscardStaging(input: { handle: string }): Promise<{ ok: boolean } | undefined>
}

/**
 * Return a verified asset. If normal verification found a registered original that is missing or damaged,
 * ask for explicit confirmation before restoring from the app-owned staged copy of the SAME bytes.
 * Declining keeps the staging copy, so the user may retry without selecting the file again.
 */
export async function verifyOrRestoreStaged(
  api: RecoveryBridge,
  input: { handle: string; displayName: string; biz: 'pdf' | 'ocr' },
  confirmRestore: (description: string) => Promise<boolean>,
): Promise<{ ok: boolean; assetUid?: string; error?: string; restored?: boolean }> {
  let verified: Awaited<ReturnType<RecoveryBridge['docVerify']>>
  try { verified = await api.docVerify(input) } catch (error) { return { ok: false, error: error instanceof Error ? error.message : String(error) } }
  if (verified?.ok && verified.data?.asset_uid) return { ok: true, assetUid: verified.data.asset_uid, restored: false }
  const candidate = await api.docRestoreCandidate({ handle: input.handle, biz: input.biz }).catch(() => undefined)
  if (!candidate?.ok || !candidate.data?.restoreRequired || !candidate.data.asset_uid) {
    return { ok: false, error: verified?.error || candidate?.error || '文件校验失败' }
  }
  if (candidate.data.reason !== 'missing' && candidate.data.reason !== 'fingerprint-mismatch') return { ok: false, error: verified?.error || '原件当前无法安全恢复' }
  const confirmed = await confirmRestore(candidate.data.reason === 'missing'
    ? '应用内登记的该原件副本缺失。当前选择的文件与登记内容一致；是否用它恢复应用内副本？（不会修改所选源文件）'
    : '应用内登记的该原件可能已损坏。先用当前所选文件校验恢复，旧损坏副本将隔离保留，不直接丢弃。是否继续？')
  if (!confirmed) return { ok: false, error: '已取消恢复原件；本次未修改原件或历史' }
  const restored = await api.docRestoreOriginal({ handle: input.handle, assetUid: candidate.data.asset_uid, biz: input.biz }).catch(error => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
  if (!restored?.ok) return { ok: false, error: restored?.error || '原件恢复未完成，请重试' }
  // Main consumes the staging copy on successful restore. Do not pass that now-stale handle to prepare.
  return { ok: true, assetUid: candidate.data.asset_uid, restored: true }
}

/**
 * Unknown/cancelling protection for PDF or OCR can be released only after explicit external confirmation.
 * This records a cancelled audit entry with no outputs/history; it never asserts backend cancellation succeeded by itself.
 */
export async function releaseConfirmedTask(
  api: { docReleaseUnsettled(input: { taskId: string; biz: 'ocr' | 'pdf'; explicitConfirmed: true }): Promise<{ ok: boolean; error?: string } | undefined> },
  biz: 'ocr' | 'pdf',
  taskIds: string[],
  confirmRelease: (warning: string) => Promise<boolean>,
): Promise<{ ok: boolean; released: boolean; error?: string }> {
  const ids = [...new Set(taskIds)]
  if (!ids.length) return { ok: true, released: false }
  // Unknown or cancelling only, enforced again by the main process under its mutation queue.
  if (ids.length > 1) return { ok: false, released: false, error: '存在多个待确认任务，请在各自页面或刷新后逐一处理' }
  const accepted = await confirmRelease(biz === 'ocr'
    ? '这会解除对未确认识别任务的保护并清理其应用内任务副本，但不会删除已完成历史或原件。请先确认识别后端中没有仍在运行或待写盘的 OCR 任务，并确认旧的取消/识别流程已停止。未停止时不要继续。确认当前后端确已停止？'
    : '这会解除对状态未确认翻译任务的保护并清理其应用内任务副本，不会删除已登记历史或原件。请先确认本机翻译后端中没有仍在运行或待写盘的该任务，并已停止相关流程，或已核实输出了哪些翻译文件以便日后手动导入。未停止时不要继续。确认可以解除保护？')
  if (!accepted) return { ok: false, released: false, error: '已暂缓解除保护' }
  const res = await api.docReleaseUnsettled({ taskId: ids[0], biz, explicitConfirmed: true }).catch(error => ({ ok: false, error: error instanceof Error ? error.message : String(error) }))
  return res?.ok ? { ok: true, released: true } : { ok: false, released: false, error: res?.error || '任务状态未变化，请刷新后重试' }
}
