import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'

/**
 * Returns the current offline sync queue state:
 * - pendingCount: ops waiting to be uploaded
 * - syncing: whether a sync is in progress
 */
export function useSyncQueue() {
  const pendingCount =
    useLiveQuery(
      () =>
        db.syncQueue
          .where('status')
          .equals('pending')
          .count(),
      [],
      0
    ) || 0

  const syncingCount = useLiveQuery(
    () => db.syncQueue.where('status').equals('syncing').count(),
    [],
    0
  )

  const failedCount = useLiveQuery(
    () => db.syncQueue.where('status').equals('failed').count(),
    [],
    0
  )

  const failedErrors = useLiveQuery(
    () =>
      db.syncQueue
        .where('status')
        .equals('failed')
        .toArray()
        .then((rows) =>
          [...new Set(rows.map((r) => r.conflict_data || 'Unknown error'))]
        ),
    [],
    []
  )

  return {
    pendingCount,
    isSyncing: (syncingCount || 0) > 0,
    failedCount: failedCount || 0,
    failedErrors,
  }
}
