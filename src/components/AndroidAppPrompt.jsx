import { useState } from 'react'
import { useApkAvailable } from '../hooks/useApkAvailable'
import { isAndroidBrowser, isPromptSnoozed, snoozePrompt } from '../lib/androidApp'
import AndroidInstallModal from './AndroidInstallModal'

/**
 * Offers the APK to people who open the site in an Android browser.
 * Sits in the page flow so it never covers the sale buttons.
 */
export default function AndroidAppPrompt() {
  const available = useApkAvailable()
  const [hidden, setHidden] = useState(() => !isAndroidBrowser() || isPromptSnoozed())
  const [open, setOpen] = useState(false)

  if (hidden || !available) {
    return null
  }

  const dismiss = () => {
    snoozePrompt()
    setHidden(true)
  }

  return (
    <>
      <section
        aria-label="تطبيق الأندرويد"
        className="mx-space-md mt-space-md p-space-sm rounded-2xl bg-primary/10 border border-primary/20 flex flex-col gap-space-sm"
      >
        <div className="flex items-center gap-space-sm">
          <div className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[22px]">android</span>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-label-lg text-label-lg font-bold text-on-surface">
              نزّل التطبيق على هاتفك
            </span>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              يفتح من الشاشة الرئيسية ويمسح الباركود بالكاميرا.
            </span>
          </div>
        </div>
        <div className="flex items-center gap-space-sm">
          <button
            onClick={() => setOpen(true)}
            className="flex-1 h-11 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold active:scale-95 transition-transform"
          >
            تنزيل
          </button>
          <button
            onClick={dismiss}
            className="h-11 px-5 rounded-xl text-on-surface-variant font-label-lg text-label-lg active:scale-95 transition-transform"
          >
            لاحقاً
          </button>
        </div>
      </section>
      <AndroidInstallModal open={open} onClose={() => setOpen(false)} onDownload={snoozePrompt} />
    </>
  )
}
