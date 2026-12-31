/**
 * Whitelist-based, credential-free snapshot of the effective settings at
 * submission time. Anything outside the whitelist — API keys, URLs that may
 * carry credentials, term content, assistant prompt text — is dropped.
 */

import type { Biz } from '@/shared/bizTypes'

export type SnapshotBiz = Biz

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

const READ_WHITELIST: readonly string[] = [
  'parse_service',
  'parse_version',
  'parse_language',
  'parse_enable_formula',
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
  const whitelist = biz === 'pdf' ? PDF_WHITELIST : biz === 'read' ? READ_WHITELIST : OCR_WHITELIST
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
