import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../db'

/**
 * Current user of this device, read from local settings; defaults to an admin.
 */
export function useCurrentUser() {
  const profile = useLiveQuery(
    () => db.settings.get('current-user').then((record) => record || null),
    [],
    null,
  )

  return {
    role: (profile && profile.role) || 'admin',
    fullName: (profile && profile.full_name) || 'د. سارة الجهني',
    uid: (profile && profile.uid) || 'local-user',
  }
}
