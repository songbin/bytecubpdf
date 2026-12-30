export const DOCUMENT_SERVICE_IDS = ['mineru'] as const

export type DocumentServiceId = (typeof DOCUMENT_SERVICE_IDS)[number]

export const DEFAULT_MINERU_BASE_URL = 'https://mineru.net/api/v4'
export const MAX_DOCUMENT_SERVICE_URL_LENGTH = 2048
export const MAX_DOCUMENT_SERVICE_TOKEN_LENGTH = 4096

export interface StoredMineruSettings {
  enabled: boolean
  baseUrl: string
  apiKey: string
}

export interface MineruServiceSettings {
  enabled: boolean
  baseUrl: string
  hasApiKey: boolean
}

export interface DocumentServicesSettings {
  mineru: MineruServiceSettings
}

export interface SaveMineruSettingsInput {
  enabled: boolean
  baseUrl: string
  /** Omit or leave blank to keep the stored token. */
  apiKey?: string
  /** Explicitly remove the stored token before applying a new one. */
  clearApiKey?: boolean
}

export type SaveDocumentServiceInput = SaveMineruSettingsInput

export type DocumentServiceErrorCode =
  | 'invalidPayload'
  | 'invalidBaseUrl'
  | 'invalidApiKey'
  | 'apiKeyRequired'
  | 'unsupportedService'

export type SaveDocumentServiceResult =
  | { ok: true; services: Record<string, unknown>; snapshot: DocumentServicesSettings }
  | { ok: false; error: DocumentServiceErrorCode }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Normalizes an HTTP(S) service root. Query strings, fragments and embedded
 * credentials are rejected so the stored value is safe to use as a base URL.
 */
export function normalizeMineruBaseUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_DOCUMENT_SERVICE_URL_LENGTH) return null

  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
  if (parsed.username || parsed.password) return null
  if (parsed.search || parsed.hash) return null

  const pathname = parsed.pathname.replace(/\/+$/, '')
  return `${parsed.origin}${pathname}`
}

export function isOfficialMineruBaseUrl(baseUrl: string): boolean {
  try {
    const hostname = new URL(baseUrl).hostname.toLowerCase()
    return hostname === 'mineru.net' || hostname.endsWith('.mineru.net')
  } catch {
    return false
  }
}

function readStoredMineru(raw: unknown): StoredMineruSettings {
  const record = isRecord(raw) ? raw : {}
  return {
    enabled: typeof record.enabled === 'boolean' ? record.enabled : true,
    baseUrl: normalizeMineruBaseUrl(record.baseUrl) ?? DEFAULT_MINERU_BASE_URL,
    apiKey: typeof record.apiKey === 'string' ? record.apiKey.trim() : '',
  }
}

export function getDocumentServicesSnapshot(raw: unknown): DocumentServicesSettings {
  const services = isRecord(raw) ? raw : {}
  const mineru = readStoredMineru(services.mineru)
  return {
    mineru: {
      enabled: mineru.enabled,
      baseUrl: mineru.baseUrl,
      hasApiKey: mineru.apiKey.length > 0,
    },
  }
}

/**
 * Validates an untrusted update payload and returns the next persisted shape
 * plus the renderer-safe snapshot (never includes the plaintext token).
 */
export function applyDocumentServiceUpdate(
  current: unknown,
  serviceId: unknown,
  input: unknown,
): SaveDocumentServiceResult {
  if (serviceId !== 'mineru') return { ok: false, error: 'unsupportedService' }
  if (!isRecord(input) || typeof input.enabled !== 'boolean') {
    return { ok: false, error: 'invalidPayload' }
  }

  const baseUrl = normalizeMineruBaseUrl(input.baseUrl)
  if (!baseUrl) return { ok: false, error: 'invalidBaseUrl' }

  const currentServices = isRecord(current) ? current : {}
  let apiKey = readStoredMineru(currentServices.mineru).apiKey

  if (input.clearApiKey === true) apiKey = ''

  if (input.apiKey !== undefined) {
    if (typeof input.apiKey !== 'string') return { ok: false, error: 'invalidApiKey' }
    const nextKey = input.apiKey.trim()
    if (nextKey.length > MAX_DOCUMENT_SERVICE_TOKEN_LENGTH) {
      return { ok: false, error: 'invalidApiKey' }
    }
    if (nextKey) apiKey = nextKey
  }

  if (input.enabled && !apiKey && isOfficialMineruBaseUrl(baseUrl)) {
    return { ok: false, error: 'apiKeyRequired' }
  }

  const services: Record<string, unknown> = {
    ...currentServices,
    mineru: { enabled: input.enabled, baseUrl, apiKey } satisfies StoredMineruSettings,
  }

  return { ok: true, services, snapshot: getDocumentServicesSnapshot(services) }
}
