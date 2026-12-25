/**
 * Whitelist-based, credential-free snapshot of the effective settings at
 * submission time. Anything outside the whitelist — API keys, URLs that may
 * carry credentials, term content, assistant prompt text — is dropped.
 */

export type SnapshotBiz = 'pdf' | 'ocr'

const PDF_WHITELIST: readonly string[] = [
  'engine',
  'threads',
  'max_pages',
  'enable_terms',
  'terms_count',
  'terms_loaded',
  'assistant_name',
  'enable_dual',
  'verify_scanned',
  'enable_ocr',
  'enable_table',
  'disable_rich_text',
  'enable_clean',
  'source_language',
  'target_language',
]

const OCR_WHITELIST: readonly string[] = [
  'threads',
  'layout_direction',
  'enable_sentence',
  'enable_vertical',
  'enable_convert',
]

// 防御性检查：白名单内的键都不含凭据/原文；若未来误加敏感键会在此被剔除。
// 注意不能匹配 "term"/"prompt"/"url"：术语开关/数量、助手名称属于业务批准的展示白名单。
const FORBIDDEN_KEY = /(api.?key|secret|token|credential|password)/i

function plainScalar(value: unknown): string | number | boolean | null {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value as string | boolean | null
  if (typeof value === 'number' && Number.isFinite(value)) return value
  return null
}

export function sanitizeSnapshot(biz: SnapshotBiz, raw: unknown): Record<string, unknown> {
  const whitelist = biz === 'pdf' ? PDF_WHITELIST : OCR_WHITELIST
  const out: Record<string, unknown> = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const key of whitelist) {
    const value = (raw as Record<string, unknown>)[key]
    if (value === undefined) continue
    if (FORBIDDEN_KEY.test(key)) continue
    out[key] = plainScalar(value)
  }
  return out
}

export interface SnapshotLine {
  labelKey: string
  value: string
}

/** Human-readable lines for the duplicate warning; never includes credentials. */
export function snapshotSummaryLines(snapshot: Record<string, unknown>): SnapshotLine[] {
  const lines: SnapshotLine[] = []
  const row = (labelKey: string, value: unknown, fallback: string = '-') => {
    const text = value === null || value === undefined || value === '' ? fallback : String(value)
    lines.push({ labelKey, value: text })
  }
  if ('engine' in snapshot) row('engine', snapshot.engine)
  if ('threads' in snapshot) row('threads', snapshot.threads)
  if ('max_pages' in snapshot && snapshot.max_pages !== 0) row('max_pages', snapshot.max_pages)
  if ('enable_terms' in snapshot) row('enable_terms', snapshot.enable_terms === true ? 'on' : 'off')
  if ('terms_count' in snapshot) row('terms_count', snapshot.terms_count)
  if ('terms_loaded' in snapshot) row('terms_loaded', snapshot.terms_loaded === true ? 'loaded' : 'not-loaded')
  if ('assistant_name' in snapshot) row('assistant_name', snapshot.assistant_name)
  if ('enable_dual' in snapshot) row('enable_dual', snapshot.enable_dual === true ? 'on' : 'off')
  if ('verify_scanned' in snapshot) row('verify_scanned', snapshot.verify_scanned === true ? 'on' : 'off')
  if ('layout_direction' in snapshot) row('layout_direction', snapshot.layout_direction)
  return lines
}

/** Keys considered credential-bearing; used by tests to pin the contract. */
export const REJECTED_SNAPSHOT_KEYS: readonly string[] = [
  'apiKey',
  'base_url',
  'system_prompt',
  'term_dict',
  'cache_dir',
  'file_path',
]
