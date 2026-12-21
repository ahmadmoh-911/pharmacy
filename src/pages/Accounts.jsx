import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { buildReport, exportReport, kpi, table } from '../lib/exportReport'
import { formatLongDate, formatMoney, formatNumber, formatShortDate } from '../lib/format'

const CATEGORY_STYLES = {
  supplier: {
    icon: 'domain',
    iconClass: 'bg-surface-container-high text-primary',
  },
  insurance: {
    icon: 'health_and_safety',
    iconClass: 'bg-secondary-container/40 text-secondary',
  },
  customer: {
    icon: 'medical_services',
    iconClass: 'bg-tertiary-container/30 text-tertiary',
  },
}

function statusBadge(account) {
  switch (account.status) {
    case 'due':
      return {
        label: 'مستحق قريباً',
        cls: 'bg-error-container text-on-error-container',
        icon: 'alarm',
      }
    case 'partial':
      return {
        label: 'مدفوع جزئياً',
        cls: 'bg-tertiary-fixed text-on-tertiary-fixed-variant',
        icon: 'pie_chart',
      }
    case 'approved':
      return {
        label: 'مطالبات معتمدة',
        cls: 'bg-secondary-container text-on-secondary-container',
        icon: 'verified',
      }
    case 'cleared':
      return {
        label: 'مسدد بالكامل',
        cls: 'bg-surface-container text-on-surface-variant',
        icon: 'check_circle',
      }
    default:
      return {
        label: account.detail || 'نشط',
        cls: 'bg-surface-container text-on-surface-variant',
        icon: 'receipt_long',
      }
  }
}

export default function Accounts() {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [voucherTarget, setVoucherTarget] = useState(null)
  const [statement, setStatement] = useState(null)

  const [form, setForm] = useState({
    amount: '',
    method: 'نقدي',
    note: '',
  })

  const { showToast } = useToast()
  const { fullName } = useCurrentUser()
  const snapshot = useLiveQuery(() => db.computeFinancialSnapshot(), [], null)
  const accounts = useLiveQuery(() => db.accounts.toArray(), [], []) || []

  const vouchers =
    useLiveQuery(() => db.vouchers.orderBy('created_at').reverse().toArray(), [], []) || []

  const filtered = accounts.filter((a) => {
    const matchesFilter = filter === 'all' || a.category === filter
    const q = query.trim().toLowerCase()

    const matchesQuery =
      !q ||
      a.name.toLowerCase().includes(q) ||
      (a.code || '').toLowerCase().includes(q) ||
      (a.sublabel || '').toLowerCase().includes(q)

    return matchesFilter && matchesQuery
  })

  const openVoucher = (account, type) => {
    setVoucherTarget({
      account,
      type,
    })

    setForm({
      amount: String(account.balance || 0),
      method: 'نقدي',
      note: '',
    })
  }

  const submitVoucher = async (e) => {
    e.preventDefault()

    if (!voucherTarget) {
      return
    }

    const amount = Number(form.amount)

    if (!amount || amount <= 0) {
      showToast('قيمة غير صالحة', 'أدخل مبلغاً صحيحاً أكبر من صفر.', 'warning')
      return
    }

    if (amount > Number(voucherTarget.account.balance || 0)) {
      showToast(
        'المبلغ يتجاوز الرصيد',
        `الرصيد الحالي للحساب ${formatNumber(voucherTarget.account.balance)} ₪.`,
        'warning',
      )
      return
    }

    try {
      const voucher = await db.recordVoucher({
        account_id: voucherTarget.account.id,
        type: voucherTarget.type,
        amount,
        method: form.method,
        note: form.note,
      })

      setVoucherTarget(null)

      showToast(
        voucherTarget.type === 'payment' ? 'تم تسجيل سند الصرف' : 'تم تسجيل سند القبض',
        `سند ${voucherTarget.type === 'payment' ? 'صرف #PV' : 'قبض #RC'} بمبلغ ${formatNumber(amount)} ₪ (${form.method}).`,
      )
    } catch (err) {
      showToast('تعذر التسجيل', err.message, 'error')
    }
  }

  const exportStatement = async () => {
    const accountsById = Object.fromEntries(accounts.map((a) => [a.id, a]))
    const title = 'كشف الحسابات والذمم المالية'
    const subtitle = `${fullName} • ${formatLongDate(new Date().toISOString())}`

    const blocks = [
      `<div class="grid">
        ${kpi('الرصيد النقدي المتوفر', formatMoney(snapshot?.cash ?? 0))}
        ${kpi('إجمالي المستحقات', formatMoney(snapshot?.receivables ?? 0))}
        ${kpi('عدد الحسابات', String(accounts.length))}
        ${kpi('عدد السندات المسجلة', String(vouchers.length))}
      </div>`,
      '<div class="sec">الحسابات والموردون</div>',
      table(
        ['الحساب', 'التصنيف', 'الرصيد ₪', 'الحالة'],
        accounts.map((a) => [a.name, a.category, formatNumber(a.balance), statusBadge(a).label]),
      ),
      '<div class="sec">آخر السندات (قبض / صرف)</div>',
      table(
        ['النوع', 'الحساب', 'المبلغ ₪', 'الطريقة', 'التاريخ'],
        vouchers.slice(0, 30).map((v) => {
          return [
            v.type === 'receipt' ? 'سند قبض' : 'سند صرف',
            accountsById[v.account_id]?.name || '—',
            formatNumber(v.amount),
            v.method || '—',
            formatShortDate(v.created_at),
          ]
        }),
      ),
    ]

    showToast('تصدير كشف الحسابات', 'جاري تجهيز الملف الفعلي بالأرقام...', 'info')

    try {
      await exportReport(
        `accounts-statement-${Date.now()}.html`,
        buildReport({
          title,
          subtitle,
          blocks,
        }),
      )

      showToast('تم التصدير', 'تم فتح شاشة المشاركة — اختر التطبيق لحفظ التقرير أو فتحه.')
    } catch (err) {
      showToast('تعذر التصدير', err.message, 'error')
    }
  }

  return (
    <div className="flex flex-col gap-space-md p-space-md">
      <section className="flex items-center justify-between">
        <div className="flex items-center gap-space-xs">
          <span className="w-1.5 h-4 bg-primary rounded-full" />
          <h1 className="font-headline-sm text-headline-sm text-on-surface">المركز المالي للفرع</h1>
        </div>
        <span className="font-label-sm text-label-sm text-primary font-medium flex items-center gap-0.5 bg-primary/10 px-2 py-1 rounded-full shrink-0">
          <span className="material-symbols-outlined text-[14px]">update</span>تحديث فوري
        </span>
      </section>
      <div className="grid grid-cols-1 gap-space-sm">
        {snapshot ? (
          <div className="relative overflow-hidden bg-primary text-on-primary rounded-xl p-space-md shadow-md">
            <div className="absolute -left-6 -bottom-6 w-28 h-28 bg-white/10 rounded-full blur-xl pointer-events-none" />
            <div className="flex items-start justify-between relative z-10">
              <div className="flex flex-col gap-1">
                <span className="font-label-md text-label-md text-on-primary opacity-90">
                  الرصيد النقدي المتوفر (الخزينة والبنك)
                </span>
                <div className="flex items-baseline gap-1.5 mt-0.5">
                  <span className="font-headline-lg-mobile text-headline-lg-mobile font-bold tracking-tight">
                    {formatNumber(snapshot.cash)}
                  </span>
                  <span className="font-label-sm text-label-sm text-on-primary">₪</span>
                </div>
              </div>
              <div className="w-11 h-11 rounded-xl bg-surface-container-lowest/15 flex items-center justify-center backdrop-blur-sm text-on-primary shadow-sm">
                <span className="material-symbols-outlined text-2xl">account_balance_wallet</span>
              </div>
            </div>
            <div className="mt-space-md pt-space-xs flex items-center justify-between border-0 bg-black/10 px-3 py-1.5 rounded-lg">
              <div className="flex items-center gap-1.5 text-on-primary">
                <span className="material-symbols-outlined text-sm text-on-primary">
                  trending_up
                </span>
                <span className="font-label-sm text-label-sm">+8.4% تدفقات نقدية هذا الشهر</span>
              </div>
              <span className="font-label-sm text-label-sm bg-on-primary/20 text-on-primary px-2 py-0.5 rounded-full font-semibold">
                {snapshot.cash > 0 ? 'سيولة ممتازة' : 'سيولة محدودة'}
              </span>
            </div>
          </div>
        ) : (
          <div className="h-32 bg-primary/80 rounded-xl animate-pulse flex items-center justify-center text-on-primary/70 text-headline-sm">
            جاري احتساب المركز المالي...
          </div>
        )}
        <div className="grid grid-cols-2 gap-space-sm">
          <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-1 h-full bg-secondary" />
            <div className="flex items-center justify-between">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                مستحقات لنا
              </span>
              <div className="w-7 h-7 rounded-lg bg-secondary-container/40 flex items-center justify-center text-secondary">
                <span className="material-symbols-outlined text-[18px]">call_received</span>
              </div>
            </div>
            <div className="mt-space-sm">
              <div className="flex items-baseline gap-1">
                <span className="font-headline-sm text-headline-sm font-bold text-on-surface">
                  {formatNumber(snapshot?.receivables ?? 0)}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">₪</span>
              </div>
              <span className="font-label-sm text-label-sm text-secondary block mt-0.5">
                تأمين وعملاء
              </span>
            </div>
          </div>
          <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm flex flex-col justify-between relative overflow-hidden">
            <div className="absolute top-0 right-0 w-1 h-full bg-error" />
            <div className="flex items-center justify-between">
              <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                التزامات للموردين
              </span>
              <div className="w-7 h-7 rounded-lg bg-error-container/60 flex items-center justify-center text-error">
                <span className="material-symbols-outlined text-[18px]">call_made</span>
              </div>
            </div>
            <div className="mt-space-sm">
              <div className="flex items-baseline gap-1">
                <span className="font-headline-sm text-headline-sm font-bold text-on-surface">
                  {formatNumber(snapshot?.payables ?? 0)}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">₪</span>
              </div>
              <span className="font-label-sm text-label-sm text-error block mt-0.5">
                مستودعات وشركات
              </span>
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-col gap-space-xs">
        <span className="font-label-sm text-label-sm text-on-surface-variant px-1 font-medium">
          إجراءات الحسابات السريعة
        </span>
        <div className="grid grid-cols-3 gap-space-xs">
          <button
            onClick={() => {
              const account = accounts.find((a) => a.debt_type === 'payable')

              if (account) {
                openVoucher(account, 'payment')
              } else {
                showToast('لا توجد حسابات', 'أضف حساب مورد أولاً.', 'info')
              }
            }}
            className="flex flex-col items-center justify-center p-2.5 rounded-xl bg-surface-container-lowest text-on-surface shadow-sm active:scale-95 transition-all text-center gap-1.5"
          >
            <div className="w-10 h-10 rounded-full bg-error-container/40 flex items-center justify-center text-error">
              <span className="material-symbols-outlined text-[20px]">upload</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold leading-tight">
              سند صرف مورد
            </span>
          </button>
          <button
            onClick={() => {
              const account = accounts.find((a) => a.debt_type === 'receivable')

              if (account) {
                openVoucher(account, 'receipt')
              } else {
                showToast('لا توجد حسابات', 'أضف حساب مستحق لنا أولاً.', 'info')
              }
            }}
            className="flex flex-col items-center justify-center p-2.5 rounded-xl bg-surface-container-lowest text-on-surface shadow-sm active:scale-95 transition-all text-center gap-1.5"
          >
            <div className="w-10 h-10 rounded-full bg-secondary-container/40 flex items-center justify-center text-secondary">
              <span className="material-symbols-outlined text-[20px]">download</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold leading-tight">
              سند قبض مالي
            </span>
          </button>
          <button
            onClick={exportStatement}
            className="flex flex-col items-center justify-center p-2.5 rounded-xl bg-surface-container-lowest text-on-surface shadow-sm active:scale-95 transition-all text-center gap-1.5"
          >
            <div className="w-10 h-10 rounded-full bg-tertiary-container/30 flex items-center justify-center text-tertiary">
              <span className="material-symbols-outlined text-[20px]">picture_as_pdf</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold leading-tight">
              تصدير PDF
            </span>
          </button>
        </div>
      </div>
      <div className="flex flex-col gap-space-sm mt-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-space-xs">
            <span className="w-1.5 h-4 bg-tertiary rounded-full" />
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              كشوفات الذمم المالية
            </h2>
          </div>
          <span className="font-label-sm text-label-sm text-on-surface-variant bg-surface-container px-2 py-0.5 rounded-full">
            {filtered.length} حسابات معروضة
          </span>
        </div>
        <div className="flex items-center p-1 bg-surface-container rounded-xl gap-1 overflow-x-auto scrollbar-hide">
          {[
            {
              key: 'all',
              label: 'الكل',
            },
            {
              key: 'supplier',
              label: 'حسابات الموردين',
            },
            {
              key: 'customer',
              label: 'حسابات العملاء',
            },
            {
              key: 'insurance',
              label: 'مطالبات التأمين',
            },
          ].map((tab) => (
            <button
              onClick={() => setFilter(tab.key)}
              className={`flex-1 shrink-0 py-1.5 px-2 text-center rounded-lg font-label-sm text-label-sm font-semibold transition-all ${filter === tab.key ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
              key={tab.key}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="relative w-full">
          <div className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]">search</span>
          </div>
          <input
            className="w-full h-11 bg-surface-container-lowest text-on-surface pr-10 pl-4 rounded-xl text-body-sm font-body-sm shadow-sm outline-none placeholder:text-outline focus:bg-surface-container-low transition-colors"
            placeholder="البحث برقم الحساب، اسم المورد أو الجهة..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="flex flex-col gap-space-sm">
          {filtered.length === 0 && (
            <div
              className="hidden flex-col items-center justify-center py-10 bg-surface-container-lowest rounded-xl shadow-sm text-center px-4"
              style={{
                display: 'flex',
              }}
            >
              <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
                <span className="material-symbols-outlined text-3xl">search_off</span>
              </div>
              <p className="font-label-lg text-label-lg font-bold text-on-surface">
                لا توجد حسابات مطابقة للبحث
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                يرجى تعديل مصطلح البحث أو إزالة التصفية.
              </p>
            </div>
          )}
          {filtered.map((account) => {
            const style = CATEGORY_STYLES[account.category] || CATEGORY_STYLES.supplier
            const badge = statusBadge(account)
            const isPayable = account.debt_type === 'payable'

            return (
              <div
                className="flex flex-col p-space-md rounded-xl bg-surface-container-lowest shadow-sm transition-all hover:shadow-md"
                key={account.id}
              >
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-space-sm">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center text-primary font-bold ${style.iconClass}`}
                    >
                      <span className="material-symbols-outlined text-[22px]">{style.icon}</span>
                    </div>
                    <div className="flex flex-col">
                      <span className="font-label-lg text-label-lg text-on-surface font-semibold">
                        {account.name}
                      </span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">
                        {account.sublabel} • كود #{account.code}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`font-label-sm text-label-sm font-semibold px-2.5 py-1 rounded-full flex items-center gap-1 shrink-0 ${badge.cls}`}
                  >
                    <span className="material-symbols-outlined text-[14px]">{badge.icon}</span>
                    {badge.label}
                  </span>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between bg-surface-container-low/50 p-2.5 rounded-lg">
                  <div className="flex flex-col">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      {account.last_payment
                        ? 'الدفعة السابقة سُددت'
                        : account.due_date
                          ? 'تاريخ الاستحقاق'
                          : 'التفاصيل'}
                    </span>
                    <span className="font-label-md text-label-md text-on-surface font-medium">
                      {account.last_payment
                        ? `${formatNumber(account.last_payment)} ₪`
                        : account.due_date
                          ? formatShortDate(account.due_date)
                          : account.detail || '—'}
                    </span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span
                      className={`font-label-sm text-label-sm ${isPayable ? 'text-error' : 'text-secondary'}`}
                    >
                      {isPayable ? 'رصيد دائن (لنا ملزم بالدفع)' : 'مستحق القبض'}
                    </span>
                    <div className="flex items-baseline gap-1">
                      <span
                        className={`font-headline-sm text-headline-sm font-bold ${isPayable ? 'text-error' : 'text-secondary'}`}
                      >
                        {formatNumber(account.balance)}
                      </span>
                      <span className="font-label-sm text-label-sm text-on-surface-variant">₪</span>
                    </div>
                  </div>
                </div>
                <div className="mt-space-sm flex items-center gap-2">
                  <button
                    onClick={() => openVoucher(account, isPayable ? 'payment' : 'receipt')}
                    className={`flex-1 h-9 rounded-lg font-label-sm text-label-sm font-medium flex items-center justify-center gap-1 shadow-sm active:scale-[0.98] transition-transform ${isPayable ? 'bg-primary text-on-primary' : 'bg-secondary text-on-secondary'}`}
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      {isPayable ? 'payments' : 'add_card'}
                    </span>
                    {isPayable
                      ? account.last_payment
                        ? 'استكمال السداد'
                        : 'صرف دفعة'
                      : 'تحصيل / تسجيل استلام'}
                  </button>
                  <button
                    onClick={() => setStatement(account)}
                    className="px-3 h-9 rounded-lg bg-surface-container text-on-surface font-label-sm text-label-sm font-medium flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                  >
                    <span className="material-symbols-outlined text-[16px]">receipt</span>كشف الحساب
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      </div>
      <div className="flex flex-col gap-space-sm mt-1">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-space-xs">
            <span className="w-1.5 h-4 bg-secondary rounded-full" />
            <h2 className="font-headline-sm text-headline-sm text-on-surface">
              آخر السندات المالية المقيدة
            </h2>
          </div>
          <button
            onClick={() =>
              showToast('أرشيف السندات', `إجمالي السندات المسجلة: ${vouchers.length} سند.`, 'info')
            }
            className="font-label-sm text-label-sm text-primary font-semibold hover:underline flex items-center gap-0.5"
          >
            عرض الأرشيف<span className="material-symbols-outlined text-[14px]">chevron_left</span>
          </button>
        </div>
        <div className="flex flex-col gap-space-xs">
          {vouchers.length === 0 && (
            <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-md text-center">
              <p className="font-label-md text-label-md text-on-surface-variant">
                لا توجد سندات مسجلة بعد.
              </p>
            </div>
          )}
          {vouchers.slice(0, 4).map((voucher) => (
            <div
              className="flex items-center justify-between p-3 rounded-xl bg-surface-container-lowest shadow-sm hover:bg-surface-container-low transition-colors"
              key={voucher.id}
            >
              <div className="flex items-center gap-space-sm min-w-0">
                <div
                  className={`w-9 h-9 rounded-lg flex items-center justify-center ${voucher.type === 'receipt' ? 'bg-secondary-container/40 text-secondary' : 'bg-error-container/40 text-error'}`}
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {voucher.type === 'receipt' ? 'download_done' : 'outbox'}
                  </span>
                </div>
                <div className="flex flex-col min-w-0">
                  <div className="flex items-center gap-1.5">
                    <span className="font-label-md text-label-md font-semibold text-on-surface">
                      سند {voucher.type === 'receipt' ? 'قبض' : 'صرف'} #
                      {voucher.id.slice(0, 4).toUpperCase()}
                    </span>
                    <span className="font-label-sm text-label-sm bg-surface-container px-1.5 py-0.5 rounded text-on-surface-variant">
                      {voucher.method}
                    </span>
                  </div>
                  <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                    {voucher.note} • {formatShortDate(voucher.created_at)}
                  </span>
                </div>
              </div>
              <div className="flex flex-col items-end shrink-0">
                <span
                  className={`font-label-md text-label-md font-bold ${voucher.type === 'receipt' ? 'text-secondary' : 'text-error'}`}
                >
                  {voucher.type === 'receipt' ? '+' : '−'}
                  {formatNumber(voucher.amount)} ₪
                </span>
                <span className="font-label-sm text-label-sm text-outline">
                  {voucher.type === 'receipt' ? 'تم الترحيل' : 'معتمد محاسبياً'}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
      <Modal
        open={!!voucherTarget}
        onClose={() => setVoucherTarget(null)}
        title={voucherTarget?.type === 'payment' ? 'إنشاء سند صرف' : 'إنشاء سند قبض'}
        subtitle={
          voucherTarget
            ? `${voucherTarget.account.name} • رصيده ${formatNumber(voucherTarget.account.balance)} ₪`
            : ''
        }
        icon={voucherTarget?.type === 'payment' ? 'upload' : 'download'}
        iconClass={
          voucherTarget?.type === 'payment'
            ? 'bg-error-container/40 text-error'
            : 'bg-secondary-container/40 text-secondary'
        }
        footer={
          <>
            <button
              onClick={() => setVoucherTarget(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={submitVoucher}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>تسجيل وتقييد السند
            </button>
          </>
        }
      >
        <form onSubmit={submitVoucher} className="flex flex-col gap-space-sm">
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              المبلغ (₪) *
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-lg text-body-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
              type="number"
              min="0"
              step="0.01"
              value={form.amount}
              onChange={(e) =>
                setForm({
                  ...form,
                  amount: e.target.value,
                })
              }
            />
          </div>
          <div className="grid grid-cols-3 gap-space-xs">
            {['نقدي', 'شبكة مدى', 'تحويل بنكي'].map((method) => (
              <button
                type="button"
                onClick={() =>
                  setForm({
                    ...form,
                    method,
                  })
                }
                className={`h-10 rounded-lg font-label-sm text-label-sm transition-all ${form.method === method ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-low text-on-surface-variant'}`}
                key={method}
              >
                {method}
              </button>
            ))}
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              البيان / ملاحظة
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder={
                voucherTarget?.type === 'payment'
                  ? 'مثال: سداد فاتورة توريد 24/08'
                  : 'مثال: تحصيل مطالبة تأمين'
              }
              value={form.note}
              onChange={(e) =>
                setForm({
                  ...form,
                  note: e.target.value,
                })
              }
            />
          </div>
        </form>
      </Modal>
      <Modal
        open={!!statement}
        onClose={() => setStatement(null)}
        title={statement ? `كشف حساب ${statement.name}` : ''}
        subtitle={statement ? `كود #${statement.code} • ${statement.sublabel}` : ''}
        icon="receipt_long"
        iconClass="bg-tertiary-container/30 text-tertiary"
        footer={
          <>
            <button
              onClick={() => setStatement(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إغلاق
            </button>
            <button
              onClick={exportStatement}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>تصدير كشف
              الحساب
            </button>
          </>
        }
      >
        {statement && (
          <div className="flex flex-col gap-space-sm">
            <div className="grid grid-cols-2 gap-space-xs">
              <div className="p-space-sm rounded-xl bg-surface-container-low flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  الرصيد القائم
                </span>
                <span className="font-label-lg text-label-lg font-bold text-on-surface mt-1">
                  {formatNumber(statement.balance)} ₪
                </span>
              </div>
              <div className="p-space-sm rounded-xl bg-surface-container-low flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {statement.debt_type === 'payable' ? 'آخر دفعة' : 'آخر مبلغ مستلم'}
                </span>
                <span className="font-label-lg text-label-lg font-bold text-on-surface mt-1">
                  {statement.last_payment ? `${formatNumber(statement.last_payment)} ₪` : '—'}
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-space-xs">
              <span className="font-label-lg text-label-lg font-bold text-on-surface">
                سجل الحركات
              </span>
              {vouchers.filter((v) => v.account_id === statement.id).length === 0 ? (
                <p className="font-body-sm text-body-sm text-on-surface-variant bg-surface-container-low rounded-lg p-space-sm">
                  لا توجد حركات مسجلة على هذا الحساب بعد — الحركات الجديدة ستظهر هنا فور تقييدها.
                </p>
              ) : (
                vouchers
                  .filter((v) => v.account_id === statement.id)
                  .map((v) => (
                    <div
                      className="flex items-center justify-between p-2.5 rounded-lg bg-surface-container-low"
                      key={v.id}
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-md text-label-md font-bold text-on-surface">
                          {v.type === 'receipt' ? 'سند قبض' : 'سند صرف'} — {v.method}
                        </span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                          {v.note}
                        </span>
                      </div>
                      <span
                        className={`font-label-md text-label-md font-bold ${v.type === 'receipt' ? 'text-secondary' : 'text-error'}`}
                      >
                        {v.type === 'receipt' ? '+' : '−'}
                        {formatNumber(v.amount)} ₪
                      </span>
                    </div>
                  ))
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  )
}
