/**
 * Result/history contracts shared by the translation page and the router.
 * The backend's legacy field spellings belong at the request/response edges.
 */

export type TranslationDocumentKind = 'source' | 'mono' | 'dual'

export interface TranslationPdfDocument {
  kind: 'mono' | 'dual'
  /** Basename within the translation directory; never a renderer-supplied absolute path. */
  fileName: string
}

export interface TranslationRequestContext {
  /** Basename of the uploaded source, used in history and its preview. */
  subject: string
  sourceLanguage: string
  targetLanguage: string
  platformId: string
  platformName: string
  modelId: string
  modelName: string
  engine: string
  expectedDual: boolean
}

export interface TranslationOutput {
  mono: TranslationPdfDocument & { kind: 'mono' }
  dual: (TranslationPdfDocument & { kind: 'dual' }) | null
  /** In display order: translated, then bilingual (when available). */
  documents: TranslationPdfDocument[]
  /** The task asked for bilingual and did not return a separate bilingual artifact. */
  dualMissing: boolean
  totalPages: number
  sourceFile: string
  engine: string
}

export interface TranslationHistoryRecord {
  platformId: string
  platformName: string
  modelId: string
  modelName: string
  sourceFile: string
  targetFile: string
  sourceLanguage: string
  targetLanguage: string
  timeConsumed: number
  totalPages: number
  translationEngine: string
  ext1: string
  ext2: string
  ext3: string
  ext4: string
  ext5: string
}

export type HistorySaveState = 'idle' | 'saving' | 'saved' | 'failed'

/** Copy form metadata at submission time; these values are never live form bindings. */
export function snapshotTranslationContext(
  input: Readonly<TranslationRequestContext>,
): Readonly<TranslationRequestContext> {
  return Object.freeze({
    subject: String(input.subject ?? ''),
    sourceLanguage: String(input.sourceLanguage ?? ''),
    targetLanguage: String(input.targetLanguage ?? ''),
    platformId: String(input.platformId ?? ''),
    platformName: String(input.platformName ?? ''),
    modelId: String(input.modelId ?? ''),
    modelName: String(input.modelName ?? ''),
    engine: String(input.engine ?? ''),
    expectedDual: input.expectedDual === true,
  })
}

function nonEmptyFile(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null
}

/**
 * Returns only the two artifacts represented in the existing completed event.
 * `expectedDual` is the value captured at request time, not the current form value.
 */
export function resolveTranslationOutput(
  result: unknown,
  expectedDual: boolean,
): TranslationOutput | null {
  if (!result || typeof result !== 'object') return null
  const data = result as Record<string, unknown>
  const target = nonEmptyFile(data.target)
  if (!target) return null
  const mono = { kind: 'mono' as const, fileName: target }
  const dualName = nonEmptyFile(data.dual_file_name)
  const dual = dualName && dualName !== target ? { kind: 'dual' as const, fileName: dualName } : null
  const pages = typeof data.total_pages === 'number' && Number.isFinite(data.total_pages)
    ? Math.max(0, Math.floor(data.total_pages))
    : 0
  return {
    mono,
    dual,
    documents: dual ? [mono, dual] : [mono],
    dualMissing: expectedDual && !dual,
    totalPages: pages,
    sourceFile: nonEmptyFile(data.source) ?? '',
    engine: nonEmptyFile(data.core) ?? '',
  }
}

export function buildPdfHistoryRecord(
  context: Readonly<TranslationRequestContext>,
  output: Readonly<TranslationOutput>,
  errors: readonly string[],
  timeConsumed: number,
): TranslationHistoryRecord {
  const submitted = snapshotTranslationContext(context)
  return {
    platformId: submitted.platformId,
    platformName: submitted.platformName,
    modelId: submitted.modelId,
    modelName: submitted.modelName,
    sourceFile: output.sourceFile || submitted.subject,
    targetFile: output.mono.fileName,
    sourceLanguage: submitted.sourceLanguage,
    targetLanguage: submitted.targetLanguage,
    timeConsumed: Number.isFinite(timeConsumed) ? Math.max(0, Math.round(timeConsumed)) : 0,
    totalPages: output.totalPages,
    translationEngine: output.engine || submitted.engine,
    ext1: 'pdf',
    ext2: output.dual?.fileName ?? '',
    ext3: '',
    ext4: '',
    ext5: errors.length ? JSON.stringify(errors) : '',
  }
}
