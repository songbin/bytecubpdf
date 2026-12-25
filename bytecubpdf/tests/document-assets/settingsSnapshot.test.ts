import assert from 'node:assert/strict'
import { test } from 'node:test'
import { REJECTED_SNAPSHOT_KEYS, sanitizeSnapshot, snapshotSummaryLines } from '../../src/main/services/document/settingsSnapshot'

test('snapshot keeps whitelisted values and drops credentials', () => {
  const snapshot = sanitizeSnapshot('pdf', {
    engine: 'babeldoc',
    threads: 32,
    enable_terms: true,
    terms_count: 5,
    terms_loaded: true,
    assistant_name: '助手A',
    enable_dual: false,
    apiKey: 'sk-secret',
    base_url: 'https://x.example/?token=secret',
    system_prompt: 'prompt text must never persist',
    term_dict: new Map([['a', 'b']]),
    file_path: 'C:\\secret\\input.pdf',
  })
  assert.equal(snapshot.engine, 'babeldoc')
  assert.equal(snapshot.threads, 32)
  assert.equal(snapshot.terms_count, 5)
  assert.equal(snapshot.assistant_name, '助手A')
  for (const key of REJECTED_SNAPSHOT_KEYS) {
    assert.ok(!(key in snapshot), `snapshot leaked ${key}`)
  }
  assert.ok(!JSON.stringify(snapshot).includes('sk-secret'))
  assert.ok(!JSON.stringify(snapshot).includes('prompt text'))
})

test('ocr snapshot uses the ocr whitelist', () => {
  const snapshot = sanitizeSnapshot('ocr', {
    threads: 8,
    layout_direction: 'right_to_left',
    enable_vertical: true,
    engine: 'ignored',
    apiKey: 'nope',
  })
  assert.equal(snapshot.threads, 8)
  assert.equal(snapshot.layout_direction, 'right_to_left')
  assert.ok(!('engine' in snapshot))
  assert.ok(!('apiKey' in snapshot))
})

test('summary lines never include credential keys', () => {
  const lines = snapshotSummaryLines({
    engine: 'pdfmath',
    threads: 4,
    enable_terms: true,
    terms_count: 3,
    terms_loaded: false,
    assistant_name: 'A',
    apiKey: 'x',
  })
  const text = JSON.stringify(lines)
  assert.ok(!text.includes('apiKey'))
  assert.ok(lines.some(line => line.labelKey === 'engine' && line.value === 'pdfmath'))
})
