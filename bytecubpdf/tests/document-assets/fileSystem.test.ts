import assert from 'node:assert/strict'
import { test } from 'node:test'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  removeFileWithinTrustedRoots,
  resolveWithinTrustedRoots,
} from '../../src/main/services/document/FileSystem'

test('delete refuses paths outside the trusted roots', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fs-guard-'))
  const rootA = path.join(dir, 'a')
  const rootB = path.join(dir, 'b')
  await fs.mkdir(rootA, { recursive: true })
  await fs.mkdir(rootB, { recursive: true })
  const victim = path.join(rootB, 'keep.txt')
  await fs.writeFile(victim, 'keep')
  const result = await removeFileWithinTrustedRoots(victim, [rootA])
  assert.equal(result.removed, false)
  assert.equal(result.reason, 'path-outside-trusted-roots')
  assert.ok((await fs.stat(victim)).isFile())
  await fs.rm(dir, { recursive: true, force: true })
})

test('delete removes a regular file inside a trusted root', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fs-guard-'))
  const root = path.join(dir, 'a')
  await fs.mkdir(root, { recursive: true })
  const file = path.join(root, 'x.txt')
  await fs.writeFile(file, 'x')
  const result = await removeFileWithinTrustedRoots(file, [root])
  assert.equal(result.removed, true)
  await fs.rm(dir, { recursive: true, force: true })
})

test('resolve refuses the root itself and traversal', async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fs-guard-'))
  const root = path.join(dir, 'a')
  await fs.mkdir(root, { recursive: true })
  assert.equal(resolveWithinTrustedRoots(root, [root]), null)
  assert.equal(resolveWithinTrustedRoots(path.join(root, '..', 'b.txt'), [root]), null)
  await fs.rm(dir, { recursive: true, force: true })
})
