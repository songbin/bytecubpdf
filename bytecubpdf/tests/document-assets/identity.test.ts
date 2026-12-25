import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  assetFileName,
  hashFile,
  isSafeRelativeSegment,
  lowerExtension,
  sameContent,
  sanitizeBaseName,
} from '../../src/main/services/document/identity'

test('same content yields one asset name, different names share it', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'asset-identity-'))
  const a = path.join(dir, 'a.pdf')
  const b = path.join(dir, 'b.pdf')
  await fs.writeFile(a, Buffer.from('hello-pdf'))
  await fs.writeFile(b, Buffer.from('hello-pdf'))
  const da = await hashFile(a)
  const db = await hashFile(b)
  assert.equal(da.md5, db.md5)
  assert.equal(assetFileName(da.md5, '.pdf'), assetFileName(db.md5, '.pdf'))
  await fs.rm(dir, { recursive: true, force: true })
})

test('same name with different content produces different md5', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'asset-identity-'))
  const a = path.join(dir, 'x.pdf')
  const b = path.join(dir, 'x2.pdf')
  await fs.writeFile(a, Buffer.from('v1'))
  await fs.writeFile(b, Buffer.from('v2'))
  const da = await hashFile(a)
  const db = await hashFile(b)
  assert.notEqual(da.md5, db.md5)
  assert.ok(sameContent(da, da))
  assert.ok(!sameContent(da, db))
  await fs.rm(dir, { recursive: true, force: true })
})

test('sanitizeBaseName strips unsafe and reserved names', () => {
  assert.equal(sanitizeBaseName('a/b\\c.pdf'), 'a_b_c.pdf')
  assert.equal(sanitizeBaseName('CON.pdf'), '_CON.pdf')
  assert.equal(sanitizeBaseName('trailing... '), 'trailing')
  assert.equal(sanitizeBaseName(''), 'doc')
})

test('isSafeRelativeSegment rejects traversal and reserved names', () => {
  assert.ok(isSafeRelativeSegment('doc-1.pdf'))
  assert.ok(!isSafeRelativeSegment('..'))
  assert.ok(!isSafeRelativeSegment('a/b'))
  assert.ok(!isSafeRelativeSegment('CON.pdf'))
  assert.ok(!isSafeRelativeSegment(''))
})

test('extension helpers are case-insensitive and bounded', () => {
  assert.equal(lowerExtension('A.PDF'), '.pdf')
  assert.equal(lowerExtension('noext'), '')
})
