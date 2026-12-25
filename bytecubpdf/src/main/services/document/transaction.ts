import type { Database } from 'sqlite'

/** Run one closure inside a single SQLite transaction (short, no awaits on IPC). */
export async function inTransaction<T>(db: Database, work: () => Promise<T>): Promise<T> {
  await db.run('BEGIN IMMEDIATE TRANSACTION')
  try {
    const result = await work()
    await db.run('COMMIT')
    return result
  } catch (error) {
    try {
      await db.run('ROLLBACK')
    } catch (rollbackError) {
      console.error('事务回滚失败:', rollbackError)
    }
    throw error
  }
}

/** Serialized mutation queue for a service; file system and DB are stateful, never interleaved. */
export function createMutationQueue() {
  let tail: Promise<unknown> = Promise.resolve()
  return function enqueue<T>(label: string, work: () => Promise<T>): Promise<T> {
    const next = tail.then(work, work)
    tail = next.then(
      () => undefined,
      () => undefined,
    )
    return next
  }
}
