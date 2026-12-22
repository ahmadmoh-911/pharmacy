import { useEffect } from 'react'
import { useOnlineStatus } from './useOnlineStatus'
import { useSyncQueue } from './useSyncQueue'
import { flushQueue } from '../services/sync'
import { supabase } from '../services/supabase'

/**
 * Automatically flushes the offline sync queue whenever real connectivity
 * is confirmed by a successful network probe (see useOnlineStatus).
 *
 * DISABLED UNTIL SYNC IS RE-ENABLED: when no Supabase server is configured
 * (pure local mode), this hook does nothing so no background sync attempts
 * fire and no op ever gets marked failed. Data still accumulates locally in
 * the queue; wiring returns automatically once the server is configured again.
 *
 * We key off `probeTick` (the real probe result counter), NOT off
 * `navigator.onLine` events, so we only push to the server when a genuine
 * fetch already succeeded. flushQueue itself requires each op's server
 * request to resolve without error before deleting it from the queue —
 * nothing is marked "synced" without a real, successful server response.
 */
export function useAutoSync() {
  const { isOnline, probeTick } = useOnlineStatus()
  const { pendingCount } = useSyncQueue()

  useEffect(() => {
    if (!supabase) return
    if (!isOnline || pendingCount === 0) return
    let active = true
    ;(async () => {
      try {
        await flushQueue()
      } catch (err) {
        console.warn('auto-sync failed', err)
      }
    })()
    return () => {
      active = false
    }
    // Flush whenever a probe confirms we're online & there are pending ops.
  }, [isOnline, probeTick, pendingCount])
}

/**
 * Run auto-sync; safe to call inside a component tree. Returns null
 * (it's a side-effecting hook only).
 */
export function AutoSync() {
  useAutoSync()
  return null
}