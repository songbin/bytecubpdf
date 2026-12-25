import fs from 'fs/promises'
import path from 'path'

/**
 * 只允许对显式受信根目录之内的路径执行删除，且仅限普通文件（不跟随符号链接、
 * 拒绝 reparse/重解析点）。供删除操作复用：asset-store 原件清理与 legacy
 * 旧记录清理都经此守卫，避免把任意 renderer/历史字符串直接交给 unlink。
 */

export async function resolveRealpathSafe(absPath: string): Promise<string | null> {
  try {
    return await fs.realpath(absPath)
  } catch {
    return null
  }
}

export function resolveWithinTrustedRoots(
  absPath: string,
  trustedRoots: readonly string[],
): string | null {
  if (typeof absPath !== 'string' || !absPath) return null
  const resolvedFile = path.resolve(absPath)
  for (const root of trustedRoots) {
    const resolvedRoot = path.resolve(root)
    if (resolvedFile === resolvedRoot) return null // 目标是目录，拒绝
    if (resolvedFile.startsWith(resolvedRoot + path.sep)) return resolvedFile
  }
  return null
}

export async function removeFileWithinTrustedRoots(
  absPath: string,
  trustedRoots: readonly string[],
): Promise<{ removed: boolean; reason: string }> {
  const resolved = resolveWithinTrustedRoots(absPath, trustedRoots)
  if (!resolved) return { removed: false, reason: 'path-outside-trusted-roots' }
  let stat: Awaited<ReturnType<typeof fs.lstat>>
  try {
    stat = await fs.lstat(resolved)
  } catch {
    return { removed: false, reason: 'missing' }
  }
  if (!stat.isFile() || stat.isSymbolicLink()) {
    return { removed: false, reason: stat.isSymbolicLink() ? 'symlink-refused' : 'not-a-regular-file' }
  }
  // 重解析点/符号链接：realpath 必须与词法路径一致，否则拒绝
  const real = await resolveRealpathSafe(resolved)
  if (!real) return { removed: false, reason: 'path-unverifiable' }
  if (path.resolve(real) !== resolved) return { removed: false, reason: 'reparse-point-refused' }
  // 创建前再次检查叶子，尽量收窄 realpath → unlink 之间被替换的窗口。
  const leaf = await fs.lstat(resolved).catch(() => null)
  if (!leaf || !leaf.isFile() || leaf.isSymbolicLink()) return { removed: false, reason: 'not-a-regular-file' }
  try {
    await fs.rm(resolved, { force: true })
    return { removed: true, reason: 'removed' }
  } catch {
    return { removed: false, reason: 'remove-failed' }
  }
}
