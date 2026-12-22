import { useLiveQuery } from 'dexie-react-hooks'
import { connectFolder, getBackupStatus, shareBackup } from '../lib/backup'
import { useToast } from './ui/Toast'

/**
 * Asks for a copy outside this device when a week has passed without one.
 */
export default function BackupReminder() {
  const { showToast } = useToast()
  const status = useLiveQuery(() => getBackupStatus(), [], null)

  if (!status?.remind) {
    return null
  }

  const save = async () => {
    try {
      if (status.needsPermission) {
        await connectFolder()
      } else if (await shareBackup()) {
        showToast('النسخة جاهزة', 'احفظها خارج هذا الجهاز، مثل Google Drive أو واتساب.')
      }
    } catch (err) {
      showToast('تعذر حفظ النسخة', err?.message || 'حدث خطأ غير متوقع.', 'error')
    }
  }

  return (
    <section className="bg-surface-container-lowest rounded-2xl p-space-md shadow-sm border border-surface-container/60 flex flex-wrap items-center justify-between gap-space-sm">
      <div className="flex-1 min-w-[14rem] flex items-start gap-space-sm">
        <span className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
          <span className="material-symbols-outlined text-[22px]">save</span>
        </span>
        <div className="flex flex-col min-w-0">
          <span className="font-label-lg text-label-lg font-bold text-on-surface">
            احفظ نسخة خارج الجهاز
          </span>
          <span className="font-body-sm text-body-sm text-on-surface-variant">
            مرّ أسبوع أو أكثر بدون نسخة. إذا ضاع الجهاز تضيع البيانات.
          </span>
        </div>
      </div>
      <button
        onClick={save}
        className="h-11 px-space-md rounded-xl bg-primary text-on-primary text-label-lg active:scale-95 transition-all shrink-0"
      >
        {status.needsPermission ? 'السماح' : 'حفظ نسخة'}
      </button>
    </section>
  )
}
