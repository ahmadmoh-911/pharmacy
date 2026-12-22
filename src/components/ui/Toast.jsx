import { createContext, useCallback, useContext, useRef, useState } from 'react'

const ToastContext = createContext(null)

/**
 * Gives { showToast(title, desc, tone), dismiss }.
 */
export function useToast() {
  return useContext(ToastContext)
}

const TONE_ICONS = {
  success: 'check_circle',
  info: 'info',
  warning: 'warning',
  error: 'error',
}

export function ToastProvider({ children }) {
  const [toast, setToast] = useState(null)
  const timerRef = useRef(null)

  const showToast = useCallback((title, desc = '', tone = 'success') => {
    if (timerRef.current) {
      clearTimeout(timerRef.current)
    }

    setToast({
      title,
      desc,
      tone,
    })

    timerRef.current = setTimeout(() => setToast(null), 3200)
  }, [])

  const dismiss = useCallback(() => setToast(null), [])

  return (
    <ToastContext.Provider
      value={{
        showToast,
        dismiss,
      }}
    >
      {children}
      <div
        className={`fixed top-[calc(env(safe-area-inset-top,0px)+0.75rem)] left-4 right-4 sm:left-1/2 sm:right-auto sm:w-[28rem] sm:-translate-x-1/2 z-[60] transform transition-all duration-300 pointer-events-none ${toast ? 'translate-y-0 opacity-100' : '-translate-y-24 opacity-0'}`}
        aria-live="polite"
        role="status"
      >
        {toast && (
          <div className="bg-inverse-surface text-inverse-on-surface p-3 rounded-xl shadow-lg flex items-center gap-3">
            <span
              className={`material-symbols-outlined text-[22px] shrink-0 ${toast.tone === 'error' ? 'text-error-container' : toast.tone === 'warning' ? 'text-amber-300' : 'text-inverse-primary'}`}
            >
              {TONE_ICONS[toast.tone] || 'check_circle'}
            </span>
            <div className="flex flex-col flex-1 min-w-0">
              <span className="font-label-md text-label-md font-bold">{toast.title}</span>
              {toast.desc && (
                <span className="font-body-sm text-body-sm opacity-80 break-words">
                  {toast.desc}
                </span>
              )}
            </div>
            <button
              onClick={dismiss}
              aria-label="إغلاق الإشعار"
              className="pointer-events-auto text-inverse-on-surface/60 hover:text-inverse-on-surface"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          </div>
        )}
      </div>
    </ToastContext.Provider>
  )
}
