type UnknownRecord = Record<string, unknown>

type CollectedErrorInfo = {
    messages: string[]
    providers: string[]
    status?: number
}

const MAX_ERROR_LENGTH = 1200

function isRecord(value: unknown): value is UnknownRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseJsonValue(value: unknown): unknown {
    if (typeof value !== 'string') {
        return value
    }
    const text = value.trim()
    if (!text || !['{', '[', '"'].includes(text[0])) {
        return value
    }
    try {
        return JSON.parse(text)
    } catch {
        return value
    }
}

function looksLikeHtml(value: string): boolean {
    return /^\s*<(?:!doctype|html|head|body)\b/i.test(value)
}

function redactSecrets(text: string): string {
    return text
        .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{8,}\b/g, '[REDACTED]')
        .replace(/\bBearer\s+[A-Za-z0-9._~+/-]{8,}/gi, 'Bearer [REDACTED]')
}

function cleanText(value: unknown): string | undefined {
    if (typeof value !== 'string') {
        return undefined
    }
    const text = redactSecrets(value.replace(/\s+/g, ' ').trim())
    return text || undefined
}

function stripLeadingStatus(text: string): string {
    return text.replace(/^\s*(?:HTTP\s*)?[45]\d{2}\s*[:|-]?\s*/i, '').trim()
}

function isGenericProviderError(text?: string): boolean {
    if (!text) {
        return false
    }
    const normalized = stripLeadingStatus(text).toLowerCase()
    return normalized === 'provider returned error'
        || normalized === 'provider return error'
        || normalized === 'upstream provider returned error'
}

function getOuterMessage(error: unknown): string | undefined {
    if (typeof error === 'string') {
        return cleanText(error)
    }
    if (!isRecord(error)) {
        return undefined
    }
    const direct = cleanText(error.message)
    if (direct) {
        return direct
    }
    if (typeof error.error === 'string') {
        return cleanText(error.error)
    }
    if (isRecord(error.error)) {
        return cleanText(error.error.message)
    }
    return undefined
}

function headerProvider(headers: unknown): string | undefined {
    if (!isRecord(headers) && !(headers instanceof Headers)) {
        return undefined
    }
    const keys = ['x-provider-name', 'x-provider']
    if (headers instanceof Headers) {
        for (const key of keys) {
            const value = cleanText(headers.get(key))
            if (value) {
                return value
            }
        }
        return undefined
    }
    for (const [key, value] of Object.entries(headers)) {
        if (keys.includes(key.toLowerCase())) {
            const text = cleanText(value)
            if (text) {
                return text
            }
        }
    }
    return undefined
}

function collectErrorInfo(error: unknown): CollectedErrorInfo {
    const info: CollectedErrorInfo = {
        messages: [],
        providers: []
    }
    const seen = new WeakSet<object>()
    const visitedStrings = new Set<string>()

    const addProvider = (value: unknown) => {
        const provider = cleanText(value)
        if (provider && !info.providers.some(item => item.toLowerCase() === provider.toLowerCase())) {
            info.providers.push(provider)
        }
    }

    const addMessage = (value: unknown) => {
        const message = cleanText(value)
        if (!message) {
            return
        }
        const key = message.toLowerCase()
        if (!visitedStrings.has(key)) {
            visitedStrings.add(key)
            info.messages.push(message)
        }
    }

    const visit = (value: unknown, depth: number) => {
        if (depth > 6 || value == null) {
            return
        }
        const parsed = parseJsonValue(value)
        if (typeof parsed === 'string') {
            if (!looksLikeHtml(parsed)) {
                addMessage(parsed)
            }
            return
        }
        if (Array.isArray(parsed)) {
            parsed.forEach(item => visit(item, depth + 1))
            return
        }
        if (!isRecord(parsed) || seen.has(parsed)) {
            return
        }
        seen.add(parsed)

        if (info.status === undefined) {
            if (typeof parsed.status === 'number' && Number.isFinite(parsed.status)) {
                info.status = parsed.status
            } else if (
                typeof parsed.code === 'number'
                && parsed.code >= 100
                && parsed.code <= 599
            ) {
                info.status = parsed.code
            }
        }

        addProvider(parsed.provider_name)
        addProvider(parsed.providerName)
        addProvider(parsed.provider)
        addProvider(headerProvider(parsed.headers))

        for (const key of ['message', 'msg', 'detail']) {
            if (key in parsed) {
                const candidate = parsed[key]
                if (typeof candidate === 'string') {
                    if (!looksLikeHtml(candidate)) {
                        addMessage(candidate)
                    }
                } else {
                    visit(candidate, depth + 1)
                }
            }
        }

        for (const key of ['error', 'errors', 'metadata', 'raw', 'body', 'data', 'response', 'cause']) {
            if (key in parsed) {
                visit(parsed[key], depth + 1)
            }
        }
    }

    visit(error, 0)
    return info
}

export function formatLlmErrorMessage(error: unknown, maxLength = MAX_ERROR_LENGTH): string {
    const outer = getOuterMessage(error)
    const info = collectErrorInfo(error)
    const outerNormalized = outer ? stripLeadingStatus(outer).toLowerCase() : undefined

    let detail: string | undefined
    for (const candidate of info.messages) {
        const normalized = stripLeadingStatus(candidate).toLowerCase()
        if (!normalized || isGenericProviderError(normalized)) {
            continue
        }
        if (outer && normalized === outerNormalized) {
            continue
        }
        if (outer && outer.toLowerCase().includes(normalized)) {
            continue
        }
        detail = candidate
        break
    }

    let message: string
    if (!outer || (isGenericProviderError(outer) && detail)) {
        message = detail || outer || 'Unknown error'
    } else if (detail) {
        message = `${outer}: ${detail}`
    } else {
        message = outer
    }

    const context: string[] = []
    if (info.status && !new RegExp(`\\b${info.status}\\b`).test(message)) {
        context.push(`HTTP ${info.status}`)
    }
    const provider = info.providers[0]
    if (provider && !message.toLowerCase().includes(provider.toLowerCase())) {
        context.push(`provider: ${provider}`)
    }
    if (context.length > 0) {
        message += ` (${context.join(', ')})`
    }

    if (message.length > maxLength) {
        return `${message.slice(0, Math.max(0, maxLength - 3))}...`
    }
    return message
}
