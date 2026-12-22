import { NavLink } from 'react-router-dom'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { NAV_ITEMS } from '../../lib/constants'
import { hasPermission } from '../../lib/roles'

export default function BottomNav() {
  const { role } = useCurrentUser()

  const allowed = NAV_ITEMS.filter(
    (item) =>
      item.path !== '/settings' && (!item.permission || hasPermission(role, item.permission)),
  )

  const byPath = Object.fromEntries(allowed.map((item) => [item.path, item]))

  const items = ['/', '/inventory', '/pos', '/accounts', '/suppliers']
    .map((path) => byPath[path])
    .filter(Boolean)

  return (
    <nav
      className="safe-bottom fixed bottom-0 inset-x-0 z-40 bg-surface-container-lowest/90 backdrop-blur-xl shadow-[0_-2px_12px_rgba(0,0,0,0.05)] md:hidden"
      aria-label="التنقل الرئيسي"
    >
      <div
        className="grid items-end h-[78px] px-space-xs"
        style={{
          gridTemplateColumns: `repeat(${items.length}, 1fr)`,
        }}
      >
        {items.map((item) => {
          const isPos = item.path === '/pos'

          return (
            <NavLink
              to={item.path}
              end={item.path === '/'}
              aria-label={item.label}
              className={({ isActive }) =>
                `flex h-full min-w-[44px] transition-colors ${isPos ? 'flex-col items-center justify-end gap-1' : 'flex-col items-center justify-center gap-0.5'} ${isActive && !isPos ? 'text-primary font-bold' : 'text-on-surface-variant'}`
              }
              key={item.path}
            >
              {({ isActive }) =>
                isPos ? (
                  <>
                    <span
                      className={`w-14 h-14 -mt-7 rounded-full flex items-center justify-center shadow-lg ring-4 ring-surface-container-lowest transition-all active:scale-95 ${isActive ? 'bg-primary text-on-primary scale-105' : 'bg-primary text-on-primary'}`}
                    >
                      <span className="material-symbols-outlined filled text-[28px]">
                        {item.icon}
                      </span>
                    </span>
                    <span className="font-label-sm text-label-sm font-bold text-primary">
                      {item.label}
                    </span>
                  </>
                ) : (
                  <>
                    <span
                      className={`material-symbols-outlined text-[22px] ${isActive ? 'filled' : ''}`}
                    >
                      {item.icon}
                    </span>
                    <span className="font-label-sm text-label-sm">{item.label}</span>
                  </>
                )
              }
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
