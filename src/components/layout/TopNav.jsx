import { NavLink } from 'react-router-dom'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { BRAND, NAV_ITEMS, REPORTS_NAV, SETTINGS_NAV } from '../../lib/constants'
import { hasPermission } from '../../lib/roles'
import AlertsButton from './AlertsButton'

export default function TopNav() {
  const { role } = useCurrentUser()
  const canSeeSettings = hasPermission(role, SETTINGS_NAV.permission)

  // Settings has its own button at the end of the bar.
  const items = [...NAV_ITEMS, REPORTS_NAV].filter(
    (item) =>
      item.path !== SETTINGS_NAV.path && (!item.permission || hasPermission(role, item.permission)),
  )

  return (
    <header className="hidden lg:block h-[4.5rem] bg-surface-container-lowest shadow-[0_1px_8px_rgba(0,0,0,0.06)] sticky top-0 z-40">
      <div className="mx-auto max-w-[1440px] h-full px-space-lg flex items-center justify-between gap-space-md">
        <NavLink to="/" className="flex items-center gap-3 shrink-0">
          <img
            src={`${import.meta.env.BASE_URL}logo.png`}
            alt=""
            className="w-10 h-10 rounded-xl object-cover"
          />
          <span className="text-headline-md font-bold text-primary">{BRAND.name}</span>
        </NavLink>
        <nav className="flex items-center gap-1" aria-label="التنقل العلوي">
          {items.map((item) => (
            <NavLink
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                `flex items-center gap-2 px-4 h-11 rounded-full transition-colors text-label-lg whitespace-nowrap ${isActive ? 'bg-primary text-on-primary' : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'}`
              }
              key={item.path}
            >
              <span className="material-symbols-outlined text-[20px]">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="flex items-center gap-space-sm shrink-0">
          <AlertsButton />
          {canSeeSettings && (
            <NavLink
              to={SETTINGS_NAV.path}
              className={({ isActive }) =>
                `w-11 h-11 rounded-full flex items-center justify-center transition-colors ${isActive ? 'bg-primary text-on-primary' : 'bg-surface-container text-on-surface-variant hover:bg-surface-variant'}`
              }
              aria-label={SETTINGS_NAV.label}
              title={SETTINGS_NAV.label}
            >
              <span className="material-symbols-outlined text-[22px]">{SETTINGS_NAV.icon}</span>
            </NavLink>
          )}
        </div>
      </div>
    </header>
  )
}
