import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_MINERU_BASE_URL,
  applyDocumentServiceUpdate,
  getDocumentServicesSnapshot,
  isOfficialMineruBaseUrl,
  normalizeMineruBaseUrl,
} from '../src/shared/documentServices.ts'

test('missing or malformed config falls back to an enabled MinerU default', () => {
  assert.deepEqual(getDocumentServicesSnapshot(undefined), {
    mineru: {
      enabled: true,
      baseUrl: DEFAULT_MINERU_BASE_URL,
      hasApiKey: false,
    },
  })

  assert.deepEqual(getDocumentServicesSnapshot({ mineru: { enabled: 'yes', baseUrl: 42, apiKey: {} } }), {
    mineru: {
      enabled: true,
      baseUrl: DEFAULT_MINERU_BASE_URL,
      hasApiKey: false,
    },
  })

  assert.equal(getDocumentServicesSnapshot({ mineru: { enabled: false } }).mineru.enabled, false)
})

test('service base URL accepts HTTP(S), trims trailing slashes, and rejects unsafe parts', () => {
  assert.equal(normalizeMineruBaseUrl(' https://Mineru.net/api/v4/// '), 'https://mineru.net/api/v4')
  assert.equal(normalizeMineruBaseUrl('http://127.0.0.1:8000/'), 'http://127.0.0.1:8000')
  assert.equal(normalizeMineruBaseUrl('http://[::1]:8000/mineru/'), 'http://[::1]:8000/mineru')

  assert.equal(normalizeMineruBaseUrl(''), null)
  assert.equal(normalizeMineruBaseUrl('mineru.net/api/v4'), null)
  assert.equal(normalizeMineruBaseUrl('ftp://mineru.net/api/v4'), null)
  assert.equal(normalizeMineruBaseUrl('https://user:pass@mineru.net/api/v4'), null)
  assert.equal(normalizeMineruBaseUrl('https://mineru.net/api/v4?token=leak'), null)
  assert.equal(normalizeMineruBaseUrl('https://mineru.net/api/v4#section'), null)
  assert.equal(normalizeMineruBaseUrl('https://mineru.net/' + 'a'.repeat(2048)), null)
})

test('official MinerU detection is host-based', () => {
  assert.equal(isOfficialMineruBaseUrl('https://mineru.net/api/v4'), true)
  assert.equal(isOfficialMineruBaseUrl('https://api.mineru.net/api/v4'), true)
  assert.equal(isOfficialMineruBaseUrl('https://mineru.net.example.com/api/v4'), false)
  assert.equal(isOfficialMineruBaseUrl('https://example.com/mineru.net/api/v4'), false)
})

test('saving keeps the token in persisted config but never exposes it in the snapshot', () => {
  const secret = 'test-token-not-a-real-credential'
  const saved = applyDocumentServiceUpdate(undefined, 'mineru', {
    enabled: true,
    baseUrl: 'https://mineru.net/api/v4/',
    apiKey: `  ${secret}  `,
    ignored: 'should not be persisted',
  })

  assert.equal(saved.ok, true)
  if (!saved.ok) return

  assert.deepEqual(saved.services.mineru, {
    enabled: true,
    baseUrl: 'https://mineru.net/api/v4',
    apiKey: secret,
  })
  assert.deepEqual(saved.snapshot, {
    mineru: {
      enabled: true,
      baseUrl: 'https://mineru.net/api/v4',
      hasApiKey: true,
    },
  })
  assert.equal(JSON.stringify(saved.snapshot).includes(secret), false)
})

test('a blank token preserves the saved credential; a new token replaces it', () => {
  const first = applyDocumentServiceUpdate(undefined, 'mineru', {
    enabled: false,
    baseUrl: DEFAULT_MINERU_BASE_URL,
    apiKey: 'first-token',
  })
  assert.equal(first.ok, true)
  if (!first.ok) return

  const preserved = applyDocumentServiceUpdate(first.services, 'mineru', {
    enabled: false,
    baseUrl: DEFAULT_MINERU_BASE_URL,
    apiKey: '   ',
  })
  assert.equal(preserved.ok, true)
  if (!preserved.ok) return
  assert.deepEqual(preserved.services.mineru, {
    enabled: false,
    baseUrl: DEFAULT_MINERU_BASE_URL,
    apiKey: 'first-token',
  })

  const replaced = applyDocumentServiceUpdate(preserved.services, 'mineru', {
    enabled: false,
    baseUrl: DEFAULT_MINERU_BASE_URL,
    apiKey: 'second-token',
  })
  assert.equal(replaced.ok, true)
  if (!replaced.ok) return
  assert.equal((replaced.services.mineru as { apiKey: string }).apiKey, 'second-token')
  assert.equal(replaced.snapshot.mineru.hasApiKey, true)
})

test('clearing a credential removes it while preserving other configured providers', () => {
  const cleared = applyDocumentServiceUpdate(
    {
      mineru: { enabled: true, baseUrl: DEFAULT_MINERU_BASE_URL, apiKey: 'old-token' },
      futureProvider: { enabled: true },
    },
    'mineru',
    {
      enabled: false,
      baseUrl: DEFAULT_MINERU_BASE_URL,
      clearApiKey: true,
    },
  )

  assert.equal(cleared.ok, true)
  if (!cleared.ok) return
  assert.deepEqual(cleared.services.mineru, {
    enabled: false,
    baseUrl: DEFAULT_MINERU_BASE_URL,
    apiKey: '',
  })
  assert.deepEqual(cleared.services.futureProvider, { enabled: true })
  assert.equal(cleared.snapshot.mineru.hasApiKey, false)
})

test('enabling the official hosted endpoint requires a token, including after clearing', () => {
  const cleared = applyDocumentServiceUpdate(
    { mineru: { enabled: false, baseUrl: DEFAULT_MINERU_BASE_URL, apiKey: 'old-token' } },
    'mineru',
    { enabled: true, baseUrl: DEFAULT_MINERU_BASE_URL, clearApiKey: true },
  )
  assert.deepEqual(cleared, { ok: false, error: 'apiKeyRequired' })

  const missing = applyDocumentServiceUpdate(undefined, 'mineru', {
    enabled: true,
    baseUrl: DEFAULT_MINERU_BASE_URL,
  })
  assert.deepEqual(missing, { ok: false, error: 'apiKeyRequired' })
})

test('a self-hosted endpoint can be enabled without a token and accepts a replacement', () => {
  const withoutToken = applyDocumentServiceUpdate(undefined, 'mineru', {
    enabled: true,
    baseUrl: 'http://127.0.0.1:8000/',
  })
  assert.equal(withoutToken.ok, true)
  if (!withoutToken.ok) return
  assert.deepEqual(withoutToken.snapshot, {
    mineru: {
      enabled: true,
      baseUrl: 'http://127.0.0.1:8000',
      hasApiKey: false,
    },
  })

  const clearedAndReplaced = applyDocumentServiceUpdate(
    { mineru: { enabled: true, baseUrl: 'http://127.0.0.1:8000', apiKey: 'old-token' } },
    'mineru',
    {
      enabled: true,
      baseUrl: 'http://127.0.0.1:8000',
      clearApiKey: true,
      apiKey: 'new-token',
    },
  )
  assert.equal(clearedAndReplaced.ok, true)
  if (!clearedAndReplaced.ok) return
  assert.deepEqual(clearedAndReplaced.services.mineru, {
    enabled: true,
    baseUrl: 'http://127.0.0.1:8000',
    apiKey: 'new-token',
  })
})

test('untrusted updates reject unknown providers, malformed payloads, invalid URLs and oversized tokens', () => {
  assert.deepEqual(
    applyDocumentServiceUpdate(undefined, 'other', { enabled: false, baseUrl: DEFAULT_MINERU_BASE_URL }),
    { ok: false, error: 'unsupportedService' },
  )
  assert.deepEqual(
    applyDocumentServiceUpdate(undefined, 'mineru', null),
    { ok: false, error: 'invalidPayload' },
  )
  assert.deepEqual(
    applyDocumentServiceUpdate(undefined, 'mineru', { enabled: 'false', baseUrl: DEFAULT_MINERU_BASE_URL }),
    { ok: false, error: 'invalidPayload' },
  )
  assert.deepEqual(
    applyDocumentServiceUpdate(undefined, 'mineru', { enabled: false, baseUrl: 'file:///etc/passwd' }),
    { ok: false, error: 'invalidBaseUrl' },
  )
  assert.deepEqual(
    applyDocumentServiceUpdate(undefined, 'mineru', {
      enabled: false,
      baseUrl: DEFAULT_MINERU_BASE_URL,
      apiKey: 123,
    }),
    { ok: false, error: 'invalidApiKey' },
  )
  assert.deepEqual(
    applyDocumentServiceUpdate(undefined, 'mineru', {
      enabled: false,
      baseUrl: DEFAULT_MINERU_BASE_URL,
      apiKey: 'x'.repeat(4097),
    }),
    { ok: false, error: 'invalidApiKey' },
  )
})
