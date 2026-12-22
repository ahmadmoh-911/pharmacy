import { useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { formatNumber, formatShortDate } from '../lib/format'

export default function Suppliers() {
  const { showToast } = useToast()
  const [filter, setFilter] = useState('all')
  const [query, setQuery] = useState('')
  const [payTarget, setPayTarget] = useState(null)

  const [payForm, setPayForm] = useState({
    amount: '',
    note: '',
  })

  const [addOpen, setAddOpen] = useState(false)

  const [newSupplier, setNewSupplier] = useState({
    name: '',
    code: '',
    sublabel: '',
    balance: '',
  })

  const [editTarget, setEditTarget] = useState(null)

  const [editForm, setEditForm] = useState({
    name: '',
    code: '',
    sublabel: '',
    detail: '',
    due_date: '',
  })

  const [statement, setStatement] = useState(null)
  const EDIT_PIN = '2006'
  const [pinRequest, setPinRequest] = useState(null)
  const [pin, setPin] = useState('')
  const [editVoucher, _26] = useState(null)

  const [voucherForm, setVoucherForm] = useState({
    amount: '',
    method: 'نقدي',
    note: '',
  })

  const [editPurchase, setEditPurchase] = useState(null)
  const [purchaseTotal, setPurchaseTotal] = useState('')
  const [invoiceSupplier, setInvoiceSupplier] = useState(null)
  const [lines, setLines] = useState([])

  const [lineForm, setLineForm] = useState({
    name: '',
    qty: '',
    cost: '',
  })

  const [settlement, setSettlement] = useState('full')
  const [partialAmount, setPartialAmount] = useState('')
  const [invoiceNote, setInvoiceNote] = useState('')
  const lineKeyRef = useRef(0)

  const { suppliers, vouchers, purchases, products } = useLiveQuery(
    async () => {
      const [accounts, allVouchers, allPurchases, allProducts] = await Promise.all([
        db.accounts.toArray(),
        db.vouchers.toArray(),
        db.purchases.toArray(),
        db.products.toArray(),
      ])

      return {
        suppliers: accounts
          .filter((a) => a.category === 'supplier' || a.debt_type === 'payable')
          .sort((a, b) => Number(b.balance) - Number(a.balance)),
        vouchers: allVouchers,
        purchases: allPurchases,
        products: allProducts,
      }
    },
    [],
    {
      suppliers: [],
      vouchers: [],
      purchases: [],
      products: [],
    },
  )

  const totalDue = suppliers.reduce((sum, s) => sum + Number(s.balance || 0), 0)
  const dueCount = suppliers.filter((s) => Number(s.balance) > 0).length

  const filtered = suppliers.filter((s) => {
    if (filter === 'due' && Number(s.balance) <= 0) {
      return false
    }

    const q = query.trim().toLowerCase()

    if (q) {
      return (
        s.name.toLowerCase().includes(q) ||
        (s.code || '').toLowerCase().includes(q) ||
        (s.sublabel || '').toLowerCase().includes(q)
      )
    }

    return true
  })

  const openPayment = (supplier) => {
    setPayTarget(supplier)

    setPayForm({
      amount: supplier.balance || '',
      note: `سداد مستحقات ${supplier.name}`,
    })
  }

  const submitPayment = async () => {
    const amount = Number(payForm.amount)

    if (!payTarget || !Number.isFinite(amount) || amount <= 0) {
      showToast('مبلغ غير صالح', 'أدخل مبلغ الدفعة بشكل صحيح.', 'error')
      return
    }

    try {
      const voucher = await db.recordVoucher({
        account_id: payTarget.id,
        type: 'payment',
        amount,
        method: 'نقدي',
        note: payForm.note || `سداد مستحقات ${payTarget.name}`,
      })

      if (voucher.credit_added > 0) {
        showToast(
          'تم تسجيل الدفعة',
          `قُيّد سند صرف بقيمة ${formatNumber(amount)} ₪، وتم حفظ ${formatNumber(voucher.credit_added)} ₪ كرصيد دائن لدى ${payTarget.name} يُخصم من الطلب القادم.`,
        )
      } else {
        showToast(
          'تم تسجيل الدفعة',
          `قُيّد سند صرف بقيمة ${formatNumber(amount)} ₪ للمورد ${payTarget.name}.`,
        )
      }

      setPayTarget(null)
    } catch (err) {
      showToast('تعذر تسجيل الدفعة', err.message, 'error')
    }
  }

  const openEdit = (supplier) => {
    setEditTarget(supplier)

    setEditForm({
      name: supplier.name || '',
      code: supplier.code || '',
      sublabel: supplier.sublabel || '',
      detail: supplier.detail || '',
      due_date: supplier.due_date || '',
    })
  }

  const saveEdit = async () => {
    if (!editTarget) {
      return
    }

    const name = editForm.name.trim()

    if (!name) {
      showToast('الاسم مطلوب', 'أدخل اسم المورد.', 'error')
      return
    }

    try {
      await db.updateAccount(editTarget.id, {
        name,
        code: editForm.code.trim(),
        sublabel: editForm.sublabel.trim(),
        detail: editForm.detail.trim(),
        due_date: editForm.due_date || null,
      })

      showToast('تم تعديل المورد', `حدّثنا بيانات ${name}.`)
      setEditTarget(null)
    } catch (err) {
      showToast('تعذر التعديل', err.message, 'error')
    }
  }

  const addSupplier = async () => {
    const name = newSupplier.name.trim()

    if (!name) {
      showToast('الاسم مطلوب', 'أدخل اسم المورد.', 'error')
      return
    }

    try {
      await db.addAccount({
        category: 'supplier',
        debt_type: 'payable',
        name,
        code: newSupplier.code.trim(),
        sublabel: newSupplier.sublabel.trim(),
        balance: Number(newSupplier.balance || 0),
      })

      showToast(
        'تمت إضافة المورد',
        `أُضيف المورد ${name} بحساب دائن ${formatNumber(Number(newSupplier.balance || 0))} ₪.`,
      )

      setAddOpen(false)

      setNewSupplier({
        name: '',
        code: '',
        sublabel: '',
        balance: '',
      })
    } catch (err) {
      showToast('تعذرت الإضافة', err.message, 'error')
    }
  }

  const openInvoice = (supplier) => {
    setInvoiceSupplier(supplier)
    setLines([])

    setLineForm({
      name: '',
      qty: '',
      cost: '',
    })

    setSettlement('full')
    setPartialAmount('')
    setInvoiceNote(`فاتورة شراء من ${supplier.name}`)
  }

  const invoiceTotal = lines.reduce(
    (sum, line) =>
      sum + Math.max(0, Number(line.quantity) || 0) * Math.max(0, Number(line.unit_cost) || 0),
    0,
  )

  const creditUsed = Math.min(Number(invoiceSupplier?.credit || 0), invoiceTotal)
  const afterCredit = Math.max(0, invoiceTotal - creditUsed)

  const paidNow =
    settlement === 'full'
      ? afterCredit
      : settlement === 'partial'
        ? Math.min(afterCredit, Number(partialAmount) || 0)
        : 0

  const remaining = Math.max(0, afterCredit - paidNow)

  const nameSuggestions = Array.from(new Set(products.map((p) => p.name).filter(Boolean)))
    .sort((a, b) => a.localeCompare(b, 'ar'))
    .filter((name) =>
      lineForm.name.trim()
        ? name.toLowerCase().includes(lineForm.name.trim().toLowerCase())
        : false,
    )
    .slice(0, 6)

  const addLine = () => {
    const name = lineForm.name.trim()

    if (!name) {
      showToast('اسم الصنف مطلوب', 'اكتب اسم الصنف قبل إضافته للسطر.', 'warning')
      return
    }

    setLines((prev) => [
      ...prev,
      {
        key: ++lineKeyRef.current,
        name,
        quantity: Math.max(1, Number(lineForm.qty) || 1),
        unit_cost: Math.max(0, Number(lineForm.cost) || 0),
      },
    ])

    setLineForm({
      name: '',
      qty: '',
      cost: '',
    })
  }

  const patchLine = (key, patch) =>
    setLines((prev) =>
      prev.map((line) =>
        line.key === key
          ? {
              ...line,
              ...patch,
            }
          : line,
      ),
    )

  const removeLine = (key) => setLines((prev) => prev.filter((line) => line.key !== key))

  const submitInvoice = async () => {
    if (!invoiceSupplier) {
      return
    }

    const items = lines
      .filter((line) => Number(line.quantity) > 0)
      .map((line) => ({
        name: line.name,
        quantity: Number(line.quantity),
        unit_cost: Math.max(0, Number(line.unit_cost) || 0),
      }))

    if (items.length === 0) {
      showToast('لا أصناف في الفاتورة', 'أضف صنفاً واحداً على الأقل.', 'error')
      return
    }

    if (invoiceTotal <= 0) {
      showToast('قيمة صفرية', 'راجِع أسعار الأصناف قبل التسجيل.', 'error')
      return
    }

    try {
      await db.addPurchase({
        supplier_id: invoiceSupplier.id,
        items,
        total: invoiceTotal,
        paid: paidNow,
        method: 'نقدي',
        note: invoiceNote,
      })

      const message =
        settlement === 'defer'
          ? `رُحّلت الفاتورة (${formatNumber(afterCredit)} ₪) فأُضيفت كمبلغ مستحق لاحقاً على حساب ${invoiceSupplier.name}.`
          : settlement === 'full'
            ? `سُجّلت فاتورة بقيمة ${formatNumber(afterCredit)} ₪ وسُدّدت كاملة (قُيّد سند صرف).`
            : `سُدّد جزء (${formatNumber(paidNow)} ₪) وبقي ${formatNumber(remaining)} ₪ مستحقاً على ${invoiceSupplier.name}.`

      showToast('تم تسجيل فاتورة الشراء', message)
      setInvoiceSupplier(null)
    } catch (err) {
      showToast('تعذر تسجيل الفاتورة', err.message, 'error')
    }
  }

  const statementPurchases = statement
    ? purchases
        .filter((p) => p.supplier_id === statement.id)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    : []

  const statementVouchers = statement
    ? vouchers
        .filter((v) => v.account_id === statement.id)
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
    : []

  const purchaseBadge = (status) =>
    status === 'paid'
      ? {
          label: 'مسدد كاملاً',
          cls: 'bg-secondary-container text-on-secondary-container',
          icon: 'check_circle',
        }
      : status === 'partial'
        ? {
            label: 'مسدد جزئياً',
            cls: 'bg-secondary-container text-on-secondary-container',
            icon: 'payments',
          }
        : {
            label: 'مستحق لاحقاً',
            cls: 'bg-error-container text-on-error-container',
            icon: 'schedule',
          }

  const requestEdit = (kind, target) => {
    setPin('')

    setPinRequest({
      kind,
      target,
    })
  }

  const submitPin = () => {
    if (!pinRequest) {
      return
    }

    if (String(pin).trim() !== EDIT_PIN) {
      setPin('')
      showToast('الرمز خاطئ', 'لا يمكنك التعديل — الرمز الذي أدخلته غير صحيح.', 'error')
      return
    }

    const { kind, target } = pinRequest
    setPinRequest(null)
    setPin('')

    if (kind === 'voucher') {
      _26(target)
      setVoucherForm({
        amount: String(Number(target.amount || 0)),
        method: target.method || 'نقدي',
        note: target.note || '',
      })
    } else {
      setEditPurchase(target)
      setPurchaseTotal(String(Number(target.total || 0)))
    }
  }

  const saveVoucher = async () => {
    if (!editVoucher) {
      return
    }

    const amount = Number(voucherForm.amount)

    if (!Number.isFinite(amount) || amount < 0) {
      showToast(
        'مبلغ غير صالح',
        'أدخل مبلغاً صحيحاً، أو صفّره لتحويل الدفعة إلى مبلغ مستحق.',
        'error',
      )
      return
    }

    try {
      await db.updateVoucher(editVoucher.id, {
        amount,
        method: voucherForm.method,
        note: voucherForm.note,
      })

      showToast('تم تعديل السند', 'أُعيد احتساب رصيد الحساب والمستحق تلقائياً.')
      _26(null)
    } catch (err) {
      showToast('تعذر التعديل', err.message, 'error')
    }
  }

  const deleteVoucher = async () => {
    if (editVoucher) {
      try {
        await db.deleteVoucher(editVoucher.id)
        showToast('حُذف سند الصرف', 'عُدّ المبلغ كاملاً ضمن المستحق على الحساب.')
        _26(null)
      } catch (err) {
        showToast('تعذر الحذف', err.message, 'error')
      }
    }
  }

  const savePurchase = async () => {
    if (!editPurchase) {
      return
    }

    const total = Number(purchaseTotal)

    if (!Number.isFinite(total) || total < 0) {
      showToast('قيمة غير صالحة', 'أدخل قيمة صحيحة لإجمالي الفاتورة.', 'error')
      return
    }

    try {
      await db.updatePurchaseAmount(editPurchase.id, total)
      showToast('تم تعديل الفاتورة', 'أُعيد احتساب المستحق على المورد تلقائياً.')
      setEditPurchase(null)
    } catch (err) {
      showToast('تعذر التعديل', err.message, 'error')
    }
  }

  return (
    <div className="flex flex-col gap-space-md p-space-md pb-44">
      <section className="flex items-center justify-between">
        <div className="flex flex-col">
          <span className="text-primary font-label-sm text-label-sm flex items-center gap-1">
            <span className="material-symbols-outlined text-[16px]">local_shipping</span>إدارة الذمم
          </span>
          <h1 className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold">
            شؤون الموردين
          </h1>
        </div>
        <button
          onClick={() => setAddOpen(true)}
          className="h-10 px-space-md rounded-xl bg-primary text-on-primary font-label-md text-label-md font-semibold flex items-center gap-1.5 shadow-sm active:scale-95 transition-transform"
        >
          <span className="material-symbols-outlined text-[18px]">person_add</span>مورد جديد
        </button>
      </section>
      <section className="grid grid-cols-2 gap-space-sm">
        <div className="bg-primary text-on-primary rounded-xl p-space-md shadow-md relative overflow-hidden">
          <div className="absolute -left-6 -bottom-6 w-24 h-24 bg-white/10 rounded-full blur-xl pointer-events-none" />
          <span className="font-label-sm text-label-sm text-on-primary opacity-90 block">
            إجمالي المطلوب دفعه للموردين
          </span>
          <div className="flex items-baseline gap-1 mt-1 relative z-10">
            <span className="font-headline-lg-mobile text-headline-lg-mobile font-bold">
              {formatNumber(totalDue)}
            </span>
            <span className="font-label-sm text-label-sm text-on-primary">₪</span>
          </div>
        </div>
        <div className="bg-error-container/30 rounded-xl p-space-md shadow-sm flex flex-col justify-between">
          <span className="font-label-sm text-label-sm text-error font-medium">
            موردون لهم مستحقات عليك
          </span>
          <div className="flex items-baseline gap-1.5">
            <span className="font-headline-lg-mobile text-headline-lg-mobile font-bold text-error">
              {dueCount}
            </span>
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              من أصل {suppliers.length} مورد
            </span>
          </div>
        </div>
      </section>
      <div className="flex flex-col gap-space-xs">
        <div className="flex items-center p-1 bg-surface-container rounded-xl gap-1">
          {[
            {
              key: 'all',
              label: 'الكل',
            },
            {
              key: 'due',
              label: 'مستحق الدفع',
            },
          ].map((tab) => (
            <button
              onClick={() => setFilter(tab.key)}
              className={`flex-1 py-1.5 px-2 text-center rounded-lg font-label-sm text-label-sm font-semibold transition-all ${filter === tab.key ? 'bg-surface-container-lowest text-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
              key={tab.key}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="relative w-full">
          <span className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-on-surface-variant">
            <span className="material-symbols-outlined text-[20px]">search</span>
          </span>
          <input
            className="w-full h-11 bg-surface-container-lowest text-on-surface pr-10 pl-4 rounded-xl text-body-sm font-body-sm shadow-sm outline-none placeholder:text-outline focus:bg-surface-container-low transition-colors"
            placeholder="ابحث بالاسم، الكود أو الجهة..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </div>
      <div className="flex flex-col gap-space-sm">
        {filtered.length === 0 && (
          <div className="bg-surface-container-lowest rounded-xl shadow-sm p-space-md text-center flex flex-col items-center py-8">
            <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
              <span className="material-symbols-outlined text-3xl">local_shipping</span>
            </div>
            <p className="font-label-lg text-label-lg font-bold text-on-surface">
              لا يوجد موردون هنا
            </p>
            <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
              أضف مورداً جديداً أو غيّر الفلتر.
            </p>
          </div>
        )}
        {filtered.map((supplier) => {
          const hasDue = Number(supplier.balance) > 0
          const hasCredit = Number(supplier.credit || 0) > 0

          return (
            <div
              className="flex flex-col p-space-md rounded-xl bg-surface-container-lowest shadow-sm transition-all hover:shadow-md"
              key={supplier.id}
            >
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-space-sm">
                  <div className="w-10 h-10 rounded-xl bg-tertiary-container/30 flex items-center justify-center text-tertiary">
                    <span className="material-symbols-outlined text-[22px]">local_shipping</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-label-lg text-label-lg text-on-surface font-semibold">
                      {supplier.name}
                    </span>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      {supplier.sublabel || 'مورد'} {supplier.code ? `• كود #${supplier.code}` : ''}
                    </span>
                  </div>
                </div>
                <span
                  className={`font-label-sm text-label-sm font-semibold px-2.5 py-1 rounded-full flex items-center gap-1 shrink-0 ${hasDue ? 'bg-error-container text-on-error-container' : hasCredit ? 'bg-primary-container text-on-primary-container' : 'bg-secondary-container text-on-secondary-container'}`}
                >
                  <span className="material-symbols-outlined text-[14px]">
                    {hasDue ? 'error' : hasCredit ? 'savings' : 'check_circle'}
                  </span>
                  {hasDue ? 'متبقي مستحق' : hasCredit ? 'رصيد دائن' : 'حساب مسدد'}
                </span>
              </div>
              <div className="mt-space-md pt-space-xs flex items-center justify-between bg-surface-container-low/50 p-2.5 rounded-lg">
                <div className="flex flex-col">
                  <span className="font-label-sm text-label-sm text-on-surface-variant">
                    {supplier.last_payment
                      ? 'آخر دفعة مسددة'
                      : supplier.due_date
                        ? 'تاريخ الاستحقاق'
                        : supplier.detail
                          ? 'التفاصيل'
                          : 'الموقف'}
                  </span>
                  <span className="font-label-md text-label-md text-on-surface font-medium">
                    {supplier.last_payment
                      ? `${formatNumber(supplier.last_payment)} ₪`
                      : supplier.due_date
                        ? formatShortDate(supplier.due_date)
                        : supplier.detail || '—'}
                  </span>
                </div>
                <div className="flex flex-col items-end">
                  {hasDue ? (
                    <>
                      <span className="font-label-sm text-label-sm text-error">
                        رصيد مستحق الدفع
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span className="font-headline-sm text-headline-sm font-bold text-error">
                          {formatNumber(supplier.balance)}
                        </span>
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          ₪
                        </span>
                      </div>
                    </>
                  ) : hasCredit ? (
                    <>
                      <span className="font-label-sm text-label-sm text-primary">
                        رصيد دائن لنا
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span className="font-headline-sm text-headline-sm font-bold text-primary">
                          {formatNumber(supplier.credit)}
                        </span>
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          ₪
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <span className="font-label-sm text-label-sm text-secondary">
                        رصيد مستحق الدفع
                      </span>
                      <div className="flex items-baseline gap-1">
                        <span className="font-headline-sm text-headline-sm font-bold text-secondary">
                          0
                        </span>
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          ₪
                        </span>
                      </div>
                    </>
                  )}
                </div>
              </div>
              <div className="mt-space-sm grid grid-cols-2 gap-2">
                <button
                  onClick={() => openEdit(supplier)}
                  className="h-9 rounded-lg bg-surface-container text-on-surface font-label-sm text-label-sm font-medium flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]">edit</span>تعديل البيانات
                </button>
                <button
                  onClick={() => openPayment(supplier)}
                  className="h-9 rounded-lg font-label-sm text-label-sm font-medium flex items-center justify-center gap-1 bg-primary text-on-primary shadow-sm active:scale-[0.98] transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]">payments</span>تسجيل دفعة
                </button>
                <button
                  onClick={() => openInvoice(supplier)}
                  className="h-9 rounded-lg font-label-sm text-label-sm font-medium flex items-center justify-center gap-1 bg-secondary text-on-secondary shadow-sm active:scale-[0.98] transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]">receipt_long</span>تسجيل
                  فاتورة
                </button>
                <button
                  onClick={() => setStatement(supplier)}
                  className="h-9 rounded-lg bg-surface-container text-on-surface font-label-sm text-label-sm font-medium flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
                >
                  <span className="material-symbols-outlined text-[16px]">receipt</span>كشف الحساب
                </button>
              </div>
            </div>
          )
        })}
      </div>
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="إضافة مورد جديد"
        subtitle="يُفتح حساب دائن لحساب المورد في الذمم المالية"
        icon="local_shipping"
        iconClass="bg-tertiary-container/30 text-tertiary"
        footer={
          <>
            <button
              onClick={() => setAddOpen(false)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={addSupplier}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ المورد
            </button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            addSupplier()
          }}
          className="flex flex-col gap-space-sm"
        >
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              اسم المورد / الجهة *
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="مثال: شركة الرعاية الدوائية"
              value={newSupplier.name}
              onChange={(e) =>
                setNewSupplier({
                  ...newSupplier,
                  name: e.target.value,
                })
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-space-sm">
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                كود المورد
              </label>
              <input
                dir="ltr"
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="SUP-001"
                value={newSupplier.code}
                onChange={(e) =>
                  setNewSupplier({
                    ...newSupplier,
                    code: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                المستحق الحالي (₪)
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="0.00"
                value={newSupplier.balance}
                onChange={(e) =>
                  setNewSupplier({
                    ...newSupplier,
                    balance: e.target.value,
                  })
                }
              />
            </div>
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              الجهة / المنطقة (اختياري)
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="مثال: موزع رئيسي، رام الله"
              value={newSupplier.sublabel}
              onChange={(e) =>
                setNewSupplier({
                  ...newSupplier,
                  sublabel: e.target.value,
                })
              }
            />
          </div>
          {Number(newSupplier.balance) > 0 && (
            <div className="bg-error-container/30 rounded-lg p-2.5 text-error font-label-sm text-label-sm flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[16px]">info</span>سيكتب مبلغ{' '}
              {formatNumber(newSupplier.balance)} ₪ كرصيد مستحق على حساب{' '}
              {newSupplier.name || 'المورد'}.
            </div>
          )}
        </form>
      </Modal>
      <Modal
        open={editTarget !== null}
        onClose={() => setEditTarget(null)}
        title="تعديل بيانات المورد"
        subtitle="تحديث بيانات الحساب (لا يغيّر الرصيد المالي)"
        icon="edit"
        iconClass="bg-primary-container/30 text-primary"
        footer={
          <>
            <button
              onClick={() => setEditTarget(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={saveEdit}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ التعديل
            </button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            saveEdit()
          }}
          className="flex flex-col gap-space-sm"
        >
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              اسم المورد / الجهة *
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="مثال: شركة الرعاية الدوائية"
              value={editForm.name}
              onChange={(e) =>
                setEditForm({
                  ...editForm,
                  name: e.target.value,
                })
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-space-sm">
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                كود المورد
              </label>
              <input
                dir="ltr"
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="SUP-001"
                value={editForm.code}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    code: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                الجهة / المنطقة
              </label>
              <input
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="موزع رئيسي، رام الله"
                value={editForm.sublabel}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    sublabel: e.target.value,
                  })
                }
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-space-sm">
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                تاريخ الاستحقاق
              </label>
              <input
                type="date"
                dir="ltr"
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                value={editForm.due_date}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    due_date: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                تفاصيل
              </label>
              <input
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="ملاحظة قصيرة"
                value={editForm.detail}
                onChange={(e) =>
                  setEditForm({
                    ...editForm,
                    detail: e.target.value,
                  })
                }
              />
            </div>
          </div>
        </form>
      </Modal>
      <Modal
        open={!!payTarget}
        onClose={() => setPayTarget(null)}
        title="تسجيل دفعة لمورد"
        subtitle={
          payTarget
            ? `${payTarget.name} • المستحق ${formatNumber(payTarget.balance)} ₪${Number(payTarget.credit || 0) > 0 ? ` • رصيد دائن ${formatNumber(payTarget.credit)} ₪` : ''}`
            : ''
        }
        icon="payments"
        iconClass="bg-error-container/40 text-error"
        footer={
          <>
            <button
              onClick={() => setPayTarget(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={submitPayment}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>تسجيل وقيد الدفعة
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              مبلغ الدفعة (₪) *
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="w-full h-12 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-lg text-body-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
              value={payForm.amount}
              onChange={(e) =>
                setPayForm({
                  ...payForm,
                  amount: e.target.value,
                })
              }
            />
          </div>
          {Number(payForm.amount) > Number(payTarget?.balance || 0) && (
            <span className="font-body-sm text-body-sm text-secondary">
              الفائض ({formatNumber(Number(payForm.amount) - Number(payTarget?.balance || 0))} ₪)
              سيُحفظ كرصيد دائن لدى المورد ويُخصم من طلب التوريد القادم.
            </span>
          )}
          <button
            type="button"
            onClick={() =>
              setPayForm({
                ...payForm,
                amount: payTarget?.balance ?? '',
              })
            }
            className="h-10 rounded-lg bg-secondary/10 text-secondary font-label-sm text-label-sm font-bold flex items-center justify-center gap-1 active:scale-[0.98] transition-transform"
          >
            <span className="material-symbols-outlined text-[16px]">done_all</span>تسديد كامل الرصيد
            ({formatNumber(payTarget?.balance || 0)} ₪)
          </button>
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              البيان (اختياري)
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="مثال: سداد فاتورة شحنة رقم 12"
              value={payForm.note}
              onChange={(e) =>
                setPayForm({
                  ...payForm,
                  note: e.target.value,
                })
              }
            />
          </div>
        </div>
      </Modal>
      <Modal
        open={!!invoiceSupplier}
        onClose={() => setInvoiceSupplier(null)}
        title="فاتورة شراء جديدة"
        subtitle={
          invoiceSupplier
            ? `المورد: ${invoiceSupplier.name}${Number(invoiceSupplier.credit || 0) > 0 ? ` • لديه رصيد دائن ${formatNumber(invoiceSupplier.credit)} ₪ يُخصم تلقائياً` : ''}`
            : ''
        }
        icon="receipt_long"
        iconClass="bg-secondary-container/40 text-secondary"
        footer={
          <>
            <button
              onClick={() => setInvoiceSupplier(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={submitInvoice}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>تسجيل الفاتورة (
              {formatNumber(invoiceTotal)} ₪)
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="bg-secondary-container/20 rounded-xl p-2.5 flex items-start gap-2">
            <span className="material-symbols-outlined text-[18px] text-secondary shrink-0 mt-0.5">
              info
            </span>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">
              فاتورة مالية بحتة — اكتب الأصناف يدوياً وهي{' '}
              <b className="text-secondary">لا تُدخل ولا تُنقص أي شيء من المخزون</b>.
            </p>
          </div>
          <div className="bg-surface-container-low rounded-xl p-2.5 flex flex-col gap-2">
            <label className="font-label-sm text-label-sm font-bold text-on-surface">
              إضافة صنف إلى الفاتورة
            </label>
            <div className="flex flex-col gap-2">
              <input
                className="w-full h-11 bg-surface-container-lowest text-on-surface px-3 rounded-lg text-body-md font-body-md shadow-sm outline-none placeholder:text-outline"
                placeholder="اسم الصنف (اكتبه يدوياً)..."
                value={lineForm.name}
                onChange={(e) =>
                  setLineForm({
                    ...lineForm,
                    name: e.target.value,
                  })
                }
              />
              {lineForm.name.trim() && nameSuggestions.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {nameSuggestions.map((name) => (
                    <button
                      onClick={() =>
                        setLineForm({
                          ...lineForm,
                          name,
                        })
                      }
                      className="px-2.5 h-7 rounded-full bg-secondary-container/40 text-on-secondary-container font-label-sm text-label-sm flex items-center gap-1 active:scale-95 transition-transform"
                      key={name}
                    >
                      <span className="material-symbols-outlined text-[13px]">lightbulb</span>
                      {name}
                    </button>
                  ))}
                </div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <div className="flex flex-col gap-0.5">
                  <label className="font-label-sm text-label-sm text-on-surface-variant">
                    عدد القطع
                  </label>
                  <input
                    type="number"
                    min="1"
                    className="w-full h-10 px-2.5 rounded-lg bg-surface-container-lowest text-on-surface font-label-md font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
                    placeholder="1"
                    value={lineForm.qty}
                    onChange={(e) =>
                      setLineForm({
                        ...lineForm,
                        qty: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-0.5">
                  <label className="font-label-sm text-label-sm text-on-surface-variant">
                    سعر الشراء للقطعة (₪)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="w-full h-10 px-2.5 rounded-lg bg-surface-container-lowest text-on-surface font-label-md font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
                    placeholder="0.00"
                    value={lineForm.cost}
                    onChange={(e) =>
                      setLineForm({
                        ...lineForm,
                        cost: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
              <button
                onClick={addLine}
                className="h-10 rounded-lg bg-secondary text-on-secondary font-label-sm text-label-sm font-semibold flex items-center justify-center gap-1 shadow-sm active:scale-[0.98] transition-transform"
              >
                <span className="material-symbols-outlined text-[16px]">add</span>إضافة الصنف للسطر
              </button>
            </div>
          </div>
          {lines.length === 0 && (
            <div className="bg-surface-container-low rounded-xl p-3 text-center text-on-surface-variant font-body-sm text-body-sm">
              الفاتورة فارغة — أضِف أصنافاً من الأعلى.
            </div>
          )}
          <div className="flex flex-col gap-2">
            {lines.map((line) => (
              <div
                className="flex flex-col gap-2 p-space-sm bg-surface-container-low rounded-xl"
                key={line.key}
              >
                <div className="flex items-center justify-between gap-space-xs">
                  <span className="font-label-md text-label-md text-on-surface font-semibold truncate">
                    {line.name}
                  </span>
                  <button
                    onClick={() => removeLine(line.key)}
                    aria-label="حذف من الفاتورة"
                    className="w-7 h-7 rounded-lg bg-error-container/40 text-error flex items-center justify-center active:scale-95 transition-transform shrink-0"
                  >
                    <span className="material-symbols-outlined text-[15px]">delete</span>
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2 items-center">
                  <div className="flex items-center bg-surface-container-lowest rounded-lg px-1 py-0.5 shadow-sm justify-between">
                    <button
                      onClick={() =>
                        patchLine(line.key, {
                          quantity: Math.max(1, Number(line.quantity) - 1),
                        })
                      }
                      className="w-7 h-7 rounded bg-surface-container text-on-surface flex items-center justify-center active:scale-95 text-sm"
                    >
                      -
                    </button>
                    <span className="w-8 text-center font-label-md text-label-md font-bold text-on-surface">
                      {line.quantity}
                    </span>
                    <button
                      onClick={() =>
                        patchLine(line.key, {
                          quantity: Number(line.quantity) + 1,
                        })
                      }
                      className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center active:scale-95 text-sm"
                    >
                      +
                    </button>
                  </div>
                  <div className="flex flex-col gap-0.5 col-span-1">
                    <label className="font-label-sm text-label-sm text-on-surface-variant">
                      سعر الوحدة (₪)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      className="w-full h-9 px-2 rounded-lg bg-surface-container-lowest text-on-surface font-label-md font-semibold focus:outline-none focus:ring-2 focus:ring-primary/20"
                      value={line.unit_cost}
                      onChange={(e) =>
                        patchLine(line.key, {
                          unit_cost: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="flex flex-col gap-0.5 justify-center">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      إجمالي السطر
                    </span>
                    <span className="font-label-md text-label-md font-bold text-secondary">
                      {formatNumber(Number(line.quantity || 0) * Number(line.unit_cost || 0))} ₪
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="flex flex-col gap-space-xs">
            <label className="font-label-sm text-label-sm font-bold text-on-surface">
              طريقة تسوية الفاتورة
            </label>
            <div className="grid grid-cols-1 gap-2">
              {[
                {
                  key: 'full',
                  label: 'تسديد كامل القيمة الآن',
                  desc: 'يُسدَّد المبلغ بالكامل ويُقيّد سند صرف.',
                },
                {
                  key: 'partial',
                  label: 'دفعة جزئية فقط',
                  desc: 'الجزء المتبقي يبقى من المبلغ المستحق.',
                },
                {
                  key: 'defer',
                  label: 'ترحيل الفاتورة على المبلغ المستحق',
                  desc: 'تُضاف القيمة كاملة على حساب المورد وتُسوّى لاحقاً.',
                },
              ].map((option) => (
                <button
                  onClick={() => setSettlement(option.key)}
                  className={`flex items-start gap-2 p-3 rounded-xl transition-all text-right ${settlement === option.key ? 'bg-secondary-container/40 border border-secondary/40' : 'bg-surface-container-low hover:bg-surface-container'}`}
                  key={option.key}
                >
                  <span
                    className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${settlement === option.key ? 'bg-secondary text-on-secondary' : 'bg-surface-container-highest text-transparent'}`}
                  >
                    <span className="material-symbols-outlined text-[14px]">check</span>
                  </span>
                  <span className="flex flex-col">
                    <span className="font-label-md text-label-md font-bold text-on-surface">
                      {option.label}
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      {option.desc}
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {settlement === 'partial' && (
              <div className="flex flex-col gap-1">
                <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                  المبلغ الذي سيُسدد الآن (₪)
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-lg text-body-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={partialAmount}
                  onChange={(e) => setPartialAmount(e.target.value)}
                />
              </div>
            )}
            <div className="flex flex-col gap-1">
              <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                البيان (اختياري)
              </label>
              <input
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                value={invoiceNote}
                onChange={(e) => setInvoiceNote(e.target.value)}
              />
            </div>
          </div>
          <div className="bg-surface-container-high/60 rounded-xl p-space-sm flex flex-col gap-1">
            <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface-variant">
              <span>قيمة الفاتورة الإجمالية</span>
              <span>{formatNumber(invoiceTotal)} ₪</span>
            </div>
            {creditUsed > 0 && (
              <div className="flex items-center justify-between font-label-sm text-label-sm text-primary">
                <span>رصيد دائن مستخدم (يُخصم من الفاتورة)</span>
                <span className="font-bold">− {formatNumber(creditUsed)} ₪</span>
              </div>
            )}
            {creditUsed > 0 && (
              <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface-variant">
                <span>المتبقي بعد الرصيد</span>
                <span>{formatNumber(afterCredit)} ₪</span>
              </div>
            )}
            <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface-variant">
              <span>سيُسدَّد الآن</span>
              <span className="text-secondary font-bold">{formatNumber(paidNow)} ₪</span>
            </div>
            <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface-variant">
              <span>يضاف على المبلغ المستحق</span>
              <span
                className={`font-bold ${remaining > 0 ? 'text-error' : 'text-on-surface-variant'}`}
              >
                {formatNumber(remaining)} ₪
              </span>
            </div>
          </div>
        </div>
      </Modal>
      <Modal
        open={!!statement}
        onClose={() => setStatement(null)}
        title={statement ? `كشف حساب ${statement.name}` : ''}
        subtitle={
          statement
            ? `المستحق: ${formatNumber(statement.balance)} ₪${Number(statement.credit || 0) > 0 ? ` • رصيد دائن: ${formatNumber(statement.credit)} ₪` : ''}`
            : ''
        }
        icon="receipt"
        iconClass="bg-tertiary-container/30 text-tertiary"
        footer={
          <button
            onClick={() => setStatement(null)}
            className="w-full h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
          >
            إغلاق
          </button>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="flex flex-col gap-2">
            <span className="font-label-md text-label-md font-bold text-on-surface flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-secondary">
                receipt_long
              </span>
              فواتير الشراء
            </span>
            {statementPurchases.length === 0 ? (
              <div className="bg-surface-container-low rounded-xl p-space-sm text-center">
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  لا توجد فواتير شراء مسجلة لهذا المورد.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {statementPurchases.map((purchase) => {
                  const badge = purchaseBadge(purchase.status)

                  return (
                    <div
                      className="flex flex-col p-3 rounded-xl bg-surface-container-low"
                      key={purchase.id}
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-label-md text-label-md font-bold text-on-surface">
                          فاتورة شراء #{String(purchase.id).slice(0, 4).toUpperCase()}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`font-label-sm text-label-sm font-bold px-2 py-0.5 rounded-full flex items-center gap-1 ${badge.cls}`}
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              {badge.icon}
                            </span>
                            {badge.label}
                          </span>
                          <button
                            onClick={() => requestEdit('purchase', purchase)}
                            className="w-7 h-7 rounded-lg bg-surface-container-highest text-on-surface-variant active:scale-90 transition-transform flex items-center justify-center"
                            aria-label="تعديل قيمة الفاتورة"
                            title="تعديل قيمة الفاتورة"
                          >
                            <span className="material-symbols-outlined text-[16px]">edit</span>
                          </button>
                        </div>
                      </div>
                      <div className="mt-1 flex flex-col gap-1">
                        {purchase.items.map((item, index) => (
                          <span
                            className="font-label-sm text-label-sm text-on-surface-variant"
                            key={item.product_id || `${purchase.id}-${index}`}
                          >
                            {item.quantity} × {item.name} — {formatNumber(item.unit_cost)} ₪
                          </span>
                        ))}
                      </div>
                      <div className="mt-2 flex items-center justify-between">
                        <span className="font-label-sm text-label-sm text-on-surface-variant">
                          {formatShortDate(purchase.created_at)}
                        </span>
                        <span className="font-label-md text-label-md font-bold text-on-surface">
                          الإجمالي: {formatNumber(purchase.total)} ₪
                        </span>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2">
            <span className="font-label-md text-label-md font-bold text-on-surface flex items-center gap-1.5">
              <span className="material-symbols-outlined text-[18px] text-error">outbox</span>سندات
              الصرف
            </span>
            {statementVouchers.length === 0 ? (
              <div className="bg-surface-container-low rounded-xl p-space-sm text-center">
                <p className="font-body-sm text-body-sm text-on-surface-variant">
                  لا توجد دفعات مسجلة بعد.
                </p>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {statementVouchers.map((voucher) => (
                  <div
                    className="flex items-center justify-between p-3 rounded-xl bg-surface-container-low"
                    key={voucher.id}
                  >
                    <div className="flex items-center gap-space-sm min-w-0">
                      <div className="w-9 h-9 rounded-lg bg-error-container/40 flex items-center justify-center text-error">
                        <span className="material-symbols-outlined text-[20px]">outbox</span>
                      </div>
                      <div className="flex flex-col min-w-0">
                        <span className="font-label-md text-label-md font-semibold text-on-surface">
                          سند صرف #{String(voucher.id).slice(0, 4).toUpperCase()}
                        </span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                          {voucher.note} • {voucher.method} • {formatShortDate(voucher.created_at)}
                        </span>
                        {Number(voucher.credit_added || 0) > 0 && (
                          <span className="font-label-sm text-label-sm text-primary font-semibold">
                            منها {formatNumber(voucher.credit_added)} ₪ رصيد دائن
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1.5 shrink-0">
                      <button
                        onClick={() => requestEdit('voucher', voucher)}
                        className="w-7 h-7 rounded-lg bg-surface-container-highest text-on-surface-variant active:scale-90 transition-transform flex items-center justify-center"
                        aria-label="تعديل سند الصرف"
                        title="تعديل سند الصرف"
                      >
                        <span className="material-symbols-outlined text-[16px]">edit</span>
                      </button>
                      <span className="font-label-md text-label-md font-bold text-error">
                        −{formatNumber(voucher.amount)} ₪
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </Modal>
      <Modal
        open={!!pinRequest}
        onClose={() => setPinRequest(null)}
        title="رمز التعديل"
        subtitle="هذه العملية تغيّر بيانات مالية مسجلة — أدخل رمز التعديل للمتابعة"
        icon="password"
        iconClass="bg-primary/10 text-primary"
        footer={
          <button
            onClick={submitPin}
            className="w-full h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
          >
            <span className="material-symbols-outlined text-[18px]">lock_open</span>تحقق من الرمز
          </button>
        }
      >
        <div className="flex flex-col items-center gap-space-sm py-2">
          <input
            type="password"
            inputMode="numeric"
            maxLength={4}
            dir="ltr"
            autoFocus
            placeholder="• • • •"
            className="w-40 h-14 text-center text-2xl tracking-[0.5em] rounded-2xl bg-surface-container-low text-on-surface font-bold focus:outline-none focus:ring-2 focus:ring-primary/20"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
          <span className="font-label-sm text-label-sm text-on-surface-variant text-center">
            أدخل رمز التعديل (٤ أرقام) لتعديل الدفعات وقيم الفواتير في كشف الحساب.
          </span>
        </div>
      </Modal>
      <Modal
        open={!!editVoucher}
        onClose={() => _26(null)}
        title="تعديل سند صرف"
        subtitle={
          editVoucher
            ? `سند #${String(editVoucher.id).slice(0, 4).toUpperCase()} — عدّل المبلغ أو افحص الخيارات`
            : ''
        }
        icon="edit_note"
        iconClass="bg-error-container/40 text-error"
        footer={
          <>
            <button
              onClick={() => _26(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={deleteVoucher}
              className="h-12 px-5 rounded-xl bg-error-container text-on-error-container font-label-lg text-label-lg font-semibold active:scale-95 transition-transform flex items-center gap-1"
            >
              <span className="material-symbols-outlined text-[18px]">delete</span>حذف السند
            </button>
            <button
              onClick={saveVoucher}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ التعديل
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              مبلغ السند (₪)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="w-full h-12 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-lg text-body-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
              value={voucherForm.amount}
              onChange={(e) =>
                setVoucherForm({
                  ...voucherForm,
                  amount: e.target.value,
                })
              }
            />
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              ضع ٠ إذا كنت لا تريد هذه الدفعة أصلاً — يعود المبلغ للمستحق على الحساب.
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              طريقة الدفع
            </label>
            <select
              className="w-full h-12 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              value={voucherForm.method}
              onChange={(e) =>
                setVoucherForm({
                  ...voucherForm,
                  method: e.target.value,
                })
              }
            >
              {Array.from(new Set(['نقدي', 'بطاقة', 'تحويل بنكي', voucherForm.method])).map(
                (method) => (
                  <option value={method} key={method}>
                    {method}
                  </option>
                ),
              )}
            </select>
          </div>
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              ملاحظة السند
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="ملاحظة قصيرة"
              value={voucherForm.note}
              onChange={(e) =>
                setVoucherForm({
                  ...voucherForm,
                  note: e.target.value,
                })
              }
            />
          </div>
        </div>
      </Modal>
      <Modal
        open={!!editPurchase}
        onClose={() => setEditPurchase(null)}
        title="تعديل قيمة فاتورة الشراء"
        subtitle={
          editPurchase
            ? `فاتورة #${String(editPurchase.id).slice(0, 4).toUpperCase()} — ${editPurchase.items.length} صنف`
            : ''
        }
        icon="edit_note"
        iconClass="bg-secondary-container/40 text-secondary"
        footer={
          <>
            <button
              onClick={() => setEditPurchase(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={savePurchase}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ التعديل
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm font-semibold text-on-surface">
              إجمالي الفاتورة (₪)
            </label>
            <input
              type="number"
              min="0"
              step="0.01"
              className="w-full h-12 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-lg text-body-lg focus:outline-none focus:ring-2 focus:ring-primary/20"
              value={purchaseTotal}
              onChange={(e) => setPurchaseTotal(e.target.value)}
            />
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              تُعاد كل المستحقات تلقائياً وفق المبلغ الجديد — طبّق القيمة للمبالغ المُرحّلة أو
              للسداد.
            </span>
          </div>
        </div>
      </Modal>
    </div>
  )
}
