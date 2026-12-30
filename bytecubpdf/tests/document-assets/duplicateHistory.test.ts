import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildDuplicateRows, buildRelatedRows, canContinueTranslation, historyDestination, readDuplicateSnapshot } from '../../src/renderer/components/pdftranslate/pdfDuplicateHistory'

const snapshot = JSON.stringify({
  engine: 'babeldoc', threads: 8, max_pages: 0, enable_terms: true, terms_count: 12, terms_loaded: true,
  assistant_name: '论文精读', enable_dual: true, verify_scanned: false, enable_ocr: true, enable_table: true,
  disable_rich_text: false, enable_clean: true, source_language: 'en', target_language: 'zh',
})

function record(overrides: Record<string, unknown> = {}) {
  return {
    id: 41, biz: 'pdf', platformName: '阿里百炼云', modelName: 'qwen3.8-flash', translationEngine: 'babeldoc',
    sourceLanguage: 'en', targetLanguage: 'zh', totalPages: 3, createdAt: '2026-12-22T01:57:18.123Z',
    snapshot_json: snapshot, preview_kinds: ['mono', 'dual'], ...overrides,
  }
}

test('table rows keep one line per PDF history and never invent settings', () => {
  const rows = buildDuplicateRows([
    record(),
    record({ id: 41 }), // duplicate id must not create a second row
    record({ id: 42, biz: 'ocr' }), // OCR history is not a previous PDF translation
    record({ id: 43, snapshot_json: '', createdAt: '2026-01-19 12:39:21', preview_kinds: ['mono', 'bogus'] }),
    null,
    { id: 0 }, // invalid id is dropped, never rendered as a clickable row
    record({ id: 44, translationEngine: 'pdfmath', platformName: '', modelName: '' }),
  ])
  assert.equal(rows.length, 3)
  const [first, legacy, unnamed] = rows
  assert.equal(first.historyId, 41)
  assert.equal(first.platform, '阿里百炼云')
  assert.equal(first.model, 'qwen3.8-flash')
  assert.equal(first.engine, 'BabelDOC')
  assert.equal(first.languages, '英文 → 简体中文')
  assert.equal(first.pages, 3)
  assert.deepEqual(first.previewKinds, ['mono', 'dual'])
  assert.equal(first.recorded, true)
  assert.deepEqual(first.fields.map(f => f.value).slice(0, 4), ['8', '不限', '开启（已加载 12 条）', '论文精读'])
  assert.equal(first.fields.find(f => f.key === 'languages')?.value, '英文 → 简体中文')

  assert.equal(legacy.historyId, 43)
  assert.equal(legacy.recorded, false)
  assert.ok(legacy.fields.every(f => f.absent && f.value === '未记录'), 'legacy rows show 未记录, not current form values')
  assert.equal(legacy.timeLabel, '2026-01-19 20:39:21', 'SQLite UTC time renders in local time')
  assert.deepEqual(legacy.previewKinds, ['mono'])

  assert.equal(unnamed.platform, '未记录')
  assert.equal(unnamed.model, '未记录')
  assert.equal(unnamed.engine, 'PDFMath 1.x')
})

test('snapshot parsing rejects non-object payloads instead of throwing', () => {
  assert.equal(readDuplicateSnapshot(snapshot) !== null, true)
  assert.equal(readDuplicateSnapshot('not json'), null)
  assert.equal(readDuplicateSnapshot('[1]'), null)
  assert.equal(readDuplicateSnapshot('42'), null)
  assert.equal(readDuplicateSnapshot(null as unknown as string), null)
})

test('the history locator targets the history page with the record id', () => {
  assert.deepEqual(historyDestination(73), { name: 'PdfTranslate', query: { panel: 'history', historyId: '73' } })
})

test('related rows are one entry per same-original PDF history with the visited row marked', () => {
  const rows = buildRelatedRows([
    { id: 5, biz: 'pdf', platformName: '阿里百炼云', modelName: 'qwen3.8-flash', translationEngine: 'babeldoc', sourceLanguage: 'en', targetLanguage: 'zh', totalPages: 3, createdAt: '2026-12-22T01:57:18.123Z', preview_kinds: ['mono', 'dual', 'bogus'] },
    { id: 5 }, // duplicate id never renders twice
    { id: 6, biz: 'ocr' }, // OCR histories do not appear in the PDF navigator
    { id: 0 }, // invalid id dropped
    null,
    { id: 7, biz: 'pdf', platformName: '', modelName: '', translationEngine: 'pdfmath', sourceLanguage: 'en', targetLanguage: 'zh', totalPages: 2, createdAt: '2026-12-22 01:57:18', preview_kinds: [] },
  ], 7)
  assert.equal(rows.length, 2)
  const [top, second] = rows
  assert.equal(top.historyId, 7, 'equal timestamps fall back to the newer record id first')
  assert.equal(top.isCurrent, true)
  assert.equal(top.engine, 'PDFMath 1.x')
  assert.equal(top.platform, '未记录')
  assert.deepEqual(top.previewKinds, [])
  assert.equal(second.historyId, 5)
  assert.equal(second.isCurrent, false)
  assert.deepEqual(second.previewKinds, ['mono', 'dual'])
  assert.equal(second.engine, 'BabelDOC')
  assert.equal(second.languages, '英文 → 简体中文')
})

test('continue translation is refused while any PDF task outcome is unknown', async () => {
  const settled = { async docUnsettledBizTasks() { return { ok: true, data: [{ task_id: 't', state: 'running' }, { task_id: 'u', state: 'prepared' }] } } }
  assert.deepEqual(await canContinueTranslation(settled), { proceed: true })

  const unknown = { async docUnsettledBizTasks() { return { ok: true, data: [{ task_id: 't', state: 'unknown' }] } } }
  assert.deepEqual(await canContinueTranslation(unknown), { proceed: false, blocked: true, error: '存在状态未确认的翻译任务，请先确认后端已停止并解除保护，再继续翻译' })

  const cancelling = { async docUnsettledBizTasks() { return { ok: true, data: [{ task_id: 't', state: 'cancelling' }] } } }
  assert.equal((await canContinueTranslation(cancelling)).blocked, true)

  const failing = { async docUnsettledBizTasks() { throw new Error('ipc down') } }
  assert.deepEqual(await canContinueTranslation(failing), { proceed: false, error: '无法确认后端任务状态，本次未启动翻译，请稍后重试' })
  const bad = { async docUnsettledBizTasks() { return { ok: false, error: 'nope' } } }
  assert.equal((await canContinueTranslation(bad)).proceed, false)
})
