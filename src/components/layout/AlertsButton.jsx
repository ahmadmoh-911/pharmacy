import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { getStockAlerts } from '../../lib/stock'
import NotificationsPanel from './NotificationsPanel'

/**
 * Bell with the number of products that need attention; opens their list.
 */
export default function AlertsButton() {
  const [open, setOpen] = useState(false)
  const alerts = useLiveQuery(() => getStockAlerts(), [], [])

  return (
    <>
      <button
        className="relative w-11 h-11 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant hover:bg-surface-variant active:scale-95 transition"
        onClick={() => setOpen(true)}
        aria-label="التنبيهات"
      >
        <span className="material-symbols-outlined text-[22px]">notifications</span>
        {alerts.length > 0 && (
          <span className="absolute -top-0.5 -left-0.5 min-w-[20px] h-5 px-1 rounded-full bg-error text-on-error text-[11px] font-bold flex items-center justify-center">
            {alerts.length}
          </span>
        )}
      </button>
      <NotificationsPanel open={open} alerts={alerts} onClose={() => setOpen(false)} />
    </>
  )
}
