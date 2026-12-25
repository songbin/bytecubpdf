/**
 * Content-identity primitives for the in-app document asset store.
 * Pure logic + node builtins only, so it can be exercised with node --test
 * without Electron, sqlite3 or the backend.
 */

import { createHash } from 'crypto'
import fs from 'fs/promises'
import path from 'path'

export interface FileDigest {
  md5: string
  sha256: string
  byteSize: number
}

export type MediaKind = 'pdf' | 'image' | 'unknown'

export interface SafeName {
  ok: boolean
  name: string
  reason: string
}

const UNSAFE_CHARS = /[<>:"/\\|?*\u0000-\u001f]/g
const RESERVED_NAME = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i
const MAX_NAME_LENGTH = 120

/** Strip characters that are invalid on Windows and shrink to a safe length. */
export function sanitizeBaseName(input: string): string {
  let name = String(input ?? '')
    .replace(UNSAFE_CHARS, '_')
    .replace(/[. ]+$/, '')
    .trim()
  if (!name) name = 'doc'
  if (RESERVED_NAME.test(name)) name = `_${name}`
  if (name.length > MAX_NAME_LENGTH) {
    const dot = name.lastIndexOf('.')
    if (dot > 0 && name.length - dot <= 12) {
      name = `${name.slice(0, MAX_NAME_LENGTH - (name.length - dot))}${name.slice(dot)}`
    } else {
      name = name.slice(0, MAX_NAME_LENGTH)
    }
  }
  return name
}

/** A single relative segment usable inside a task-owned directory. */
export function isSafeRelativeSegment(value: string): boolean {
  if (typeof value !== 'string' || !value) return false
  if (value.length > MAX_NAME_LENGTH) return false
  if (value !== sanitizeBaseName(value)) return false
  if (RESERVED_NAME.test(value)) return false
  return !value.includes('/') && !value.includes('\\') && value !== '.' && value !== '..'
}

export function lowerExtension(fileName: string): string {
  const base = path.basename(String(fileName ?? ''))
  const dot = base.lastIndexOf('.')
  if (dot <= 0 || dot === base.length - 1) return ''
  return base.slice(dot).toLowerCase()
}

export function contentKindFor(fileName: string, hint: string = ''): MediaKind {
  const ext = lowerExtension(fileName)
  if (ext === '.pdf') return 'pdf'
  if (['.jpg', '.jpeg', '.png', '.bmp', '.webp', '.tif', '.tiff'].includes(ext)) return 'image'
  if (String(hint).toLowerCase() === 'pdf') return 'pdf'
  if (String(hint).toLowerCase() === 'image') return 'image'
  return 'unknown'
}

/** Extension recorded for an asset; falls back to '' when unknown. */
export function extensionForAsset(fileName: string): string {
  const ext = lowerExtension(fileName)
  return ext === '.pdf' || ext.startsWith('.') && ext.length <= 10 ? ext : ''
}

export function assetFileName(md5: string, extension: string): string {
  const ext = extension.startsWith('.') ? extension : ''
  return `${md5}${ext}`
}

/** MD5 + byte size + SHA-256, computed from the real bytes. */
export async function hashFile(absPath: string): Promise<FileDigest> {
  const md5 = createHash('md5')
  const sha = createHash('sha256')
  let byteSize = 0
  const handle = await fs.open(absPath, 'r')
  try {
    const buffer = Buffer.alloc(1024 * 1024)
    for (;;) {
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, null)
      if (bytesRead <= 0) break
      md5.update(buffer.subarray(0, bytesRead))
      sha.update(buffer.subarray(0, bytesRead))
      byteSize += bytesRead
    }
  } finally {
    await handle.close()
  }
  return { md5: md5.digest('hex'), sha256: sha.digest('hex'), byteSize }
}

/**
 * 单遍复制+哈希：外部文件在“先读后复制”之间被改写时不会出现摘要与副本不一致；
 * 副本内容与返回摘要严格同源。
 */
export async function copyFileHashed(absPath: string, destPath: string, maxBytes: number = Number.POSITIVE_INFINITY): Promise<FileDigest> {
  const md5 = createHash('md5')
  const sha = createHash('sha256')
  let byteSize = 0
  const src = await fs.open(absPath, 'r')
  try {
    await fs.mkdir(path.dirname(destPath), { recursive: true })
    const dst = await fs.open(destPath, 'wx')
    try {
      const buffer = Buffer.alloc(Math.max(1, Math.min(1024 * 1024, maxBytes + 1)))
      for (;;) {
        const remaining = maxBytes - byteSize
        const { bytesRead } = await src.read(buffer, 0, Math.min(buffer.length, remaining + 1), null)
        if (bytesRead <= 0) break
        if (byteSize + bytesRead > maxBytes) throw new Error('输入文件超过大小上限，已取消导入')
        md5.update(buffer.subarray(0, bytesRead))
        sha.update(buffer.subarray(0, bytesRead))
        byteSize += bytesRead
        let written = 0
        while (written < bytesRead) {
          const { bytesWritten } = await dst.write(buffer, written, bytesRead - written)
          if (bytesWritten <= 0) throw new Error('副本写入未完成')
          written += bytesWritten
        }
      }
    } finally {
      await dst.close()
    }
  } finally {
    await src.close()
  }
  return { md5: md5.digest('hex'), sha256: sha.digest('hex'), byteSize }
}

export function sameContent(a: FileDigest, b: FileDigest): boolean {
  return a.md5 === b.md5 && a.sha256 === b.sha256 && a.byteSize === b.byteSize
}

export function digestFromExisting(asset: { md5: string; sha256: string; byte_size: number }): FileDigest {
  return { md5: asset.md5, sha256: asset.sha256, byteSize: asset.byte_size }
}
