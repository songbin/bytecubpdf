/**
 * Single source of truth for document business types. Every biz literal in
 * main-process validation, preload declarations and renderer callers derives
 * from this list; adding a biz means extending it here plus the surviving
 * whitelist touchpoints (see eng review T1).
 */
export const BIZ_TYPES = ['pdf', 'ocr', 'read'] as const

export type Biz = (typeof BIZ_TYPES)[number]

export function isBiz(value: unknown): value is Biz {
  return typeof value === 'string' && (BIZ_TYPES as readonly string[]).includes(value)
}
