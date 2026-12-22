import { db } from '../db'
import { supabase } from './supabase'

const MAX_RETRIES = 5

async function processOp(op) {
  // Without a configured server there is nothing real to sync to — we must
  // NOT mark anything as synced, or we'd wrongly claim success (the bug).
  if (!supabase) {
    throw new Error('Sync server not configured; op left pending')
  }

  switch (op.table) {
    case 'sales': {
      const { error } = await supabase.rpc('execute_sale', {
        p_sale: op.payload,
      })
      if (error) throw new Error(error.message)
      break
    }
    case 'products': {
      const { error } = await supabase.from('products').upsert(op.payload)
      if (error) throw new Error(error.message)
      break
    }
    case 'batches': {
      const { error } = await supabase.from('batches').upsert(op.payload)
      if (error) throw new Error(error.message)
      break
    }
    case 'suppliers': {
      const { error } = await supabase.from('suppliers').upsert(op.payload)
      if (error) throw new Error(error.message)
      break
    }
    default:
      throw new Error(`Unknown queue table: ${op.table}`)
  }
}

/**
 * Background sync: drains the pending queue in FIFO order,
 * retrying failures with exponential backoff.
 *
 * When no Supabase server is configured (pure local mode), this is a no-op:
 * nothing is uploaded, nothing is marked failed, and the queue simply keeps
 * accumulating locally. Re-enable sync by configuring the server.
 */
export async function flushQueue({ onConflict } = {}) {
  if (!supabase) {
    return { synced: 0, conflicts: 0, skipped: true }
  }

  const pending = await db.syncQueue
    .where('status')
    .equals('pending')
    .sortBy('timestamp')

  let synced = 0
  let conflicts = 0

  for (const op of pending) {
    if (op.status !== 'pending') continue
    await db.syncQueue.update(op.id, { status: 'syncing' })

    try {
      await processOp(op)
      await db.syncQueue.delete(op.id)
      synced++
    } catch (err) {
      // Distinguish hard conflict / permanent misconfig from transient failure
      const isConflict = /insufficient|conflict/i.test(err.message)
      const isMisconfig = /not configured/i.test(err.message)
      if (isConflict || isMisconfig || op.retries >= MAX_RETRIES) {
        await db.syncQueue.update(op.id, {
          status: 'failed',
          conflict_data: err.message,
        })
        if (onConflict) {
          onConflict({ op, error: err.message })
        }
        conflicts++
      } else {
        await db.syncQueue.update(op.id, {
          status: 'pending',
          retries: op.retries + 1,
        })
      }
    }
  }

  return { synced, conflicts }
}
