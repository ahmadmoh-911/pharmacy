import { createClient } from '@supabase/supabase-js'

const rawUrl = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY

/**
 * Normalize the configured URL to a bare origin. supabase-js appends its
 * own paths (`/rest/v1/`, `/auth/v1/`, etc.), so if the env value already
 * carries `/rest/v1/` we must strip it — otherwise every request doubles to
 * `.../rest/v1/rest/v1/...` and returns 401 (the exact bug observed).
 */
function normalizeBaseUrl(input) {
  if (!input) return null
  const noSlash = input.endsWith('/') ? input.slice(0, -1) : input
  return noSlash.split('/rest/v1')[0]
}

const url = normalizeBaseUrl(rawUrl)

// Export null when not configured so the app can fall back to
// fully-local/offline mode during development.
export const supabase =
  url && anonKey
    ? createClient(url, anonKey, {
        auth: { persistSession: true, autoRefreshToken: true },
      })
    : null

export { url as supabaseUrl }
