import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { canPickFolder, connectFolder, getBackupStatus, isNative } from '../lib/backup'
import { useToast } from './ui/Toast'

const formatWhen = (value) =>
  new Date(value).toLocaleString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    hour: 'numeric',
    minute: '2-digit',
  })

function describe(status) {
  if (status.auto_error) {
    return `آخر محاولة نسخ تلقائي لم تنجح: ${status.auto_error}`
  }

  if (isNative()) {
    const place =
      status.auto_place === 'app' ? 'داخل التطبيق' : 'في مجلد المستندات (Documents) على الجهاز'
    return `نسخة كل يوم ${place}، ويُحتفظ بآخر 7 نسخ.`
  }

  if (!canPickFolder()) {
    return 'هذا المتصفح لا يدعم الحفظ التلقائي. استخدم «إصدار ملف» بانتظام، أو افتح البرنامج من Chrome أو Edge.'
  }

  if (status.needsPermission) {
    return `المتصفح يحتاج موافقتك مجدداً ليحفظ في مجلد «${status.folderName}».`
  }

  if (status.folderName) {
    return `نسخة كل يوم في مجلد «${status.folderName}»، ويُحتفظ بآخر 7 نسخ.`
  }

  return 'اختر مجلداً مرة واحدة ليحفظ البرنامج نسخة كل يوم. إذا كان المجلد ضمن Google Drive أو OneDrive تبقى بياناتك حتى لو ضاع الجهاز.'
}

export default function AutoBackupCard() {
  const { showToast } = useToast()
  const [busy, setBusy] = useState(false)
  const status = useLiveQuery(() => getBackupStatus(), [], null)

  if (!status) {
    return null
  }

  const connect = async (pickNew) => {
    setBusy(true)
    try {
      if (await connectFolder({ pickNew })) {
        showToast('تم تفعيل النسخ التلقائي', 'سيحفظ البرنامج نسخة كل يوم في المجلد الذي اخترته.')
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        showToast('تعذر تفعيل النسخ التلقائي', err?.message || 'حدث خطأ غير متوقع.', 'error')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center justify-between gap-space-sm">
      <div className="flex-1 min-w-[14rem] flex items-start gap-space-sm">
        <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
          <span className="material-symbols-outlined text-[22px]">update</span>
        </div>
        <div className="flex flex-col min-w-0">
          <span className="font-label-lg text-label-lg text-on-surface">نسخ احتياطي تلقائي</span>
          <span
            className={`font-body-sm text-body-sm ${status.auto_error ? 'text-error' : 'text-on-surface-variant'}`}
          >
            {describe(status)}
          </span>
          {status.auto_at && (
            <span className="font-label-sm text-label-sm text-secondary font-semibold">
              آخر نسخة تلقائية: {formatWhen(status.auto_at)}
            </span>
          )}
        </div>
      </div>
      {canPickFolder() && (
        <button
          onClick={() => connect(!status.needsPermission)}
          disabled={busy}
          className="bg-primary text-on-primary text-label-lg h-11 px-space-md rounded-lg active:scale-95 transition-transform shadow-xs flex-shrink-0 disabled:opacity-60"
        >
          {status.needsPermission ? 'السماح' : status.folderName ? 'تغيير المجلد' : 'اختيار مجلد'}
        </button>
      )}
    </div>
  )
}
