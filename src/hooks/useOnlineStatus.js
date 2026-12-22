import { useEffect, useRef, useState } from 'react'
import { supabaseUrl, supabase } from '../services/supabase'

/**
 * Probe endpoint used to verify *real* internet reachability.
 * We hit the Supabase REST root with a lightweight HEAD request and short
 * timeout + AbortController. If Supabase is not configured we fall back to a
 * well-known public endpoint so the indicator stays meaningful in dev.
 *
 * IMPORTANT: we deliberately do NOT trust `navigator.onLine`. The browser
 * reports the local NIC/link state, which can be `true` while there is still
 * no actual internet routing (the exact bug observed). Only a successful
 * real network request proves reachability.
 */

const POLL_INTERVAL_MS = 15000
const REQUEST_TIMEOUT_MS = 5000

function defaultProbeUrl() {
  if (supabaseUrl) {
    // Supabase exposes /rest/v1/ as a lightweight, authenticated endpoint.
    // Accept any HTTP status < 500 as "online" (network round-trip worked).
    // Guard against a base URL that may already carry the /rest/v1/ suffix
    // to avoid the `.../rest/v1/rest/v1/` doubling bug.
    const base =
      supabaseUrl.endsWith('/') ? supabaseUrl.slice(0, -1) : supabaseUrl
    const root = base.split('/rest/v1')[0]
    return `${root}/rest/v1/`
  }
  return 'https://www.google.com/generate_204'
}

/**
 * Returns true if a real network round-trip succeeded. Accepts any HTTP
 * response (even error status codes) as *reachability*, because we only care
 * that a server actually answered over the wire — a 200/401/404 all prove
 * the device has working internet. Only a network-level failure means offline.
 */
async function probeReachability(url) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      cache: 'no-store',
      signal: controller.signal,
    })
    // Any resolved HTTP response (2xx,3xx,4xx) = host reachable.
    return res.status < 500
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState(false)
  const [onlineSince, setOnlineSince] = useState(null)
  // Counts completed probe attempts; used to re-run the sync effect.
  const [probeTick, setProbeTick] = useState(0)
  const lastOnlineRef = useRef(false)

  const probedOnline = async () => {
    const ok = await probeReachability(defaultProbeUrl())
    lastOnlineRef.current = ok
    setIsOnline(ok)
    setOnlineSince(ok ? Date.now() : null)
    setProbeTick((t) => t + 1)
  }

  useEffect(() => {
    // Nothing to reach while sync is off.
    if (!supabase) return

    let cancelled = false
    let timer = null

    const check = async () => {
      if (cancelled) return
      const ok = await probeReachability(defaultProbeUrl())
      if (cancelled) return
      lastOnlineRef.current = ok
      setIsOnline(ok)
      setOnlineSince(ok ? Date.now() : null)
      setProbeTick((t) => t + 1)
    }

    // First probe immediately so we never assume we're online.
    check()

    // Poll on an interval so we detect when real internet returns/lapses.
    timer = setInterval(check, POLL_INTERVAL_MS)

    return () => {
      cancelled = true
      if (timer) clearInterval(timer)
    }
  }, [])

  return { isOnline, onlineSince, probeTick }
}