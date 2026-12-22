import { useNavigate } from 'react-router-dom'
import { APK_FILENAME, APK_URL } from '../lib/androidApp'
import Modal from './ui/Modal'

const STEPS = [
  'اضغط «تنزيل التطبيق» وانتظر حتى يكتمل التنزيل.',
  'افتح الملف من إشعار التنزيل أو من مجلد التنزيلات.',
  'إذا طلب الهاتف الإذن، اسمح للمتصفح بتثبيت التطبيقات، ثم اضغط «تثبيت».',
]

export default function AndroidInstallModal({ open, onClose, onDownload }) {
  const navigate = useNavigate()

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="تثبيت تطبيق الأندرويد"
      subtitle="ثلاث خطوات فقط"
      icon="android"
      footer={
        <a
          href={APK_URL}
          download={APK_FILENAME}
          onClick={onDownload}
          className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
        >
          <span className="material-symbols-outlined text-[18px]">download</span>
          تنزيل التطبيق
        </a>
      }
    >
      <ol className="flex flex-col gap-space-sm">
        {STEPS.map((step, i) => (
          <li className="flex items-start gap-space-sm" key={step}>
            <span className="w-6 h-6 rounded-full bg-primary/10 text-primary font-label-md text-label-md font-bold flex items-center justify-center shrink-0">
              {i + 1}
            </span>
            <span className="font-body-md text-body-md text-on-surface">{step}</span>
          </li>
        ))}
      </ol>
      <div className="bg-surface-container-low p-space-sm rounded-lg flex flex-col gap-1">
        <span className="font-label-lg text-label-lg font-bold text-on-surface">
          بياناتك لا تنتقل تلقائياً
        </span>
        <span className="font-body-md text-body-md text-on-surface-variant">
          التطبيق يبدأ ببيانات منفصلة عن الموقع. لنقل بياناتك، أصدر ملف البيانات من الإعدادات هنا، ثم
          استورده من إعدادات التطبيق.
        </span>
        <button
          onClick={() => {
            onClose()
            navigate('/settings')
          }}
          className="self-start min-h-[44px] font-label-lg text-label-lg font-bold text-primary"
        >
          فتح الإعدادات
        </button>
      </div>
    </Modal>
  )
}
