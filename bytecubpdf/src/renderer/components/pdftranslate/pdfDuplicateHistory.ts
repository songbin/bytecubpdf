/** Presentation and read-only actions for the repeat-translation warning. No renderer/Electron dependency. */
export type PreviewKind = 'mono' | 'dual'

export interface DuplicateHistoryRecord {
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
  preview_kinds: PreviewKind[]
}

export interface SettingField {
  key: string
  label: string
  value: string
  /** The historical snapshot simply did not include this field. */
  absent?: boolean
}

export interface DuplicateHistoryRow {
  key: number
  historyId: number
  createdAt: string
  timeLabel: string
  platform: string
  model: string
  engine: string
  languages: string
  languageCodes: string
  pages: number
  previewKinds: PreviewKind[]
  /** The historical snapshot simply did not save any settings. */
  recorded: boolean
  fields: SettingField[]
}

const languageLabels: Record<string, string> = {
  zh: '简体中文', 'zh-TW': '繁体中文', en: '英文', fr: '法语', de: '德语', ja: '日语', ko: '韩语', ru: '俄语', es: '西班牙语', it: '意大利语',
  am: '阿姆哈拉语', ar: '阿拉伯语', bn: '孟加拉语', bg: '保加利亚语', chr: '切罗基语', el: '希腊语', gu: '古吉拉特语', iw: '希伯来语', hi: '印地语', kn: '卡纳达语', ml: '马拉雅拉姆语', mr: '马拉地语',
  sr: '塞尔维亚语', ta: '泰米尔语', te: '泰卢固语', th: '泰语', ur: '乌尔都语', uk: '乌克兰语',
}

/** Read a persisted timestamp without applying a timezone to an already-local string. */
function displayTime(value: unknown): string {
  if (!value) return '未记录'
  const text = String(value)
  // Current timestamps are ISO strings; legacy rows use SQLite's UTC CURRENT_TIMESTAMP representation.
  const hasZone = /(?:z|[+-]\d\d:?\d\d)$/i.test(text)
  const normalized = /^\d{4}-\d\d-\d\d \d\d:\d\d/.test(text) && !hasZone ? `${text.replace(' ', 'T')}Z` : text
  const date = new Date(normalized)
  if (!Number.isFinite(date.getTime())) return text
  const two = (n: number) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}:${two(date.getSeconds())}`
}

function snapshotFields(snapshot: Record<string, unknown>, languagesDisplay: string): SettingField[] {
  const fields: SettingField[] = []
  const field = (key: string, label: string, present: boolean, value: () => string) => {
    if (present) fields.push({ key, label, value: value() })
    else fields.push({ key, label, value: '未记录', absent: true })
  }
  const has = (key: string) => Object.prototype.hasOwnProperty.call(snapshot, key)
  const onOff = (key: string) => snapshot[key] === true ? '开启' : snapshot[key] === false ? '关闭' : '未记录'
  field('threads', '线程数', has('threads'), () => snapshot.threads == null ? '未记录' : String(snapshot.threads))
  field('max_pages', '最大页数', has('max_pages'), () => snapshot.max_pages === 0 ? '不限' : snapshot.max_pages == null ? '未记录' : `${snapshot.max_pages} 页`)
  field('enable_terms', '启用术语', has('enable_terms'), () => {
    if (snapshot.enable_terms !== true) return onOff('enable_terms')
    if (snapshot.terms_loaded === true) return `开启（已加载 ${snapshot.terms_count ?? 0} 条）`
    if (snapshot.terms_loaded === false) return '开启（术语未加载）'
    return '开启（加载数未记录）'
  })
  field('assistant_name', '翻译助手', has('assistant_name'), () => String(snapshot.assistant_name || '未指定'))
  for (const [key, label] of [
    ['enable_dual', '双语对照'], ['verify_scanned', '扫描检测'], ['enable_ocr', '消除重影'],
    ['enable_table', '翻译表格'], ['disable_rich_text', '禁用富文本'], ['enable_clean', '优化体积'],
  ] as const) {
    field(key, label, has(key), () => onOff(key))
  }
  if (has('source_language') || has('target_language')) {
    fields.push({ key: 'languages', label: '源语言 → 目标语言', value: languagesDisplay === '未记录' ? '未记录' : languagesDisplay })
  } else {
    fields.push({ key: 'languages', label: '源语言 → 目标语言', value: '未记录', absent: true })
  }
  return fields
}

export function readDuplicateSnapshot(raw: unknown): Record<string, unknown> | null {
  if (typeof raw !== 'string') return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Record<string, unknown> : null
  } catch { return null }
}

/** Project every returned record into one table row. Never default absent settings to current form values. */
export function buildDuplicateRows(rawRecords: readonly unknown[]): DuplicateHistoryRow[] {
  const rows: DuplicateHistoryRow[] = []
  const seen = new Set<number>()
  for (const raw of rawRecords) {
    if (!raw || typeof raw !== 'object') continue
    const h = raw as Record<string, unknown>
    const historyId = typeof h.id === 'number' && Number.isSafeInteger(h.id) && h.id > 0 ? h.id : null
    if (historyId == null || seen.has(historyId) || h.biz !== 'pdf') continue
    seen.add(historyId)
    const text = (value: unknown) => typeof value === 'string' ? value : ''
    const platformName = text(h.platformName), modelName = text(h.modelName)
    const engineKey = text(h.translationEngine).toLowerCase()
    const source = text(h.sourceLanguage), target = text(h.targetLanguage)
    const engine = engineKey === 'babeldoc' ? 'BabelDOC' : engineKey === 'pdfmath' ? 'PDFMath 1.x' : engineKey || '未记录'
    const languageCodes = [source, target].filter(Boolean).join(' → ') || '-'
    const languages = [source, target].map(code => languageLabels[code] || code).filter(Boolean).join(' → ') || '未记录'
    const recorded = typeof h.snapshot_json === 'string' && h.snapshot_json.trim().length > 0
    const snapshot = readDuplicateSnapshot(h.snapshot_json) || {}
    const previewKinds = [...new Set((Array.isArray(h.preview_kinds) ? h.preview_kinds : []).filter((k): k is PreviewKind => k === 'mono' || k === 'dual'))]
    const totalPages = Number(h.totalPages)
    rows.push({
      key: historyId,
      historyId,
      createdAt: text(h.createdAt),
      timeLabel: displayTime(h.createdAt),
      platform: platformName || '未记录',
      model: modelName || '未记录',
      engine,
      languages,
      languageCodes,
      pages: Number.isFinite(totalPages) && totalPages >= 0 ? totalPages : 0,
      previewKinds,
      recorded,
      fields: snapshotFields(snapshot, languages),
    })
  }
  return rows
}

export type HistoryDestination = { name: 'PdfTranslate'; query: { panel: 'history'; historyId: string } }
export const historyDestination = (historyId: number): HistoryDestination => ({ name: 'PdfTranslate', query: { panel: 'history', historyId: String(historyId) } })

export interface RelatedHistoryRow {
  key: number
  historyId: number
  timeLabel: string
  engine: string
  platform: string
  model: string
  languages: string
  pages: number
  previewKinds: PreviewKind[]
  isCurrent: boolean
}

/** Rows for the per-record version navigator: one entry per same-original history, newest first. */
export function buildRelatedRows(rawRecords: readonly unknown[], currentId: number | null): RelatedHistoryRow[] {
  const rows: RelatedHistoryRow[] = []
  const seen = new Set<number>()
  for (const raw of rawRecords) {
    if (!raw || typeof raw !== 'object') continue
    const h = raw as Record<string, unknown>
    const historyId = typeof h.id === 'number' && Number.isSafeInteger(h.id) && h.id > 0 ? h.id : null
    if (historyId == null || seen.has(historyId) || h.biz !== 'pdf') continue
    seen.add(historyId)
    const text = (value: unknown) => typeof value === 'string' ? value : ''
    const source = text(h.sourceLanguage), target = text(h.targetLanguage)
    const engineKey = text(h.translationEngine).toLowerCase()
    const totalPages = Number(h.totalPages)
    rows.push({
      key: historyId,
      historyId,
      timeLabel: displayTime(h.createdAt),
      engine: engineKey === 'babeldoc' ? 'BabelDOC' : engineKey === 'pdfmath' ? 'PDFMath 1.x' : engineKey || '未记录',
      platform: text(h.platformName) || '未记录',
      model: text(h.modelName) || '未记录',
      languages: [source, target].map(code => languageLabels[code] || code).filter(Boolean).join(' → ') || '未记录',
      pages: Number.isFinite(totalPages) && totalPages >= 0 ? totalPages : 0,
      previewKinds: [...new Set((Array.isArray(h.preview_kinds) ? h.preview_kinds : []).filter((k): k is PreviewKind => k === 'mono' || k === 'dual'))],
      isCurrent: currentId != null && historyId === currentId,
    })
  }
  rows.sort((a, b) => String(b.timeLabel).localeCompare(String(a.timeLabel)) || b.historyId - a.historyId)
  return rows
}

type GuardApi = { docUnsettledBizTasks(input: { biz: 'pdf' }): Promise<{ ok: boolean; data?: Array<{ task_id: string; state: string }>; error?: string } | undefined> }
/** Before a user-confirmed retranslation, still refuse while another run's outcome is unknown. */
export async function canContinueTranslation(api: GuardApi): Promise<{ proceed: boolean; blocked?: boolean; error?: string }> {
  try {
    const check = await api.docUnsettledBizTasks({ biz: 'pdf' })
    if (!check?.ok || !Array.isArray(check.data)) return { proceed: false, error: '无法确认后端任务状态，本次未启动翻译，请稍后重试' }
    const blocked = check.data.some(t => t.state === 'unknown' || t.state === 'cancelling')
    return blocked ? { proceed: false, blocked: true, error: '存在状态未确认的翻译任务，请先确认后端已停止并解除保护，再继续翻译' } : { proceed: true }
  } catch { return { proceed: false, error: '无法确认后端任务状态，本次未启动翻译，请稍后重试' } }
}
