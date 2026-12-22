import { NavLink } from 'react-router-dom'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { NAV_ITEMS } from '../../lib/constants'
import { hasPermission } from '../../lib/roles'

const ORDER = ['/', '/inventory', '/pos', '/accounts', '/suppliers']

export default function BottomNav() {
  const { role } = useCurrentUser()

  const items = ORDER.map((path) => NAV_ITEMS.find((item) => item.path === path)).filter(
    (item) => !item.permission || hasPermission(role, item.permission),
  )

  return (
    <nav
      className="safe-bottom fixed bottom-0 inset-x-0 z-40 bg-surface-container-lowest border-t border-outline-variant/50 shadow-[0_-2px_12px_rgba(0,0,0,0.06)] lg:hidden"
      aria-label="التنقل الرئيسي"
    >
      <div
        className="grid h-[4.5rem] max-w-xl mx-auto"
        style={{
          gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
        }}
      >
        {items.map((item) => {
          const isPos = item.path === '/pos'

          return (
            <NavLink
              to={item.path}
              end={item.path === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center justify-end pb-2 gap-1 transition-colors ${isActive || isPos ? 'text-primary font-bold' : 'text-on-surface-variant'}`
              }
              key={item.path}
            >
              {({ isActive }) => (
                <>
                  {isPos ? (
                    <span className="w-14 h-14 -mt-6 rounded-full flex items-center justify-center shadow-lg ring-4 ring-surface-container-lowest bg-primary text-on-primary active:scale-95 transition-transform">
                      <span className="material-symbols-outlined filled text-[28px]">
                        {item.icon}
                      </span>
                    </span>
                  ) : (
                    <span
                      className={`w-12 h-7 rounded-full flex items-center justify-center ${isActive ? 'bg-primary/15' : ''}`}
                    >
                      <span
                        className={`material-symbols-outlined text-[22px] ${isActive ? 'filled' : ''}`}
                      >
                        {item.icon}
                      </span>
                    </span>
                  )}
                  <span className="text-[12px] leading-4 whitespace-nowrap">{item.label}</span>
                </>
              )}
            </NavLink>
          )
        })}
      </div>
    </nav>
  )
}
