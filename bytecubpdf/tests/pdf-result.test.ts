import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPdfHistoryRecord,
  resolveTranslationOutput,
  snapshotTranslationContext,
  type TranslationRequestContext,
} from '../src/shared/pdfTranslateResult.ts'

const context: TranslationRequestContext = {
  subject: 'paper.pdf',
  sourceLanguage: 'en',
  targetLanguage: 'zh',
  platformId: 'platform-1',
  platformName: 'Test platform',
  modelId: 'model-1',
  modelName: 'Test model',
  engine: 'babeldoc',
  expectedDual: true,
}

test('dual enabled with both returned files exposes two distinct PDFs', () => {
  const output = resolveTranslationOutput({
    source: 'paper20261222140000.pdf',
    target: 'paper.20261222140000.zh.mono.pdf',
    dual_file_name: 'paper.20261222140000.zh.dual.pdf',
    total_pages: 12,
    core: 'babeldoc',
  }, true)

  assert.ok(output)
  assert.equal(output.dualMissing, false)
  assert.deepEqual(output.documents, [
    { kind: 'mono', fileName: 'paper.20261222140000.zh.mono.pdf' },
    { kind: 'dual', fileName: 'paper.20261222140000.zh.dual.pdf' },
  ])
  assert.equal(output.dual?.fileName, 'paper.20261222140000.zh.dual.pdf')
  assert.equal(output.totalPages, 12)
})

test('dual disabled exposes only the translated PDF even when the UI toggles later', () => {
  const output = resolveTranslationOutput({
    source: 'paper.pdf',
    target: 'paper-zh.pdf',
    dual_file_name: '',
    total_pages: 3,
    core: 'pdfmath',
  }, false)

  assert.ok(output)
  assert.equal(output.documents.length, 1)
  assert.equal(output.mono.fileName, 'paper-zh.pdf')
  assert.equal(output.dual, null)
  assert.equal(output.dualMissing, false)
  assert.equal(context.expectedDual, true)
})

test('requested dual without a returned bilingual file warns but preserves the mono document', () => {
  for (const missing of ['', '   ', null, undefined]) {
    const output = resolveTranslationOutput({
      source: 'paper.pdf',
      target: 'paper-zh.pdf',
      dual_file_name: missing,
    }, true)

    assert.ok(output)
    assert.equal(output.documents.length, 1)
    assert.equal(output.mono.fileName, 'paper-zh.pdf')
    assert.equal(output.dualMissing, true)
    assert.equal(buildPdfHistoryRecord(context, output, []).ext2, '')
  }
})

test('actual files, not the requested toggle, decide the number of outputs', () => {
  const output = resolveTranslationOutput({
    source: 'paper.pdf',
    target: 'paper-zh.pdf',
    dual_file_name: 'paper.dual.pdf',
  }, false)

  assert.ok(output)
  assert.equal(output.documents.length, 2)
  assert.equal(output.dualMissing, false)
})

test('a repeated filename is not presented as two different PDFs', () => {
  const output = resolveTranslationOutput({
    source: 'paper.pdf',
    target: 'paper-zh.pdf',
    dual_file_name: 'paper-zh.pdf',
  }, true)

  assert.ok(output)
  assert.equal(output.documents.length, 1)
  assert.equal(output.dual, null)
  assert.equal(output.dualMissing, true)
})

test('completion without an identifiable translated PDF is rejected', () => {
  assert.equal(resolveTranslationOutput(null, true), null)
  assert.equal(resolveTranslationOutput({ dual_file_name: 'dual.pdf' }, true), null)
  assert.equal(resolveTranslationOutput({ target: '' }, false), null)
  assert.equal(resolveTranslationOutput({ target: '   ' }, false), null)
  assert.equal(resolveTranslationOutput({ target: 42 }, false), null)
})

test('history is built from the submitted context and actual outputs', () => {
  const editableForm = { ...context, expectedDual: true, modelName: 'Original model' }
  const submitted = snapshotTranslationContext(editableForm)
  editableForm.modelName = 'Changed model'
  editableForm.expectedDual = false
  const output = resolveTranslationOutput({
    source: 'paper20261222140000.pdf',
    target: 'paper.20261222140000.zh.mono.pdf',
    dual_file_name: 'paper.20261222140000.zh.dual.pdf',
    total_pages: 8,
    core: 'babeldoc',
  }, editableForm.expectedDual)!

  const record = buildPdfHistoryRecord(submitted, output, ['one page skipped', 'retry succeeded'])

  assert.equal(record.platformName, 'Test platform')
  assert.equal(record.modelName, 'Original model')
  assert.equal(record.sourceLanguage, 'en')
  assert.equal(record.targetLanguage, 'zh')
  assert.equal(record.translationEngine, 'babeldoc')
  assert.equal(record.sourceFile, 'paper20261222140000.pdf')
  assert.equal(record.targetFile, 'paper.20261222140000.zh.mono.pdf')
  assert.equal(record.ext2, 'paper.20261222140000.zh.dual.pdf')
  assert.equal(record.ext1, 'pdf')
  assert.equal(record.totalPages, 8)
  assert.deepEqual(JSON.parse(record.ext5!), ['one page skipped', 'retry succeeded'])
})

test('history records no bilingual filename when only mono was generated', () => {
  const output = resolveTranslationOutput({
    target: 'translated.pdf',
    dual_file_name: '',
    core: 'pdfmath',
    total_pages: 'not-a-number',
  }, true)!
  const record = buildPdfHistoryRecord(context, output, [])

  assert.equal(record.ext2, '')
  assert.equal(record.ext5, '')
  assert.equal(record.translationEngine, 'pdfmath')
  assert.equal(record.totalPages, 0)
})
