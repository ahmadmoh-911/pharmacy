import { useOnlineStatus } from '../../hooks/useOnlineStatus'
import { useSyncQueue } from '../../hooks/useSyncQueue'
import { supabase } from '../../services/supabase'

const VARIANTS = {
  online: {
    wrapper: 'bg-secondary text-white',
    message: 'متصل وتمت المزامنة',
  },
  syncing: {
    wrapper: 'bg-secondary-container text-primary',
    message: 'جاري المزامنة...',
  },
  offline: {
    wrapper: 'bg-error text-white',
    message: 'غير متصل — البيانات محفوظة محلياً',
  },
  pending: {
    wrapper: 'bg-amber-500 text-white',
    message: 'عمليات بانتظار الرفع',
  },
  conflict: {
    wrapper: 'bg-error text-white',
    message: 'عملية لم تتم مزامنتها — راجعها',
  },
}

export default function ConnectionStatusBanner() {
  const { isOnline } = useOnlineStatus()
  const { pendingCount, isSyncing, failedCount, failedErrors } = useSyncQueue()

  // Pure local mode (no Supabase configured): suppress all sync-related
  // status (no "جاري المزامنة", no "بانتظار الرفع", no red conflict banner).
  // The app is fully offline-first; queue just accumulates silently.
  if (!supabase) return null

  let variant
  if (failedCount > 0) {
    // A conflict/misconfig needs attention — surfaces regardless of link state
    variant = 'conflict'
  } else if (!isOnline) {
    variant = pendingCount > 0 ? 'pending' : 'offline'
  } else if (isSyncing) {
    variant = 'syncing'
  } else {
    variant = 'online'
  }

  const { wrapper, message } = VARIANTS[variant]

  // Only render when something is actually worth telling the user.
  const show =
    !isOnline || isSyncing || pendingCount > 0 || failedCount > 0

  if (!show) return null

  const errorText =
    failedCount > 0 ? ` — ${failedErrors[0] || 'انظر للكونسول'}` : ''

  return (
    <div
      className={`${wrapper} sticky top-0 z-50 flex items-center justify-center gap-2 px-4 py-1.5 text-label-md font-semibold`}
      role="status"
      aria-live="polite"
      title={failedErrors.join(' | ')}
    >
      <span className="material-symbols-outlined text-[18px]">
        {failedCount > 0
          ? 'error'
          : !isOnline
            ? 'cloud_off'
            : isSyncing
              ? 'sync'
              : 'cloud_queue'}
      </span>
      <span>
        {message}
        {pendingCount > 0 && !isOnline ? ` (${pendingCount})` : ''}
        {failedCount > 0 ? ` (${failedCount})` : ''}
        {errorText}
      </span>
    </div>
  )
}