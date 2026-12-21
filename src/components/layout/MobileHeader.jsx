import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { BRAND, NAV_ITEMS, SETTINGS_NAV } from '../../lib/constants'
import { expiryStatus } from '../../lib/format'
import { hasPermission } from '../../lib/roles'
import NotificationsPanel from './NotificationsPanel'

function useSectionTitle() {
  const { pathname } = useLocation()

  const current = NAV_ITEMS.find((item) =>
    item.path === '/' ? pathname === '/' : pathname.startsWith(item.path),
  )

  if (current) {
    return current.label
  }

  return ''
}

export default function MobileHeader() {
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const navigate = useNavigate()
  const { role } = useCurrentUser()
  const canSeeSettings = hasPermission(role, SETTINGS_NAV.permission)
  const sectionTitle = useSectionTitle()

  const alertCount = useLiveQuery(
    async () => {
      const products = await db.products.toArray()
      let count = 0

      for (const product of products) {
        const _74 = await db.computeTotalStock(product.id)
        const expiry = await db.computeNearestExpiry(product.id)
        const status = expiryStatus(expiry)
        if (
          _74 <= (product.low_stock_threshold ?? 20) ||
          status.tone === 'error' ||
          status.tone === 'warning'
        ) {
          count++
        }
      }

      return count
    },
    [],
    0,
  )

  return (
    <header className="md:hidden fixed top-0 inset-x-0 z-40">
      <div className="h-auto bg-surface-container-lowest/95 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
        <div className="bg-secondary-container/30 px-margin py-space-xs flex items-center justify-between">
          <div className="flex items-center gap-space-xs">
            <span className="w-2 h-2 rounded-full bg-secondary animate-pulse" />
            <span className="font-label-sm text-label-sm text-on-secondary-container font-medium">
              يعمل وفق البيانات المحلية
            </span>
          </div>
          <span className="material-symbols-outlined text-secondary text-[16px]">cloud_done</span>
        </div>
        <div className="h-20 px-margin flex items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <img
              src={`${import.meta.env.BASE_URL}logo.png`}
              alt={BRAND.name}
              className="w-10 h-10 rounded-xl object-cover shadow-sm"
            />
            <div className="flex flex-col">
              <div className="flex items-center gap-space-xs">
                <span className="font-headline-sm text-headline-sm text-primary font-bold leading-tight">
                  {BRAND.name}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                  {BRAND.tagline}
                </span>
              </div>
              <span className="font-label-sm text-label-sm text-on-surface-variant leading-none mt-0.5">
                {sectionTitle}
              </span>
            </div>
          </div>
          <div className="flex items-center gap-space-sm">
            <button
              className="relative w-10 h-10 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant active:scale-95 transition-transform"
              onClick={() => setNotificationsOpen(true)}
              aria-label="التنبيهات"
            >
              <span className="material-symbols-outlined text-[22px]">notifications</span>
              {alertCount > 0 && (
                <span className="absolute -top-0.5 -left-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-error text-on-error text-[10px] font-bold flex items-center justify-center">
                  {alertCount}
                </span>
              )}
            </button>
            {canSeeSettings && (
              <button
                className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface active:scale-95 transition-transform"
                onClick={() => navigate(SETTINGS_NAV.path)}
                aria-label={SETTINGS_NAV.label}
              >
                <span className="material-symbols-outlined text-[22px]">{SETTINGS_NAV.icon}</span>
              </button>
            )}
          </div>
        </div>
      </div>
      <NotificationsPanel open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />
    </header>
  )
}
