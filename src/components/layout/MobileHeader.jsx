import { useLocation, useNavigate } from 'react-router-dom'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { BRAND, NAV_ITEMS, REPORTS_NAV, SETTINGS_NAV } from '../../lib/constants'
import { hasPermission } from '../../lib/roles'
import AlertsButton from './AlertsButton'

function useSectionTitle() {
  const { pathname } = useLocation()

  if (pathname === '/') {
    return BRAND.name
  }

  return (
    [...NAV_ITEMS, REPORTS_NAV].find((item) => item.path !== '/' && pathname.startsWith(item.path))
      ?.label || BRAND.name
  )
}

export default function MobileHeader() {
  const navigate = useNavigate()
  const { role } = useCurrentUser()
  const canSeeSettings = hasPermission(role, SETTINGS_NAV.permission)
  const sectionTitle = useSectionTitle()

  return (
    <header className="safe-top lg:hidden fixed top-0 inset-x-0 z-40 bg-surface-container-lowest shadow-[0_1px_8px_rgba(0,0,0,0.06)]">
      <div className="h-16 px-margin flex items-center justify-between gap-space-sm">
        <div className="flex items-center gap-space-sm min-w-0">
          <img
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt=""
            className="w-10 h-10 rounded-xl object-cover shrink-0"
          />
          <h1 className="text-headline-md font-bold text-primary truncate">{sectionTitle}</h1>
        </div>
        <div className="flex items-center gap-space-sm shrink-0">
          <AlertsButton />
          {canSeeSettings && (
            <button
              className="w-11 h-11 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant active:scale-95 transition-transform"
              onClick={() => navigate(SETTINGS_NAV.path)}
              aria-label={SETTINGS_NAV.label}
            >
              <span className="material-symbols-outlined text-[22px]">{SETTINGS_NAV.icon}</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}
