import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { formatNumber } from '../../lib/format'
import Modal from '../ui/Modal'

/**
 * Products that are low, expired or close to expiring. A tap opens the product in the inventory.
 */
export default function NotificationsPanel({ open, alerts, onClose }) {
  const navigate = useNavigate()

  const openProduct = (product) => {
    onClose()
    navigate('/inventory', { state: { productId: product.id } })
  }

  // Outside the header, whose stacking order would put the bottom bar on top of the list.
  return createPortal(
    <Modal
      open={open}
      onClose={onClose}
      title="التنبيهات"
      subtitle={alerts.length > 0 ? `أصناف تحتاج انتباهك: ${alerts.length}` : ''}
      icon="notifications"
    >
      {alerts.length === 0 ? (
        <div className="py-8 text-center">
          <span className="material-symbols-outlined text-[40px] text-secondary">verified</span>
          <p className="text-label-lg text-on-surface mt-2">لا توجد تنبيهات</p>
          <p className="text-body-sm text-on-surface-variant mt-1">
            لا يوجد صنف ناقص أو قريب من انتهاء الصلاحية.
          </p>
        </div>
      ) : (
        <div className="flex flex-col gap-space-xs">
          {alerts.map((item) => (
            <button
              onClick={() => openProduct(item)}
              className="flex items-center gap-space-sm p-space-sm rounded-xl bg-surface-container-low hover:bg-surface-container transition-colors text-right"
              key={item.id}
            >
              <span
                className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${item.isLow || item.expiryInfo.tone === 'error' ? 'bg-error-container text-on-error-container' : 'bg-amber-100 text-amber-800'}`}
              >
                <span className="material-symbols-outlined text-[20px]">
                  {item.isLow ? 'inventory_2' : 'event_busy'}
                </span>
              </span>
              <span className="flex flex-col min-w-0 flex-1">
                <span className="text-label-lg text-on-surface break-words">{item.name}</span>
                <span className="text-body-sm text-on-surface-variant">
                  {[
                    item.isLow &&
                      (item.stock > 0 ? `باقي ${formatNumber(item.stock)} علبة` : 'نفد من المخزون'),
                    item.isExpiring && item.expiryInfo.label,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </span>
              <span className="material-symbols-outlined text-[18px] text-outline shrink-0">
                chevron_left
              </span>
            </button>
          ))}
        </div>
      )}
    </Modal>,
    document.body,
  )
}
