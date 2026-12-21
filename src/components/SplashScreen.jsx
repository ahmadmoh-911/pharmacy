import { useEffect, useState } from 'react'
import { BRAND } from '../lib/constants'

const STEPS = [
  {
    label: 'جاري فحص قاعدة البيانات المحلية...',
    pct: 55,
  },
  {
    label: 'التحقق من التفاعلات الدوائية و الصلاحيات...',
    pct: 76,
  },
  {
    label: 'ربط المخزون بالسجل المحلي الآمن...',
    pct: 91,
  },
  {
    label: 'جاهز لتقديم الرعاية الصيدلانية',
    pct: 100,
  },
]

export default function SplashScreen({ onDone }) {
  const [step, setStep] = useState(0)

  useEffect(() => {
    const interval = setInterval(() => {
      setStep((i) => (i >= STEPS.length - 1 ? (clearInterval(interval), i) : i + 1))
    }, 850)

    const timeout = setTimeout(onDone, 3600)

    return () => {
      clearInterval(interval)
      clearTimeout(timeout)
    }
  }, [onDone])

  const current = STEPS[Math.min(step, STEPS.length - 1)]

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
              <img src={`${import.meta.env.BASE_URL}logo.png`} alt={BRAND.name} className="w-full h-full object-cover" />
            </div>
          </div>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold tracking-tight">
            {BRAND.name}
          </h1>
          <div className="w-full mt-space-xl">
            <div className="flex items-center justify-between mb-space-xs">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary animate-spin text-[18px]">
                  sync
                </span>
                <span className="font-label-sm text-label-sm text-on-surface font-medium">
                  {current.label}
                </span>
              </div>
              <span className="font-label-sm text-label-sm text-primary font-bold">
                {current.pct}%
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-surface-container overflow-hidden">
              <div
                className="h-full rounded-full bg-gradient-to-l from-primary to-secondary-container transition-all duration-300 ease-out"
                style={{
                  width: `${current.pct}%`,
                }}
              />
            </div>
          </div>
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
