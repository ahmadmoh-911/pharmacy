import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db } from '../../db'
import { expiryStatus, formatNumber } from '../../lib/format'

export default function NotificationsPanel({ open, onClose }) {
  const navigate = useNavigate()

  const alerts = useLiveQuery(
    async () => {
      const products = await db.products.toArray()
      const rows = []

      for (const product of products) {
        const stock = await db.computeTotalStock(product.id)
        const expiry = await db.computeNearestExpiry(product.id)
        const _58 = product.low_stock_threshold ?? 20
        const status = expiryStatus(expiry)
        if (stock <= _58 || status.tone === 'error' || status.tone === 'warning') {
          rows.push({
            ...product,
            stock,
            expiry,
            exp: status,
          })
        }
      }

      return rows.sort((a, b) => a.expiry - b.expiry)
    },
    [],
    [],
  )

  if (!open) {
    return null
  }

  const goTo = (path) => {
    onClose()
    navigate(path)
  }

  return (
    <div
      className="fixed inset-0 z-[55] flex items-end sm:items-center justify-center"
      role="dialog"
      aria-modal="true"
    >
      <div className="absolute inset-0 bg-inverse-surface/40 backdrop-blur-sm" onClick={onClose} />
      <div className="relative w-full sm:max-w-md bg-surface-container-lowest rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[70dvh] flex flex-col overflow-hidden animate-slideUp">
        <div className="flex items-center justify-between p-space-md bg-surface-container-low">
          <div className="flex items-center gap-space-xs">
            <div className="w-9 h-9 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[20px]">notifications</span>
            </div>
            <div className="flex flex-col">
              <span className="font-label-lg text-label-lg font-bold text-on-surface">
                التنبيهات والمخزون الهادف
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant">
                {alerts?.length || 0} صنف يحتاج انتباهك
              </span>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="إغلاق"
            className="w-9 h-9 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>
        <div className="overflow-y-auto p-space-md flex flex-col gap-space-sm">
          {alerts?.length === 0 && (
            <div className="py-10 text-center">
              <span className="material-symbols-outlined text-[40px] text-secondary">verified</span>
              <p className="font-label-lg text-label-lg font-bold text-on-surface mt-2">
                المخزون مطمئن — لا توجد تنبيهات
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                كل الأصناف ضمن الحدود الآمنة.
              </p>
            </div>
          )}
          {alerts?.map((item) => {
            return (
              <button
                onClick={() => goTo('/inventory')}
                className="flex items-center gap-space-sm p-space-sm rounded-xl bg-surface-container-lowest shadow-sm hover:bg-surface-container-low transition-colors text-right"
                key={item.id}
              >
                <span
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${item.stock <= (item.low_stock_threshold ?? 20) ? 'bg-error-container/50 text-on-error-container' : 'bg-amber-100 text-amber-800'}`}
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {item.stock <= (item.low_stock_threshold ?? 20)
                      ? 'priority_high'
                      : 'event_busy'}
                  </span>
                </span>
                <span className="flex flex-col min-w-0 flex-1">
                  <span className="font-label-md text-label-md font-bold text-on-surface truncate">
                    {item.name}
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                    {item.stock <= (item.low_stock_threshold ?? 20)
                      ? `مخزون منخفض: ${formatNumber(item.stock)} فقط`
                      : item.exp?.label || '—'}
                  </span>
                </span>
                <span className="material-symbols-outlined text-[18px] text-outline">
                  chevron_left
                </span>
              </button>
            )
          })}
        </div>
      </div>
    </div>
  )
}
