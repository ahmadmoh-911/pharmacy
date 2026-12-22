import { NavLink } from 'react-router-dom'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { BRAND, NAV_ITEMS, REPORTS_NAV, SETTINGS_NAV } from '../../lib/constants'
import { hasPermission } from '../../lib/roles'

export default function TopNav() {
  const { role } = useCurrentUser()
  const items = NAV_ITEMS.filter((item) => !item.permission || hasPermission(role, item.permission))
  const canSeeReports = hasPermission(role, REPORTS_NAV.permission)
  const canSeeSettings = hasPermission(role, SETTINGS_NAV.permission)

  return (
    <header className="hidden md:flex items-center justify-between px-8 h-20 bg-surface-container-lowest/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.04)] sticky top-0 z-40">
      <NavLink to="/" className="flex items-center gap-3">
        <img
          src={`${import.meta.env.BASE_URL}logo.png`}
          alt={BRAND.name}
          className="w-10 h-10 rounded-xl object-cover shadow-sm"
        />
        <span className="font-headline-md text-headline-md font-bold text-primary">
          {BRAND.name}
          <span className="font-label-sm text-label-sm text-on-surface-variant font-medium mr-2">
            {BRAND.tagline}
          </span>
        </span>
      </NavLink>
      <nav className="flex items-center gap-1" aria-label="التنقل العلوي">
        {items.map((item) => (
          <NavLink
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) =>
              `flex items-center gap-2 px-4 py-2 rounded-full transition-colors text-label-md font-semibold ${isActive ? 'bg-secondary-container text-on-secondary-container' : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'}`
            }
            key={item.path}
          >
            <span className="material-symbols-outlined text-[18px]">{item.icon}</span>
            {item.label}
          </NavLink>
        ))}
        {canSeeReports && (
          <NavLink
            to={REPORTS_NAV.path}
            className={({ isActive }) =>
              `flex items-center gap-2 px-4 py-2 rounded-full transition-colors text-label-md font-semibold ${isActive ? 'bg-secondary-container text-on-secondary-container' : 'text-on-surface-variant hover:text-on-surface hover:bg-surface-container'}`
            }
          >
            <span className="material-symbols-outlined text-[18px]">{REPORTS_NAV.icon}</span>
            {REPORTS_NAV.label}
          </NavLink>
        )}
      </nav>
      {canSeeSettings && (
        <NavLink
          to={SETTINGS_NAV.path}
          className="w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors"
          aria-label={SETTINGS_NAV.label}
        >
          <span className="material-symbols-outlined text-[22px]">{SETTINGS_NAV.icon}</span>
        </NavLink>
      )}
    </header>
  )
}
