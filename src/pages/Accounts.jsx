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
        label: 'موافق عليها',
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
      return null
  }
}

const CATEGORY_LABELS = { supplier: 'مورد', customer: 'عميل', insurance: 'تأمين' }

const describeAccount = (account) =>
  [account.sublabel || CATEGORY_LABELS[account.category], account.code && `كود ${account.code}`]
    .filter(Boolean)
    .join(' · ')

export default function Accounts() {
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [voucherTarget, setVoucherTarget] = useState(null)
  const [statement, setStatement] = useState(null)
  const [allVouchers, setAllVouchers] = useState(false)

  const [form, setForm] = useState({
    amount: '',
    method: 'نقدي',
    note: '',
  })

  const { showToast } = useToast()
  const { fullName } = useCurrentUser()
  const snapshot = useLiveQuery(() => db.computeFinancialSnapshot(), [], null)
  const loadedAccounts = useLiveQuery(() => db.accounts.toArray())
  const accounts = loadedAccounts || []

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

  const voucherAccounts = (type) =>
    accounts.filter(
      (a) =>
        a.debt_type === (type === 'payment' ? 'payable' : 'receivable') && Number(a.balance) > 0,
    )

  const startVoucher = (type) => {
    const [first] = voucherAccounts(type)

    if (first) {
      openVoucher(first, type)
    } else if (type === 'payment') {
      showToast('لا يوجد مبلغ للدفع', 'لا يوجد مورد له مبلغ مطلوب منك الآن.', 'info')
    } else {
      showToast('لا يوجد مبلغ للقبض', 'لا يوجد حساب عليه مبلغ لك الآن.', 'info')
    }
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
        voucherTarget.type === 'payment' ? 'تم تسجيل الدفعة' : 'تم تسجيل القبض',
        `${voucherTarget.type === 'payment' ? 'دفعت' : 'قبضت'} ${formatNumber(amount)} ₪ (${form.method}).`,
      )
    } catch (err) {
      showToast('تعذر التسجيل', err.message, 'error')
    }
  }

  const exportStatement = async () => {
    const accountsById = Object.fromEntries(accounts.map((a) => [a.id, a]))
    const title = 'كشف الحسابات'
    const subtitle = `${fullName ? `${fullName} • ` : ''}${formatLongDate(new Date().toISOString())}`

    const blocks = [
      `<div class="grid">
        ${kpi('الرصيد النقدي المتوفر', formatMoney(snapshot?.cash ?? 0))}
        ${kpi('إجمالي المستحقات', formatMoney(snapshot?.receivables ?? 0))}
        ${kpi('عدد الحسابات', String(accounts.length))}
        ${kpi('عدد الدفعات المسجلة', String(vouchers.length))}
      </div>`,
      '<div class="sec">الحسابات والموردون</div>',
      table(
        ['الحساب', 'التصنيف', 'الرصيد ₪', 'الحالة'],
        accounts.map((a) => [a.name, a.category, formatNumber(a.balance), statusBadge(a).label]),
      ),
      '<div class="sec">آخر الدفعات</div>',
      table(
        ['النوع', 'الحساب', 'المبلغ ₪', 'الطريقة', 'التاريخ'],
        vouchers.slice(0, 30).map((v) => {
          return [
            v.type === 'receipt' ? 'قبض' : 'دفعة',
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
      <h1 className="hidden lg:block text-headline-md text-on-surface">الحسابات</h1>
      <section className="grid grid-cols-2 lg:grid-cols-3 gap-space-sm">
        <div className="col-span-2 lg:col-span-1 bg-primary text-on-primary rounded-2xl p-space-md shadow-sm">
          <p className="text-body-md opacity-90">النقد الموجود</p>
          <p className="text-[30px] leading-[44px] font-bold">
            {snapshot ? `${formatNumber(snapshot.cash)} ₪` : '...'}
          </p>
        </div>
        <div className="bg-surface-container-lowest p-space-md rounded-2xl shadow-sm">
          <p className="text-body-md text-on-surface-variant">لنا عند الناس</p>
          <p className="text-headline-md font-bold text-secondary">
            {formatNumber(snapshot?.receivables ?? 0)} ₪
          </p>
        </div>
        <div className="bg-surface-container-lowest p-space-md rounded-2xl shadow-sm">
          <p className="text-body-md text-on-surface-variant">علينا للموردين</p>
          <p className="text-headline-md font-bold text-error">
            {formatNumber(snapshot?.payables ?? 0)} ₪
          </p>
        </div>
      </section>
      <div className="grid grid-cols-3 gap-space-xs">
        {[
          { label: 'دفع لمورد', icon: 'upload', onClick: () => startVoucher('payment') },
          { label: 'قبض مبلغ', icon: 'download', onClick: () => startVoucher('receipt') },
          { label: 'تصدير كشف', icon: 'description', onClick: exportStatement },
        ].map((action) => (
          <button
            onClick={action.onClick}
            className="min-h-[5rem] p-space-xs rounded-xl bg-surface-container-lowest text-on-surface shadow-sm flex flex-col items-center justify-center gap-1 text-center active:scale-95 transition-transform"
            key={action.label}
          >
            <span className="w-10 h-10 rounded-full bg-primary/10 text-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">{action.icon}</span>
            </span>
            <span className="text-label-md">{action.label}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-col gap-space-sm mt-1">
        <h2 className="text-headline-sm font-bold text-on-surface">حسابات الأشخاص والشركات</h2>
        <div className="flex items-center p-1 bg-surface-container rounded-xl gap-1 overflow-x-auto scrollbar-hide">
          {[
            {
              key: 'all',
              label: 'الكل',
            },
            {
              key: 'supplier',
              label: 'الموردون',
            },
            {
              key: 'customer',
              label: 'العملاء',
            },
            {
              key: 'insurance',
              label: 'التأمين',
            },
          ].map((tab) => (
            <button
              onClick={() => setFilter(tab.key)}
              className={`flex-1 shrink-0 min-h-[2.5rem] px-2 text-center rounded-lg text-label-lg transition-all ${filter === tab.key ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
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
            className="w-full h-12 pr-11 pl-4 rounded-xl bg-surface-container-lowest text-body-lg text-on-surface"
            placeholder="ابحث بالاسم"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-sm">
          {loadedAccounts && filtered.length === 0 && (
            <div className="flex flex-col items-center justify-center py-10 bg-surface-container-lowest rounded-xl shadow-sm text-center px-4 lg:col-span-2">
              <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
                <span className="material-symbols-outlined text-3xl">search_off</span>
              </div>
              <p className="font-label-lg text-label-lg font-bold text-on-surface">
                {accounts.length === 0 ? 'لا توجد حسابات بعد' : 'لا توجد حسابات مطابقة'}
              </p>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                {accounts.length === 0
                  ? 'أضف أول مورد من شاشة الموردين وسيظهر حسابه هنا.'
                  : 'جرّب اسماً آخر أو اختر «الكل».'}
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
                <div className="flex items-start justify-between gap-space-sm">
                  <div className="flex items-start gap-space-sm min-w-0">
                    <div
                      className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${style.iconClass}`}
                    >
                      <span className="material-symbols-outlined text-[22px]">{style.icon}</span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="text-body-lg font-semibold text-on-surface break-words">
                        {account.name}
                      </span>
                      <span className="text-body-sm text-on-surface-variant break-words">
                        {describeAccount(account)}
                      </span>
                    </div>
                  </div>
                  {badge && (
                    <span
                      className={`text-label-md px-2.5 py-1 rounded-full flex items-center gap-1 shrink-0 ${badge.cls}`}
                    >
                      <span className="material-symbols-outlined text-[16px]">{badge.icon}</span>
                      {badge.label}
                    </span>
                  )}
                </div>
                <div className="mt-space-sm flex items-end justify-between gap-space-sm bg-surface-container-low p-space-sm rounded-lg">
                  <div className="flex flex-col">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      {account.last_payment
                        ? 'آخر دفعة'
                        : account.due_date
                          ? 'تاريخ الاستحقاق'
                          : account.detail && 'ملاحظة'}
                    </span>
                    <span className="font-label-md text-label-md text-on-surface font-medium">
                      {account.last_payment
                        ? `${formatNumber(account.last_payment)} ₪`
                        : account.due_date
                          ? formatShortDate(account.due_date)
                          : account.detail}
                    </span>
                  </div>
                  <div className="flex flex-col items-end">
                    <span
                      className={`font-label-sm text-label-sm ${isPayable ? 'text-error' : 'text-secondary'}`}
                    >
                      {isPayable ? 'علينا' : 'لنا'}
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
                <div className="mt-space-sm grid grid-cols-2 gap-space-xs">
                  <button
                    onClick={() => openVoucher(account, isPayable ? 'payment' : 'receipt')}
                    disabled={!(account.balance > 0)}
                    className="min-h-[2.75rem] px-2 rounded-lg text-label-lg flex items-center justify-center gap-1.5 bg-primary text-on-primary active:scale-[0.98] transition-transform disabled:bg-surface-container disabled:text-on-surface-variant"
                  >
                    <span className="material-symbols-outlined text-[16px]">
                      {isPayable ? 'payments' : 'add_card'}
                    </span>
                    {isPayable ? 'تسجيل دفعة' : 'قبض مبلغ'}
                  </button>
                  <button
                    onClick={() => setStatement(account)}
                    className="min-h-[2.75rem] px-2 rounded-lg bg-surface-container text-on-surface text-label-lg flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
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
          <h2 className="text-headline-sm font-bold text-on-surface">آخر الدفعات</h2>
          {vouchers.length > 4 && (
            <button
              onClick={() => setAllVouchers((v) => !v)}
              className="h-10 px-space-xs text-label-lg text-primary shrink-0"
            >
              {allVouchers ? 'عرض الأحدث فقط' : `عرض الكل (${vouchers.length})`}
            </button>
          )}
        </div>
        <div className="flex flex-col gap-space-xs">
          {vouchers.length === 0 && (
            <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-md text-center">
              <p className="font-label-md text-label-md text-on-surface-variant">
                لا توجد دفعات مسجلة بعد.
              </p>
            </div>
          )}
          {(allVouchers ? vouchers : vouchers.slice(0, 4)).map((voucher) => (
            <div
              className="flex items-start justify-between gap-space-sm p-3 rounded-xl bg-surface-container-lowest shadow-sm hover:bg-surface-container-low transition-colors"
              key={voucher.id}
            >
              <div className="flex items-center gap-space-sm min-w-0">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${voucher.type === 'receipt' ? 'bg-secondary-container/40 text-secondary' : 'bg-error-container/40 text-error'}`}
                >
                  <span className="material-symbols-outlined text-[20px]">
                    {voucher.type === 'receipt' ? 'download_done' : 'outbox'}
                  </span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="text-label-lg text-on-surface break-words">
                    {voucher.type === 'receipt' ? 'قبض من' : 'دفع إلى'}{' '}
                    {accounts.find((a) => a.id === voucher.account_id)?.name || 'حساب محذوف'}
                  </span>
                  <span className="text-body-sm text-on-surface-variant break-words">
                    {[
                      formatShortDate(voucher.created_at),
                      voucher.method,
                      voucher.note !== accounts.find((a) => a.id === voucher.account_id)?.name &&
                        voucher.note,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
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
              </div>
            </div>
          ))}
        </div>
      </div>
      <Modal
        open={!!voucherTarget}
        onClose={() => setVoucherTarget(null)}
        title={voucherTarget?.type === 'payment' ? 'تسجيل دفعة لمورد' : 'قبض مبلغ'}
        subtitle={
          voucherTarget
            ? `المبلغ ${voucherTarget.type === 'payment' ? 'المطلوب منا' : 'المطلوب لنا'}: ${formatNumber(voucherTarget.account.balance)} ₪`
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
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ
            </button>
          </>
        }
      >
        <form onSubmit={submitVoucher} className="flex flex-col gap-space-sm">
          <label className="flex flex-col gap-1 text-label-md font-semibold text-on-surface">
            {voucherTarget?.type === 'payment' ? 'المورد' : 'الحساب'}
            <select
              className="w-full h-12 rounded-lg bg-surface-container-lowest text-body-md font-normal"
              value={voucherTarget?.account.id || ''}
              onChange={(e) =>
                openVoucher(
                  accounts.find((a) => a.id === e.target.value),
                  voucherTarget.type,
                )
              }
            >
              {voucherAccounts(voucherTarget?.type).map((a) => (
                <option value={a.id} key={a.id}>
                  {a.name} ({formatNumber(a.balance)} ₪)
                </option>
              ))}
            </select>
          </label>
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
            {['نقدي', 'بطاقة', 'تحويل بنكي'].map((method) => (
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
              ملاحظة (اختياري)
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
        subtitle={statement ? describeAccount(statement) : ''}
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
              <span className="material-symbols-outlined text-[18px]">download</span>تصدير الكشف
            </button>
          </>
        }
      >
        {statement && (
          <div className="flex flex-col gap-space-sm">
            <div className="grid grid-cols-2 gap-space-xs">
              <div className="p-space-sm rounded-xl bg-surface-container-low flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {statement.debt_type === 'payable' ? 'علينا' : 'لنا'}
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
                الدفعات السابقة
              </span>
              {vouchers.filter((v) => v.account_id === statement.id).length === 0 ? (
                <p className="font-body-sm text-body-sm text-on-surface-variant bg-surface-container-low rounded-lg p-space-sm">
                  لا توجد دفعات على هذا الحساب بعد.
                </p>
              ) : (
                vouchers
                  .filter((v) => v.account_id === statement.id)
                  .map((v) => (
                    <div
                      className="flex items-start justify-between gap-space-sm p-2.5 rounded-lg bg-surface-container-low"
                      key={v.id}
                    >
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-md text-label-md font-bold text-on-surface">
                          {v.type === 'receipt' ? 'قبض' : 'دفعة'} · {formatShortDate(v.created_at)}{' '}
                          · {v.method}
                        </span>
                        <span className="text-body-sm text-on-surface-variant break-words">
                          {v.note}
                        </span>
                      </div>
                      <span
                        className={`text-label-lg font-bold shrink-0 ${v.type === 'receipt' ? 'text-secondary' : 'text-error'}`}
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
