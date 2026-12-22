import { useEffect } from 'react'
import { BRAND } from '../lib/constants'

export default function SplashScreen({ onDone }) {
  useEffect(() => {
    const timeout = setTimeout(onDone, 1200)
    return () => clearTimeout(timeout)
  }, [onDone])

  return (
    <div className="fixed inset-0 z-[70] bg-surface text-on-surface flex flex-col">
      <main className="flex-1 flex flex-col relative w-full overflow-hidden items-center justify-center min-h-screen p-margin select-none">
        <div className="absolute -top-24 -right-24 w-80 h-80 bg-primary-fixed/25 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 -left-24 w-80 h-80 bg-secondary-fixed/20 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col items-center justify-center w-full max-w-xs text-center my-auto">
          <div className="relative flex items-center justify-center mb-space-lg">
            <div
              className="absolute w-36 h-36 rounded-full bg-primary-fixed/30 animate-ping opacity-25"
              style={{
                animationDuration: '3s',
              }}
            />
            <div className="relative w-24 h-24 rounded-full bg-surface-container-lowest shadow-xl overflow-hidden">
              <img
                src={`${import.meta.env.BASE_URL}logo.png`}
                alt={BRAND.name}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold tracking-tight">
            {BRAND.name}
          </h1>
          <span className="material-symbols-outlined text-primary animate-spin text-[24px] mt-space-xl">
            progress_activity
          </span>
        </div>
        <div className="relative z-10 w-full flex justify-center pb-space-sm">
          <p className="font-body-sm text-body-sm text-outline text-center">
            managed by: ahmadmoh_911
          </p>
        </div>
      </main>
    </div>
  )
}
