import { useEffect } from 'react'

export default function Modal({
  open,
  onClose,
  title,
  subtitle,
  icon = 'medical_services',
  iconClass = 'bg-primary/10 text-primary',
  children,
  footer,
}) {
  useEffect(() => {
    if (!open) {
      return
    }

    const onKey = (e) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'

    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  if (open) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div
          className="absolute inset-0 bg-inverse-surface/40 backdrop-blur-sm"
          onClick={onClose}
        />
        <div className="relative w-full sm:max-w-lg bg-surface-container-lowest rounded-t-2xl sm:rounded-2xl shadow-xl max-h-[92dvh] flex flex-col overflow-hidden animate-slideUp">
          <div className="flex items-center justify-between gap-space-sm p-space-md bg-surface-container-low shrink-0">
            <div className="flex items-center gap-space-sm min-w-0">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${iconClass}`}
              >
                <span className="material-symbols-outlined text-[20px]">{icon}</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="text-body-lg font-bold text-on-surface break-words">{title}</span>
                {subtitle && (
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    {subtitle}
                  </span>
                )}
              </div>
            </div>
            <button
              onClick={onClose}
              aria-label="إغلاق"
              className="shrink-0 w-10 h-10 rounded-full bg-surface-container-high flex items-center justify-center text-on-surface hover:bg-surface-variant transition-colors"
            >
              <span className="material-symbols-outlined text-[20px]">close</span>
            </button>
          </div>
          <div className="flex flex-col p-space-md gap-space-md overflow-y-auto">{children}</div>
          {footer && (
            <div className="flex items-center gap-space-sm p-space-md pb-[calc(1rem+env(safe-area-inset-bottom,0px))] sm:pb-4 bg-surface-container-lowest border-t border-outline-variant/40 shrink-0">
              {footer}
            </div>
          )}
        </div>
      </div>
    )
  }

  return null
}
