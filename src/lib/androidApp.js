import { Capacitor } from '@capacitor/core'

// `npm run build:pages` puts the APK next to index.html under this name.
export const APK_FILENAME = 'saydalitak.apk'
export const APK_URL = `${import.meta.env.BASE_URL}${APK_FILENAME}`

const SNOOZE_KEY = 'android-app-prompt-snoozed-until'
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000

export const isAndroidBrowser = () =>
  !Capacitor.isNativePlatform() && /android/i.test(navigator.userAgent)

let apkCheck = null

/**
 * Whether this site serves an APK. Hosts that answer unknown paths with
 * index.html are told apart by the content type.
 */
export function isApkAvailable() {
  if (Capacitor.isNativePlatform()) {
    return Promise.resolve(false)
  }

  apkCheck ||= fetch(APK_URL, { method: 'HEAD', cache: 'no-store' })
    .then((res) => res.ok && !(res.headers.get('content-type') || '').includes('text/html'))
    .catch(() => {
      // Offline now; ask again next time.
      apkCheck = null
      return false
    })

  return apkCheck
}

export function isPromptSnoozed() {
  try {
    return Number(localStorage.getItem(SNOOZE_KEY)) > Date.now()
  } catch {
    return false
  }
}

export function snoozePrompt() {
  try {
    localStorage.setItem(SNOOZE_KEY, String(Date.now() + SNOOZE_MS))
  } catch {}
}
