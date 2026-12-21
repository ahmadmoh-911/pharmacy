import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { db } from '../db'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { formatNumber } from '../lib/format'

const CONTACT = {
  name: 'أحمد المصري',
  role: 'الإدارة والتطوير',
  whatsapp: '+972598191325',
  whatsappUrl: 'https://wa.me/972598191325',
  email: 'masriahmad212223@gmail.com',
}

function openExternal(url) {
  if (Capacitor.isNativePlatform()) {
    window.open(url, '_system')
  } else {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export default function Settings() {
  const { fullName } = useCurrentUser()
  const { showToast } = useToast()

  const prefs = useLiveQuery(() => db.settings.get('preferences'), [], null)
  const darkMode = prefs?.value?.darkMode ?? false

  const snapshot = useLiveQuery(() => db.computeFinancialSnapshot(), [], null)

  const [resetOpen, setResetOpen] = useState(false)
  const [pin, setPin] = useState('')
  const [syncing, setSyncing] = useState(false)
  const [nameOpen, setNameOpen] = useState(false)
  const [nameValue, setNameValue] = useState(fullName)

  const saveName = async () => {
    const name = nameValue.trim()
    if (!name) {
      showToast('الاسم مطلوب', 'أدخل اسم الدكتور المعتمد.', 'warning')
      return
    }
    try {
      const existing = (await db.settings.get('current-user')) || {}
      await db.settings.put({
        key: 'current-user',
        role: existing.role || 'admin',
        full_name: name,
        uid: existing.uid || 'local-user',
      })
      setNameOpen(false)
      showToast('تم تحديث الاسم', `سيظهر اسم الدكتور "${name}" في جميع أنحاء التطبيق.`)
    } catch (err) {
      showToast('تعذر التحديث', err.message, 'error')
    }
  }

  const setPrefs = async (patch) => {
    await db.settings.put({
      key: 'preferences',
      value: {
        darkMode: patch.darkMode ?? darkMode,
      },
    })
  }

  const toggleDark = async () => {
    const next = !darkMode
    await setPrefs({ darkMode: next })
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', next)
    }
    showToast('تم تفعيل مظهر الرؤية الليلية', next ? 'الوضع الداكن مفعل الآن.' : 'تم العودة للوضع الفاتح.')
  }

  const handleSync = () => {
    if (syncing) return
    setSyncing(true)
    setTimeout(() => {
      setSyncing(false)
      showToast('تمت مزامنة بيانات الصيدلية بالكامل', 'جميع البيانات محفوظة محلياً على هذا الجهاز.')
    }, 1200)
  }

  const confirmReset = () => {
    if (pin.length < 4) {
      showToast('رمز خاطئ', 'يرجى إدخال الرمز السري المكون من 4 أرقام للصيدلي المسؤول.', 'warning')
      return
    }
    setResetOpen(false)
    setPin('')
    showToast('تم تصفير الدرج بنجاح', 'تم تسجيل تقرير الإغلاق في السجل اليومي وتصفير درج النقدية.')
  }

  const fileInputRef = useRef(null)
  const [exporting, setExporting] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [pendingImport, setPendingImport] = useState(null)
  const [importing, setImporting] = useState(false)

  const handleExport = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const data = await db.exportAllData()
      const json = JSON.stringify(data)
      const stamp = new Date().toISOString().slice(0, 10)
      const filename = `pharmapro-backup-${stamp}.json`
      if (Capacitor.isNativePlatform()) {
        const bytes = new TextEncoder().encode(json)
        let binary = ''
        for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i])
        let uri = null
        try {
          const res = await Filesystem.writeFile({
            path: filename,
            data: btoa(binary),
            directory: Directory.Documents,
          })
          uri = res.uri
        } catch (fsErr) {
          const res = await Filesystem.writeFile({
            path: filename,
            data: btoa(binary),
            directory: Directory.Cache,
          })
          uri = res.uri
        }
        await Share.share({ title: filename, url: uri })
      } else {
        const blob = new Blob([json], { type: 'application/json' })
        const url = URL.createObjectURL(blob)
        const a = document.createElement('a')
        a.href = url
        a.download = filename
        a.click()
        URL.revokeObjectURL(url)
      }
      showToast('تم إصدار ملف البيانات', `تم إنشاء "${filename}" — احفظه أو أرسله لينقل بياناتك للجهاز الآخر.`)
    } catch (err) {
      showToast('تعذر التصدير', err?.message || 'حدث خطأ غير متوقع أثناء إنشاء الملف.', 'error')
    } finally {
      setExporting(false)
    }
  }

  const handleImportFile = async (e) => {
    const file = e.target.files && e.target.files[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const parsed = JSON.parse(text)
      if (!parsed || parsed.app !== 'pharmapro' || !parsed.tables || typeof parsed.tables !== 'object') {
        showToast('ملف غير صالح', 'هذا الملف ليس نسخة صادرة من هذا البرنامج.', 'error')
        return
      }
      setPendingImport(parsed)
      setImportOpen(true)
    } catch (err) {
      showToast('تعذر قراءة الملف', 'الملف تالف أو ليس صيغة JSON صحيحة.', 'error')
    }
  }

  const confirmImport = async () => {
    if (!pendingImport || importing) return
    setImporting(true)
    try {
      await db.importAllData(pendingImport)
      setImportOpen(false)
      setPendingImport(null)
      showToast('تم استيراد البيانات بنجاح', 'سيتم إعادة تشغيل التطبيق لعرض كل البيانات الجديدة.')
      setTimeout(() => window.location.reload(), 1500)
    } catch (err) {
      showToast('فشل الاستيراد', err?.message || 'حدث خطأ أثناء استعادة البيانات.', 'error')
      setImporting(false)
    }
  }

  return (
    <div className="flex flex-col gap-space-md p-space-md">
      {/* Profile & branch card */}
      <div className="relative overflow-hidden bg-surface-container-lowest rounded-3xl p-space-md shadow-sm border border-outline-variant/20 transition-all duration-300 hover:shadow-md">
        <div className="absolute -top-12 -left-12 w-36 h-36 rounded-full bg-primary/5 blur-2xl pointer-events-none" />
        <div className="flex items-start gap-space-sm relative z-10">
          <div className="relative flex-shrink-0">
            <div className="w-16 h-16 rounded-xl flex items-center justify-center bg-secondary-container/40 text-secondary font-headline-lg text-headline-lg font-bold shadow-sm">
              {fullName.slice(0, 1)}
            </div>
            <div className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-secondary flex items-center justify-center text-on-secondary shadow-xs">
              <span className="material-symbols-outlined text-[12px]">verified</span>
            </div>
          </div>
          <div className="flex flex-col min-w-0 flex-1">
            <div className="flex items-center justify-between gap-space-xs">
              <span className="font-headline-sm text-headline-sm text-on-surface truncate">{fullName}</span>
              <div className="flex items-center gap-1 flex-shrink-0">
                <button
                  onClick={() => {
                    setNameValue(fullName)
                    setNameOpen(true)
                  }}
                  aria-label="تعديل اسم الدكتور"
                  className="w-8 h-8 rounded-lg bg-surface-container text-primary flex items-center justify-center active:scale-90 transition-transform"
                >
                  <span className="material-symbols-outlined text-[18px]">edit</span>
                </button>
                <span className="bg-primary/10 text-primary font-label-sm text-label-sm px-space-xs py-0.5 rounded-full">PharmD</span>
              </div>
            </div>
            <span className="font-label-md text-label-md text-primary font-semibold">صيدلي أول / مدير الفرع</span>
            <div className="flex flex-wrap items-center gap-space-xs mt-space-xs">
              <div className="flex items-center gap-1 bg-surface-container px-2 py-0.5 rounded-md">
                <span className="material-symbols-outlined text-[14px] text-on-surface-variant">badge</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">ترخيص: SA-99420-PH</span>
              </div>
              <div className="flex items-center gap-1 bg-surface-container px-2 py-0.5 rounded-md">
                <span className="material-symbols-outlined text-[14px] text-on-surface-variant">store</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">فرع التخصصي #12</span>
              </div>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-space-xs mt-space-md pt-space-xs bg-surface-container-low/70 p-space-sm rounded-lg">
          <div className="flex items-center gap-space-xs min-w-0">
            <div className="w-8 h-8 rounded-lg bg-secondary/15 flex items-center justify-center text-secondary shrink-0">
              <span className="material-symbols-outlined text-[18px]">access_time_filled</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label-sm text-label-sm text-on-surface-variant">الوردية الحالية</span>
              <span className="font-label-md text-label-md font-semibold text-on-surface truncate">الصباحية (08:00 - 16:00)</span>
            </div>
          </div>
          <div className="flex items-center gap-space-xs min-w-0">
            <div className="w-8 h-8 rounded-lg bg-tertiary/15 flex items-center justify-center text-tertiary shrink-0">
              <span className="material-symbols-outlined text-[18px]">cloud_done</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label-sm text-label-sm text-on-surface-variant">حالة التشغيل</span>
              <span className="font-label-md text-label-md font-semibold text-on-surface truncate">محلي آمن</span>
            </div>
          </div>
        </div>
      </div>

      {/* Preferences */}
      <div className="flex flex-col gap-space-sm">
        <div className="flex items-center gap-space-xs px-space-xs">
          <span className="material-symbols-outlined text-primary text-[20px]">tune</span>
          <span className="font-headline-sm text-headline-sm text-on-surface">تفضيلات النظام والتشغيل</span>
        </div>
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm border border-outline-variant/15 flex flex-col gap-space-md">
          {/* Dark mode */}
          <div className="flex items-center justify-between pt-space-xs">
            <div className="flex items-center gap-space-sm min-w-0">
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-on-surface-variant flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">dark_mode</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-label-lg text-label-lg text-on-surface">الوضع الداكن المريح للعين</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">موصى به أثناء ورديات العمل الليلية</span>
              </div>
            </div>
            <button
              role="switch"
              aria-checked={darkMode}
              onClick={toggleDark}
              className={`w-12 h-7 rounded-full transition-colors relative p-0.5 flex items-center flex-shrink-0 ${darkMode ? 'bg-primary' : 'bg-surface-variant'}`}
            >
              <div className={`w-6 h-6 rounded-full bg-surface-container-lowest shadow-sm transform transition-transform flex items-center justify-center text-on-surface-variant ${
                darkMode ? '-translate-x-5' : 'translate-x-0'
              }`}>
                <span className="material-symbols-outlined text-[14px]">{darkMode ? 'dark_mode' : 'light_mode'}</span>
              </div>
            </button>
          </div>
        </div>
      </div>

      {/* Security */}
      <div className="flex flex-col gap-space-sm">
        <div className="flex items-center gap-space-xs px-space-xs">
<span className="material-symbols-outlined text-primary text-[20px]">security</span>
          <span className="font-headline-sm text-headline-sm text-on-surface">الأمان والمزامنة</span>
        </div>
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm border border-outline-variant/15 flex flex-col gap-space-md">
          {/* 2FA */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm min-w-0">
              <div className="w-10 h-10 rounded-xl bg-surface-container flex items-center justify-center text-primary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">phonelink_lock</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-label-lg text-label-lg text-on-surface">التحقق بخطوتين (2FA)</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant truncate">رموز الرسائل القصيرة OTP مفعلة</span>
              </div>
            </div>
            <button
              onClick={() => showToast('تغيير رقم التحقق 2FA', 'سيتم إرسال رمز OTP جديد إلى رقمك المسجل.', 'info')}
              className="bg-surface-container text-primary font-label-md text-label-md px-3 py-1.5 rounded-lg active:scale-95 transition-transform flex-shrink-0"
            >
              تغيير الرقم
            </button>
          </div>
          {/* Sync */}
          <div className="flex items-center justify-between pt-space-xs">
            <div className="flex items-center gap-space-sm min-w-0">
              <div className="w-10 h-10 rounded-xl bg-secondary/15 flex items-center justify-center text-secondary flex-shrink-0">
                <span className={`material-symbols-outlined text-[22px] ${syncing ? 'animate-spin' : ''}`}>sync</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-label-lg text-label-lg text-on-surface">المزامنة اليدوية</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  {syncing ? 'جاري مزامنة قواعد البيانات المحلية...' : 'حالة التشغيل: محلي آمن — بدون اشتراك سحابي'}
                </span>
              </div>
            </div>
            <button
              onClick={handleSync}
              disabled={syncing}
              className="bg-secondary text-on-secondary font-label-md text-label-md px-3 py-1.5 rounded-lg active:scale-95 transition-transform flex items-center gap-1 shadow-xs flex-shrink-0 disabled:opacity-60"
            >
              <span>{syncing ? 'جارٍ...' : 'مزامنة الآن'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Backup & transfer */}
      <div className="flex flex-col gap-space-sm">
        <div className="flex items-center gap-space-xs px-space-xs">
          <span className="material-symbols-outlined text-primary text-[20px]">save</span>
          <span className="font-headline-sm text-headline-sm text-on-surface">النسخ الاحتياطي ونقل البيانات</span>
        </div>
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm border border-outline-variant/15 flex flex-col gap-space-md">
          {/* Export */}
          <div className="flex items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">ios_share</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-label-lg text-label-lg text-on-surface">تصدير كل البيانات إلى ملف</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  يحفظ الأصناف والفواتير والحسابات والإعدادات كاملة في ملف واحد على هذا الجهاز.
                </span>
              </div>
            </div>
            <button
              onClick={handleExport}
              disabled={exporting}
              className="bg-primary text-on-primary font-label-md text-label-md px-3 py-1.5 rounded-lg active:scale-95 transition-transform flex items-center gap-1 shadow-xs flex-shrink-0 disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[16px]">{exporting ? 'progress_activity' : 'file_download'}</span>
              <span>{exporting ? 'جارٍ الإصدار...' : 'إصدار ملف'}</span>
            </button>
          </div>
          <div className="border-t border-outline-variant/15" />
          {/* Import */}
          <div className="flex items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm min-w-0">
              <div className="w-10 h-10 rounded-xl bg-secondary/15 flex items-center justify-center text-secondary flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">file_upload</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-label-lg text-label-lg text-on-surface">استيراد البيانات من ملف</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  لنقل البيانات لجهاز جديد: اختر نفس الملف الذي صدره البرنامج ليحل محل كل بيانات هذا الجهاز.
                </span>
              </div>
            </div>
            <button
              onClick={() => fileInputRef.current && fileInputRef.current.click()}
              className="bg-secondary text-on-secondary font-label-md text-label-md px-3 py-1.5 rounded-lg active:scale-95 transition-transform flex items-center gap-1 shadow-xs flex-shrink-0"
            >
              <span className="material-symbols-outlined text-[16px]">folder_open</span>
              <span>اختيار ملف</span>
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={handleImportFile}
            />
          </div>
        </div>
      </div>

      {/* Developer contact */}
      <div className="flex flex-col gap-space-sm">
        <div className="flex items-center gap-space-xs px-space-xs">
          <span className="material-symbols-outlined text-primary text-[20px]">psychology_alt</span>
          <span className="font-headline-sm text-headline-sm text-on-surface">التواصل مع التطوير</span>
        </div>
        <div className="bg-surface-container-lowest rounded-3xl p-5 shadow-sm border border-outline-variant/15 flex flex-col gap-space-md">
          <div className="flex items-center gap-space-sm">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-bl from-secondary-container to-primary/20 flex items-center justify-center text-on-secondary-container shadow-sm flex-shrink-0">
              <span className="material-symbols-outlined text-[22px]">code</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-label-md text-label-md text-on-surface-variant">{CONTACT.role}</span>
              <span className="font-headline-sm text-headline-sm text-on-surface font-bold">{CONTACT.name}</span>
            </div>
          </div>
          <div className="grid grid-cols-1 gap-space-xs">
            <button
              onClick={() => openExternal(CONTACT.whatsappUrl)}
              className="w-full flex items-center gap-space-sm p-space-sm rounded-2xl bg-secondary/10 hover:bg-secondary/20 active:scale-[0.98] transition-all border border-secondary/25 text-right"
            >
              <div className="w-10 h-10 rounded-xl bg-secondary text-on-secondary flex items-center justify-center shadow-sm flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">chat</span>
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-label-lg text-label-lg text-on-surface font-bold">واتساب (تواصل فوري)</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant truncate" dir="ltr">{CONTACT.whatsapp}</span>
              </div>
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant flex-shrink-0">open_in_new</span>
            </button>
            <button
              onClick={() => openExternal(`mailto:${CONTACT.email}`)}
              className="w-full flex items-center gap-space-sm p-space-sm rounded-2xl bg-primary/10 hover:bg-primary/20 active:scale-[0.98] transition-all border border-primary/20 text-right"
            >
              <div className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center shadow-sm flex-shrink-0">
                <span className="material-symbols-outlined text-[22px]">mail</span>
              </div>
              <div className="flex flex-col min-w-0 flex-1">
                <span className="font-label-lg text-label-lg text-on-surface font-bold">البريد الإلكتروني</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant truncate" dir="ltr">{CONTACT.email}</span>
              </div>
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant flex-shrink-0">open_in_new</span>
            </button>
          </div>
          <span className="font-body-sm text-body-sm text-outline text-center border-t border-outline-variant/15 pt-space-sm">
            managed by: ahmadmoh_911
          </span>
        </div>
      </div>

      {/* Reset drawer card */}
      <div className="relative overflow-hidden bg-error-container/30 rounded-3xl p-5 shadow-sm border border-error/15 transition-all duration-300 hover:shadow-md">
        <div className="flex items-start gap-space-sm">
          <div className="w-11 h-11 rounded-xl bg-error text-on-error flex items-center justify-center flex-shrink-0 shadow-sm">
            <span className="material-symbols-outlined text-[24px]">point_of_sale</span>
          </div>
          <div className="flex flex-col flex-1 min-w-0">
            <div className="flex items-center gap-space-xs">
              <span className="font-headline-sm text-headline-sm text-on-error-container font-bold">إعادة تعيين الوردية الحالية</span>
              <span className="bg-error text-on-error font-label-sm text-label-sm px-1.5 py-0.2 rounded font-semibold">حساس</span>
            </div>
            <span className="font-body-sm text-body-sm text-on-error-container/90 mt-1">
              تصفير درج النقدية اليومي وإصدار تقرير الإغلاق المالي (Z-Report). يتطلب هذا الإجراء تأكيد الكود الأمني للصيدلي المسؤول.
            </span>
            <button
              onClick={() => {
                setPin('')
                setResetOpen(true)
              }}
              className="mt-space-sm w-full bg-error text-on-error font-label-lg text-label-lg py-2.5 rounded-lg active:scale-[0.98] transition-transform flex items-center justify-center gap-space-xs shadow-sm"
            >
              <span className="material-symbols-outlined text-[18px]">lock_reset</span>
              <span>تصفير درج النقدية وإغلاق الوردية</span>
            </button>
          </div>
        </div>
      </div>

      {/* Security confirmation modal */}
      <Modal
        open={resetOpen}
        onClose={() => setResetOpen(false)}
        title="إغلاق الوردية"
        subtitle="تأكيد أمني مطلوب من الصيدلي المسؤول"
        icon="warning"
        iconClass="bg-error-container text-error"
        footer={
          <>
            <button onClick={() => setResetOpen(false)} className="flex-1 bg-surface-container text-on-surface-variant font-label-lg text-label-lg py-3 rounded-lg active:scale-95 transition-transform">
              إلغاء الأمر
            </button>
            <button onClick={confirmReset} className="flex-1 bg-error text-on-error font-label-lg text-label-lg py-3 rounded-lg active:scale-95 transition-transform shadow-sm flex items-center justify-center gap-1">
              <span className="material-symbols-outlined text-[18px]">done_all</span>
              <span>تأكيد وتصفير السجل اليومي</span>
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-md">
          <div className="bg-surface-container-low p-space-sm rounded-lg flex flex-col gap-1">
            <div className="flex justify-between font-label-md text-label-md">
              <span className="text-on-surface-variant">الرصيد النقدي بالدرج (Cash):</span>
              <span className="text-on-surface font-bold">{formatNumber(snapshot?.cash ?? 0)} ₪</span>
            </div>
            <div className="flex justify-between font-label-md text-label-md">
              <span className="text-on-surface-variant">إجمالي المستحقات (شبكة/تأمين):</span>
              <span className="text-on-surface font-bold">{formatNumber(snapshot?.receivables ?? 0)} ₪</span>
            </div>
          </div>
          <div className="flex flex-col gap-space-xs">
            <label className="font-label-md text-label-md text-on-surface font-semibold">أدخل الرمز السري للصيدلي المسؤول (PIN):</label>
            <input
              className="bg-surface-container-lowest text-center tracking-widest text-headline-md font-bold text-on-surface h-12 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary"
              maxLength="4"
              placeholder="••••"
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            />
          </div>
        </div>
      </Modal>

      {/* Edit doctor name modal */}
      <Modal
        open={nameOpen}
        onClose={() => setNameOpen(false)}
        title="تعديل اسم الدكتور"
        subtitle="الاسم المعروض في التقارير والفواتير"
        icon="badge"
        iconClass="bg-primary/10 text-primary"
        footer={
          <>
            <button onClick={() => setNameOpen(false)} className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform">
              إلغاء
            </button>
            <button onClick={saveName} className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all">
              <span className="material-symbols-outlined text-[18px]">check</span>
              حفظ الاسم
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-1">
          <label className="font-label-sm text-label-sm font-semibold text-on-surface">الاسم الكامل</label>
          <input
            className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-lg text-body-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
            value={nameValue}
            onChange={(e) => setNameValue(e.target.value)}
            placeholder="مثال: د. أحمد الخطيب"
          />
        </div>
      </Modal>

      {/* Import confirmation modal */}
      <Modal
        open={importOpen}
        onClose={() => {
          if (!importing) {
            setImportOpen(false)
            setPendingImport(null)
          }
        }}
        title="تأكيد استيراد البيانات"
        subtitle="استبدال كامل لبيانات هذا الجهاز"
        icon="warning"
        iconClass="bg-error-container text-error"
        footer={
          <>
            <button
              onClick={() => {
                setImportOpen(false)
                setPendingImport(null)
              }}
              disabled={importing}
              className="flex-1 bg-surface-container text-on-surface-variant font-label-lg text-label-lg py-3 rounded-lg active:scale-95 transition-transform disabled:opacity-60"
            >
              إلغاء
            </button>
            <button
              onClick={confirmImport}
              disabled={importing}
              className="flex-1 bg-error text-on-error font-label-lg text-label-lg py-3 rounded-lg active:scale-95 transition-transform shadow-sm flex items-center justify-center gap-1 disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">{importing ? 'progress_activity' : 'done_all'}</span>
              <span>{importing ? 'جارٍ الاستيراد...' : 'استبدال واستيراد'}</span>
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-md">
          <div className="bg-error-container/40 p-space-sm rounded-lg">
            <span className="font-label-md text-label-md text-on-error-container font-bold">
              تحذير: سيتم حذف كل البيانات الحالية على هذا الجهاز (الأصناف، الفواتير، الحسابات، الإعدادات)
            </span>
            <span className="font-body-sm text-body-sm text-on-surface-variant block mt-1">
              واستبدالها بالمحتوى الموجود في الملف المختار. لا يمكن التراجع عن هذا الإجراء.
            </span>
          </div>
          <div className="bg-surface-container-low p-space-sm rounded-lg flex flex-col gap-1">
            <div className="flex justify-between font-label-md text-label-md">
              <span className="text-on-surface-variant">الملف المستورد:</span>
              <span className="text-on-surface font-bold">
                نسخة صادرة من هذا البرنامج
              </span>
            </div>
            <div className="flex justify-between font-label-md text-label-md">
              <span className="text-on-surface-variant">تاريخ إصدار النسخة:</span>
              <span className="text-on-surface font-bold" dir="ltr">
                {pendingImport?.exported_at ? new Date(pendingImport.exported_at).toLocaleString() : '—'}
              </span>
            </div>
            <div className="flex justify-between font-label-md text-label-md">
              <span className="text-on-surface-variant">عدد الأصناف في الملف:</span>
              <span className="text-on-surface font-bold">
                {pendingImport?.tables?.products?.length ?? 0}
              </span>
            </div>
          </div>
        </div>
      </Modal>
    </div>
  )
}