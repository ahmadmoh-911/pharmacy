import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import BackupReminder from '../components/BackupReminder'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { REPORTS_NAV, paymentLabel } from '../lib/constants'
import { formatExpiry, formatNumber, isExpired } from '../lib/format'
import { getProductsWithStock } from '../lib/stock'
import {
  availableUnits,
  distributeDiscount,
  getUnitCost,
  getUnitPrice,
  invoiceLabel,
  isReturned,
  itemUnitLabel,
  lineProfit,
  packPerUnit,
  pillsPerUnit,
  stockInUnits,
  unitLabel,
} from '../lib/units'

function timeAgo(date) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(date)) / 60000))

  if (minutes < 1) {
    return 'الآن'
  }

  if (minutes < 60) {
    return `منذ ${minutes} دقيقة`
  }

  const hours = Math.floor(minutes / 60)

  if (hours < 24) {
    return `منذ ${hours} ساعة`
  }

  return `منذ ${Math.floor(hours / 24)} يوم`
}

function formatDateTime(date) {
  try {
    return new Date(date).toLocaleString('ar-EG-u-nu-latn', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    })
  } catch {
    return new Date(date).toLocaleString('en-GB')
  }
}

function formatDay(date) {
  try {
    return new Date(date).toLocaleDateString('ar-EG-u-nu-latn', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
    })
  } catch {
    return new Date(date).toDateString()
  }
}

function formatTime(date) {
  try {
    return new Date(date).toLocaleTimeString('ar-EG-u-nu-latn', {
      hour: 'numeric',
      minute: '2-digit',
    })
  } catch {
    return ''
  }
}

function itemNet(item) {
  const gross =
    typeof item.manual_price == 'number' && Number.isFinite(item.manual_price)
      ? Number(item.manual_price)
      : Number(item.price || 0) * Number(item.quantity || 1)

  return Math.max(0, gross - (Number(item.discount) || 0))
}

export default function Dashboard() {
  const navigate = useNavigate()
  const { fullName } = useCurrentUser()
  const { showToast } = useToast()
  const [preview, setPreview] = useState(null)
  const [invoice, setInvoice] = useState(null)
  const [editing, setEditing] = useState(false)
  const [editItems, setEditItems] = useState([])
  const lineKeyRef = useRef(0)
  const [returning, setReturning] = useState(false)
  const [returnBusy, setReturnBusy] = useState(false)
  // What is typed in the total box, and the subtotal and total the discount is worked out from.
  const [editTotal, setEditTotal] = useState('')
  const [editBasis, setEditBasis] = useState({ gross: 0, total: 0 })
  const [productQuery, setProductQuery] = useState('')
  const [daysAgo, setDaysAgo] = useState(null)

  const dayOptions = [
    {
      n: 0,
      label: 'اليوم',
    },
    {
      n: 1,
      label: 'أمس',
    },
    {
      n: 2,
      label: 'قبل يومين',
    },
    {
      n: 3,
      label: 'قبل 3 أيام',
    },
    {
      n: 7,
      label: 'قبل أسبوع',
    },
  ]

  const openInvoice = (sale) => {
    setInvoice(sale)
    setEditing(false)
    const total = Number(sale.total || 0)
    const lines = (sale.items || []).map((it) => ({
      key: ++lineKeyRef.current,
      product_id: it.product_id,
      name: it.name,
      unit: it.unit_type || 'pack',
      unit_price: Number.isFinite(Number(it.unit_price))
        ? Number(it.unit_price)
        : Number(it.price || 0),
      unit_cost:
        Number.isFinite(Number(it.unit_cost)) && Number(it.unit_cost) > 0
          ? Number(it.unit_cost)
          : null,
      pills_per_unit: Number(it.pills_per_unit ?? 1),
      pack_per_unit: Number(it.pack_per_unit ?? 1),
      qty: Number(it.quantity || 1),
      amt:
        typeof it.manual_price == 'number' && Number.isFinite(it.manual_price)
          ? Number(it.manual_price)
          : Number(it.unit_price ?? it.price ?? 0) * Number(it.quantity || 1),
    }))

    setEditItems(lines)
    setEditBasis({ gross: lines.reduce((sum, it) => sum + it.amt, 0), total })
    setEditTotal(String(total))
  }

  const editGross = editItems.reduce((sum, it) => sum + (it.amt || 0), 0)
  // Changing items moves the total with them. The discount (or rounding up) keeps its amount,
  // and shrinks in proportion when items are taken off.
  const itemsChanged = Math.abs(editGross - editBasis.gross) >= 0.005
  const basisShare = editBasis.gross > 0 ? Math.min(1, editGross / editBasis.gross) : 0
  const finalTotal = itemsChanged
    ? Math.round((editGross - (editBasis.gross - editBasis.total) * basisShare) * 100) / 100
    : editBasis.total
  const editDiscount = editGross - finalTotal

  const changeTotal = (value) => {
    const total = Number(value)
    setEditTotal(value)
    setEditBasis({ gross: editGross, total: total > 0 ? total : editGross })
  }

  const patchItem = (key, patch) =>
    setEditItems((prev) =>
      prev.map((it) =>
        it.key === key
          ? {
              ...it,
              ...patch,
            }
          : it,
      ),
    )

  const changeQty = (item, qty) => {
    if (!(qty < 1)) {
      patchItem(item.key, {
        qty,
        amt: Number((item.unit_price * qty).toFixed(2)),
      })
    }
  }

  const changeUnit = (item, unit) => {
    const product = _40[item.product_id]

    if (!product) {
      return
    }

    const price = getUnitPrice(product, unit)
    const available = stockInUnits(product, unit)

    patchItem(item.key, {
      unit,
      unit_price: price,
      unit_cost: getUnitCost(product, unit),
      pills_per_unit: pillsPerUnit(product, unit),
      pack_per_unit: packPerUnit(product, unit),
      qty: Math.min(item.qty, Math.max(1, available)),
      amt: Number((price * Math.min(item.qty, Math.max(1, available))).toFixed(2)),
    })
  }

  const removeItem = (key) => setEditItems((prev) => prev.filter((it) => it.key !== key))

  const addProductToInvoice = (product) => {
    const existing = editItems.find(
      (it) => it.product_id === product.id && (it.unit || 'pack') === 'pack',
    )

    if (existing) {
      changeQty(existing, existing.qty + 1)
    } else {
      const price = Number(product.price || 0)
      setEditItems((prev) => [
        ...prev,
        {
          key: ++lineKeyRef.current,
          product_id: product.id,
          name: product.name,
          unit: 'pack',
          unit_price: price,
          unit_cost:
            Number.isFinite(Number(product.cost)) && Number(product.cost) > 0
              ? Number(product.cost)
              : null,
          pills_per_unit: pillsPerUnit(product, 'pack'),
          pack_per_unit: packPerUnit(product, 'pack'),
          qty: 1,
          amt: price,
        },
      ])
    }

    setProductQuery('')
  }

  const saveInvoice = async () => {
    if (!invoice) {
      return
    }

    const items = editItems
      .filter((it) => it.qty > 0)
      .map((it) => {
        return {
          product_id: it.product_id,
          name: it.name,
          unit_type: it.unit || 'pack',
          quantity: Number(it.qty),
          unit_price: Number(it.unit_price ?? 0),
          unit_cost: it.unit_cost ?? null,
          pills_per_unit: Number(it.pills_per_unit ?? 1),
          pack_per_unit: Number(it.pack_per_unit ?? 1),
          pack_pills: Number(_40[it.product_id]?.pack_pills || 0) || null,
          price: Number(it.unit_price ?? 0),
          manual_price: null,
        }
      })

    if (items.length === 0) {
      showToast('لا أصناف', 'لا يمكن حفظ فاتورة بدون أصناف.', 'error')
      return
    }

    const distributed = distributeDiscount(items, finalTotal)

    try {
      await db.updateSale(invoice.id, {
        items: distributed.items,
        subtotal: distributed.subtotal,
        tax: 0,
        total: distributed.total,
      })

      showToast(
        'تم تعديل الفاتورة',
        distributed.discount > 0
          ? `حدّثت الفاتورة ${invoiceLabel(invoice)} — الإجمالي ${formatNumber(distributed.total)} ₪ بعد خصم ${formatNumber(distributed.discount)} ₪.`
          : `حدّثت الفاتورة ${invoiceLabel(invoice)} — الإجمالي ${formatNumber(distributed.total)} ₪، وعُدّل المخزون تلقائياً.`,
      )

      setInvoice(null)
    } catch (err) {
      showToast('تعذر تعديل الفاتورة', err.message, 'error')
    }
  }

  const confirmReturn = async () => {
    setReturnBusy(true)

    try {
      const sale = await db.returnSale(invoice.id)
      setReturning(false)
      setInvoice(null)
      showToast(
        'تم إرجاع الفاتورة',
        `أعد للزبون ${formatNumber(sale.total)} ₪. رجعت الكميات للمخزون وأُزيلت الفاتورة من المبيعات والربح.`,
      )
    } catch (err) {
      showToast('تعذر إرجاع الفاتورة', err.message, 'error')
    } finally {
      setReturnBusy(false)
    }
  }

  const data = useLiveQuery(
    async () => {
      const allSales = await db.sales.toArray()
      const sales = allSales.filter((s) => !isReturned(s))
      const products = await getProductsWithStock()
      const productsById = Object.fromEntries(products.map((p) => [p.id, p]))
      const batches = await db.batches.filter((b) => b.quantity > 0).toArray()
      const openDay = (await db.daily.toArray()).find((d) => d.id === 'open')
      const todayStart = openDay?.day ? new Date(`${openDay.day}T00:00:00`) : new Date()
      todayStart.setHours(0, 0, 0, 0)
      const todaySales = sales.filter((s) => new Date(s.created_at) >= todayStart)
      const todayRevenue = todaySales.reduce((sum, s) => sum + Number(s.total || 0), 0)
      const invoiceCount = todaySales.length

      const todayProfit = todaySales.reduce((sum, s) => {
        for (const item of s.items || []) {
          sum += lineProfit(item, productsById[item.product_id])
        }

        return sum
      }, 0)

      const yesterdayStart = new Date(todayStart)
      yesterdayStart.setDate(todayStart.getDate() - 1)

      const yesterdaySales = sales.filter(
        (s) => new Date(s.created_at) >= yesterdayStart && new Date(s.created_at) < todayStart,
      )

      const prevRevenue = yesterdaySales.reduce((sum, s) => sum + Number(s.total || 0), 0)
      const lowStock = products
        .filter((p) => p.stock <= (p.low_stock_threshold ?? 2))
        .sort((a, b) => a.stock - b.stock)

      const expiring = batches
        .filter((b) => (new Date(b.expiry_date) - new Date()) / 86400000 <= 90)
        .sort((a, b) => new Date(a.expiry_date) - new Date(b.expiry_date))

      const recentSales = [...allSales]
        .sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        .slice(0, 4)

      const soldQty = {}

      for (const s of todaySales) {
        for (const item of s.items || []) {
          soldQty[item.product_id] = (soldQty[item.product_id] || 0) + item.quantity
        }
      }

      const topProducts = Object.entries(soldQty)
        .map(([id, qty]) => ({
          product: productsById[id],
          qty,
        }))
        .filter((row) => row.product)
        .sort((a, b) => b.qty - a.qty)
        .slice(0, 3)

      const expiringProducts = Object.fromEntries(
        expiring.map((b) => [b.product_id, productsById[b.product_id]]),
      )

      return {
        todayRevenue,
        todayProfit,
        invoiceCount,
        prevRevenue,
        lowStock,
        expiring,
        expiringProducts,
        recentSales,
        topProducts,
        products,
        sales: allSales,
        todayStart: new Date(todayStart),
      }
    },
    [],
    null,
  )

  const productMatches =
    invoice && editing
      ? (data?.products || [])
          .filter((p) => {
            const q = productQuery.trim().toLowerCase()

            if (q) {
              return (
                p.name.toLowerCase().includes(q) ||
                (p.scientific || '').toLowerCase().includes(q) ||
                (p.sku || '').toLowerCase().includes(q) ||
                (p.barcode || '').includes(q)
              )
            }

            return false
          })
          .slice(0, 8)
      : []

  const _40 = useMemo(
    () => Object.fromEntries((data?.products || []).map((p) => [p.id, p])),
    [data],
  )

  const invoiceProfit = useMemo(
    () =>
      invoice
        ? editing
          ? editGross
            ? editItems.reduce((sum, it) => {
                const product = _40[it.product_id]

                const unitCost =
                  (Number(it.unit_cost) > 0
                    ? Number(it.unit_cost)
                    : product
                      ? getUnitCost(product, it.unit || 'pack')
                      : null) || 0

                const amount = Number(it.amt || 0)
                const discountShare = editGross > 0 ? editDiscount * (amount / editGross) : 0

                return sum + amount - discountShare - unitCost * Number(it.qty || 1)
              }, 0)
            : 0
          : (invoice.items || []).reduce((sum, it) => {
              const qty = Number(it.quantity || 1)

              const gross =
                typeof it.manual_price == 'number' && Number.isFinite(it.manual_price)
                  ? Number(it.manual_price)
                  : Number(it.unit_price ?? it.price ?? 0) * qty

              const product = _40[it.product_id]

              const unitCost =
                (Number(it.unit_cost) > 0
                  ? Number(it.unit_cost)
                  : product
                    ? getUnitCost(product, it.unit_type || 'pack')
                    : null) || 0

              return sum + Math.max(0, gross - (Number(it.discount) || 0)) - unitCost * qty
            }, 0)
        : 0,
    [invoice, editing, editItems, editGross, editDiscount, _40],
  )

  const dayReport = useMemo(() => {
    if (daysAgo === null || !data?.sales) {
      return null
    }

    const byId = Object.fromEntries((data.products || []).map((p) => [p.id, p]))
    const start = new Date(data.todayStart)
    start.setDate(start.getDate() - daysAgo)
    const end = new Date(start)
    end.setDate(end.getDate() + 1)

    const daySales = data.sales
      .filter((s) => {
        const at = new Date(s.created_at)
        return at >= start && at < end
      })
      .sort((a, b) => new Date(a.created_at) - new Date(b.created_at))

    const counted = daySales.filter((s) => !isReturned(s))
    const revenue = counted.reduce((sum, s) => sum + Number(s.total || 0), 0)

    const profit = counted.reduce((sum, s) => {
      for (const item of s.items || []) {
        sum += lineProfit(item, byId[item.product_id])
      }

      return sum
    }, 0)

    const itemCount = counted.reduce((sum, s) => sum + (s.items || []).length, 0)

    return {
      start,
      end,
      dSales: daySales,
      revenue,
      profit,
      count: counted.length,
      counts: itemCount,
    }
  }, [daysAgo, data])

  if (!data) {
    return (
      <div className="flex items-center justify-center py-20">
        <span className="material-symbols-outlined text-primary animate-spin">
          progress_activity
        </span>
      </div>
    )
  }

  const batchRow = (b) => ({
    key: b.id,
    name: data.expiringProducts[b.product_id]?.name || 'صنف محذوف',
    detail: `${formatNumber(b.quantity)} علبة · ${formatExpiry(b.expiry_date)}`,
  })

  const alerts = [
    {
      title: 'أدوية منتهية الصلاحية',
      icon: 'event_busy',
      cls: 'bg-error-container text-on-error-container',
      rows: data.expiring.filter((b) => isExpired(b.expiry_date)).map(batchRow),
    },
    {
      title: 'تنتهي خلال 90 يوماً',
      icon: 'schedule',
      cls: 'bg-amber-100 text-amber-800',
      rows: data.expiring.filter((b) => !isExpired(b.expiry_date)).map(batchRow),
    },
    {
      title: 'أصناف ناقصة أو قاربت على النفاد',
      icon: 'inventory_2',
      cls: 'bg-error-container text-on-error-container',
      rows: data.lowStock.map((p) => ({
        key: p.id,
        name: p.name,
        detail: p.stock > 0 ? `باقي ${formatNumber(p.stock)} علبة` : 'نفد',
      })),
    },
  ].filter((alert) => alert.rows.length > 0)

  return (
    <div className="flex flex-col gap-space-lg p-space-md">
      <p className="text-body-lg text-on-surface-variant -mb-space-sm">
        {fullName ? `مرحباً ${fullName} · ` : ''}
        {formatDay(new Date())}
      </p>
      <BackupReminder />
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-space-sm" aria-label="إجراءات سريعة">
        {[
          { label: 'فاتورة بيع', icon: 'point_of_sale', path: '/pos', main: true },
          { label: 'مسح باركود', icon: 'barcode_scanner', path: '/pos', state: { autoScan: true } },
          { label: 'إضافة صنف', icon: 'add_box', path: '/inventory', state: { add: true } },
          { label: REPORTS_NAV.label, icon: REPORTS_NAV.icon, path: REPORTS_NAV.path },
        ].map((action) => (
          <button
            onClick={() => navigate(action.path, { state: action.state })}
            className={`min-h-[4rem] px-space-sm py-space-xs rounded-2xl shadow-sm flex items-center gap-space-sm text-right active:scale-[0.98] transition-transform ${action.main ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest text-on-surface'}`}
            key={action.label}
          >
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${action.main ? 'bg-on-primary/15' : 'bg-primary/10 text-primary'}`}
            >
              <span className="material-symbols-outlined text-[24px]">{action.icon}</span>
            </span>
            <span className="text-label-lg min-w-0">{action.label}</span>
          </button>
        ))}
      </section>
      <section className="bg-surface-container-lowest rounded-2xl shadow-sm p-space-md flex flex-col gap-space-md">
        <div className="flex flex-wrap items-end justify-between gap-space-xs">
          <div>
            <h2 className="text-body-md text-on-surface-variant">مبيعات اليوم</h2>
            <p className="text-[34px] leading-[48px] font-bold text-primary">
              {formatNumber(data.todayRevenue)} ₪
            </p>
          </div>
          <button
            onClick={() => setDaysAgo(0)}
            className="h-11 px-space-md rounded-xl bg-primary/10 text-primary text-label-lg flex items-center gap-1.5 active:scale-95 transition-transform"
          >
            <span className="material-symbols-outlined text-[20px]">calendar_month</span>
            سجل الأيام
          </button>
        </div>
        <dl className="grid grid-cols-3 gap-space-xs">
          {[
            {
              label: data.todayProfit >= 0 ? 'ربح اليوم' : 'خسارة اليوم',
              value: `${formatNumber(Math.abs(data.todayProfit))} ₪`,
              cls: data.todayProfit >= 0 ? 'text-secondary' : 'text-error',
            },
            { label: 'فواتير اليوم', value: data.invoiceCount, cls: 'text-on-surface' },
            {
              label: 'مبيعات أمس',
              value: `${formatNumber(data.prevRevenue)} ₪`,
              cls: 'text-on-surface',
            },
          ].map((item) => (
            <div
              className="flex flex-col p-space-sm rounded-xl bg-surface-container-low min-w-0"
              key={item.label}
            >
              <dt className="text-body-sm text-on-surface-variant">{item.label}</dt>
              <dd className={`text-body-lg font-bold break-words ${item.cls}`}>{item.value}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="flex flex-col gap-space-sm">
        <h2 className="text-headline-sm font-bold text-on-surface">يحتاج انتباهك</h2>
        {alerts.length === 0 ? (
          <div className="bg-surface-container-lowest rounded-2xl p-space-md shadow-sm flex items-center gap-space-sm">
            <span className="w-10 h-10 rounded-xl bg-secondary/15 flex items-center justify-center text-secondary shrink-0">
              <span className="material-symbols-outlined text-[22px]">verified</span>
            </span>
            <span className="text-body-md text-on-surface-variant">
              لا يوجد صنف ناقص أو قريب من انتهاء الصلاحية.
            </span>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-space-sm">
            {alerts.map((alert) => (
              <button
                onClick={() => setPreview(alert)}
                className="bg-surface-container-lowest rounded-2xl p-space-sm shadow-sm flex items-center gap-space-sm text-right hover:bg-surface-container-low transition-colors"
                key={alert.title}
              >
                <span
                  className={`min-w-[2.75rem] h-11 px-1 rounded-xl flex items-center justify-center text-headline-sm font-bold shrink-0 ${alert.cls}`}
                >
                  {alert.rows.length}
                </span>
                <span className="flex flex-col min-w-0 flex-1">
                  <span className="text-label-lg text-on-surface">{alert.title}</span>
                  <span className="text-body-sm text-on-surface-variant line-clamp-2">
                    {Array.from(new Set(alert.rows.map((row) => row.name)))
                      .slice(0, 3)
                      .join('، ')}
                  </span>
                </span>
                <span className="material-symbols-outlined text-[20px] text-outline shrink-0">
                  chevron_left
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
      <Modal
        open={daysAgo !== null}
        onClose={() => setDaysAgo(null)}
        title="سجل المبيعات"
        subtitle={dayReport ? formatDay(dayReport.start) : ''}
        icon="event"
        iconClass="bg-primary/10 text-primary"
        footer={
          <button
            onClick={() => setDaysAgo(null)}
            className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
          >
            <span className="material-symbols-outlined text-[18px]">check</span>تم
          </button>
        }
      >
        <div className="flex gap-2 overflow-x-auto pb-1">
          {dayOptions.map((option) => (
            <button
              onClick={() => setDaysAgo(option.n)}
              className={`shrink-0 px-4 h-10 rounded-full text-label-md font-semibold transition-all ${daysAgo === option.n ? 'bg-primary text-on-primary shadow-xs' : 'bg-surface-container-high text-on-surface-variant active:scale-95'}`}
              key={option.n}
            >
              {option.label}
            </button>
          ))}
        </div>
        {dayReport && (
          <>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setDaysAgo((n) => n + 1)}
                className="h-11 px-3 rounded-lg bg-surface-container-high text-on-surface text-label-md flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
              >
                <span className="material-symbols-outlined text-[16px]">chevron_right</span>السابق
              </button>
              <div className="flex-1 text-center font-label-md text-label-md text-on-surface font-bold">
                {formatDay(dayReport.start)}
              </div>
              <button
                onClick={() => setDaysAgo((n) => (n > 0 ? n - 1 : 0))}
                disabled={daysAgo === 0}
                className="h-11 px-3 rounded-lg bg-surface-container-high text-on-surface text-label-md flex items-center gap-1 shrink-0 active:scale-95 transition-transform disabled:opacity-40"
              >
                التالي<span className="material-symbols-outlined text-[16px]">chevron_left</span>
              </button>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="bg-surface-container-low rounded-xl p-2.5 flex flex-col gap-0.5">
                <span className="font-label-sm text-label-sm text-on-surface-variant">مبيعات</span>
                <span className="font-label-lg text-label-lg font-bold text-on-surface">
                  {formatNumber(dayReport.revenue)} ₪
                </span>
              </div>
              <div className="bg-surface-container-low rounded-xl p-2.5 flex flex-col gap-0.5">
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  صافي الربح
                </span>
                <span
                  className={`font-label-lg text-label-lg font-bold ${dayReport.profit >= 0 ? 'text-secondary' : 'text-error'}`}
                >
                  {formatNumber(dayReport.profit)} ₪
                </span>
              </div>
              <div className="bg-surface-container-low rounded-xl p-2.5 flex flex-col gap-0.5">
                <span className="font-label-sm text-label-sm text-on-surface-variant">فواتير</span>
                <span className="font-label-lg text-label-lg font-bold text-on-surface">
                  {dayReport.count}
                </span>
              </div>
            </div>
            {dayReport.dSales.length === 0 ? (
              <div className="rounded-xl bg-surface-container-low/60 p-4 flex flex-col items-center gap-1 text-center">
                <span className="material-symbols-outlined text-[28px] text-on-surface-variant">
                  event_busy
                </span>
                <span className="font-label-md text-label-md text-on-surface-variant">
                  لا فواتير بهذا اليوم
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-1.5">
                {dayReport.dSales.map((sale) => {
                  return (
                    <button
                      onClick={() => openInvoice(sale)}
                      className="flex items-center justify-between gap-2 rounded-xl bg-surface-container-lowest px-3 py-2.5 border border-surface-container/60 hover:bg-surface-container transition-colors text-right"
                      key={sale.id}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-8 h-8 rounded-lg bg-tertiary-fixed/50 text-tertiary flex items-center justify-center shrink-0">
                          <span className="material-symbols-outlined text-[16px]">receipt</span>
                        </span>
                        <div className="flex flex-col min-w-0">
                          <span className="font-label-sm text-label-sm font-semibold text-on-surface truncate">
                            فاتورة {invoiceLabel(sale)}
                          </span>
                          <span className="font-label-sm text-label-sm text-on-surface-variant">
                            {formatTime(sale.created_at)} · عدد الأصناف: {sale.items?.length || 0}
                            {isReturned(sale) && <b className="text-error"> • مرتجعة</b>}
                          </span>
                        </div>
                      </div>
                      <span className="font-label-md text-label-md font-bold text-on-surface">
                        {formatNumber(sale.total)} ₪
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </>
        )}
      </Modal>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-space-lg items-start">
        <section className="flex flex-col gap-space-sm min-w-0">
          <div className="flex items-center justify-between gap-space-sm">
            <h2 className="text-headline-sm font-bold text-on-surface">آخر الفواتير</h2>
            <button
              onClick={() => setDaysAgo(0)}
              className="h-10 px-space-sm text-label-lg text-primary shrink-0"
            >
              عرض الكل
            </button>
          </div>
          {data.recentSales.length === 0 ? (
            <div className="bg-surface-container-lowest rounded-2xl shadow-sm p-space-md flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-[32px] text-outline shrink-0">
                receipt_long
              </span>
              <p className="text-body-md text-on-surface-variant">
                لا توجد فواتير بعد. اضغط «فاتورة بيع» لتسجيل أول عملية.
              </p>
            </div>
          ) : (
            <div className="bg-surface-container-lowest rounded-2xl shadow-sm divide-y divide-outline-variant/40 overflow-hidden">
              {data.recentSales.map((sale) => (
                <button
                  onClick={() => openInvoice(sale)}
                  className="w-full flex items-center justify-between gap-space-sm px-space-md py-space-sm text-right hover:bg-surface-container-low transition-colors"
                  key={sale.id}
                >
                  <span className="flex flex-col min-w-0">
                    <span className="text-label-lg text-on-surface flex flex-wrap items-center gap-x-2">
                      فاتورة {invoiceLabel(sale)}
                      {isReturned(sale) && (
                        <span className="text-label-md px-2 rounded-full bg-error-container text-on-error-container">
                          مرتجعة
                        </span>
                      )}
                    </span>
                    <span className="text-body-sm text-on-surface-variant line-clamp-1">
                      {timeAgo(sale.created_at)} ·{' '}
                      {(sale.items || []).map((it) => it.name).join('، ')}
                    </span>
                  </span>
                  <span
                    className={`text-body-lg font-bold shrink-0 ${isReturned(sale) ? 'text-on-surface-variant line-through' : 'text-primary'}`}
                  >
                    {formatNumber(sale.total)} ₪
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
        {data.topProducts.length > 0 && (
          <section className="flex flex-col gap-space-sm min-w-0">
            <h2 className="text-headline-sm font-bold text-on-surface min-h-[2.5rem] flex items-center">
              الأكثر مبيعاً اليوم
            </h2>
            <div className="bg-surface-container-lowest rounded-2xl shadow-sm divide-y divide-outline-variant/40">
              {data.topProducts.map(({ product, qty }) => (
                <div
                  className="flex items-center justify-between gap-space-sm px-space-md py-space-sm"
                  key={product.id}
                >
                  <div className="flex flex-col min-w-0">
                    <span className="text-label-lg text-on-surface break-words">
                      {product.name}
                    </span>
                    <span className="text-body-sm text-on-surface-variant">
                      الباقي {formatNumber(product.stock)} علبة
                    </span>
                  </div>
                  <span className="text-label-lg text-secondary shrink-0">بيع منه {qty}</span>
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.title || ''}
        icon={preview?.icon}
        iconClass={preview?.cls}
        footer={
          <button
            onClick={() => navigate('/inventory')}
            className="flex-1 h-12 rounded-xl bg-primary text-on-primary text-label-lg"
          >
            فتح المخزون
          </button>
        }
      >
        <div className="flex flex-col divide-y divide-outline-variant/40">
          {preview?.rows.map((row) => (
            <div
              className="py-space-sm flex items-start justify-between gap-space-sm"
              key={row.key}
            >
              <span className="text-label-lg text-on-surface min-w-0 break-words">{row.name}</span>
              <span className="text-body-sm text-on-surface-variant text-left shrink-0 max-w-[55%]">
                {row.detail}
              </span>
            </div>
          ))}
        </div>
      </Modal>
      <Modal
        open={!!invoice}
        onClose={() => setInvoice(null)}
        title={invoice ? `${editing ? 'تعديل ' : ''}الفاتورة ${invoiceLabel(invoice)}` : ''}
        subtitle={
          invoice
            ? `${formatDateTime(invoice.created_at)}${editing ? ' · عدّل الكميات والوحدة ثم احفظ' : ` · عدد الأصناف: ${invoice.items?.length || 0}${paymentLabel(invoice.payment_method) ? ` · الدفع: ${paymentLabel(invoice.payment_method)}` : ''}`}`
            : ''
        }
        icon="receipt_long"
        iconClass="bg-secondary-container/40 text-on-secondary-container"
        footer={
          editing ? (
            <>
              <button
                onClick={() => openInvoice(invoice)}
                className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
              >
                إلغاء
              </button>
              <button
                onClick={saveInvoice}
                className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
              >
                <span className="material-symbols-outlined text-[18px]">save</span>حفظ التعديلات
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setInvoice(null)}
                className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
              >
                إغلاق
              </button>
              {!isReturned(invoice) && (
                <>
                  <button
                    type="button"
                    onClick={() => setReturning(true)}
                    className="h-12 px-4 rounded-xl bg-error-container text-on-error-container font-label-lg text-label-lg font-semibold flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                  >
                    <span className="material-symbols-outlined text-[18px]">undo</span>إرجاع
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      setEditing(true)
                    }}
                    className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>تعديل
                    الفاتورة
                  </button>
                </>
              )}
            </>
          )
        }
      >
        <div className="flex flex-col gap-space-sm">
          {isReturned(invoice) && (
            <div className="bg-error-container/40 rounded-xl p-space-sm font-label-md text-label-md text-on-error-container font-semibold">
              فاتورة مرتجعة في {formatDateTime(invoice.returned_at)} — لا تُحسب في المبيعات والربح.
            </div>
          )}
          {editing && (
            <div className="relative">
              <span className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-on-surface-variant">
                <span className="material-symbols-outlined text-[20px]">search</span>
              </span>
              <input
                className="w-full h-11 bg-surface-container-low text-on-surface pr-10 pl-4 rounded-xl text-body-sm font-body-sm shadow-sm outline-none placeholder:text-outline"
                placeholder="ابحث عن صنف لإضافته"
                value={productQuery}
                onChange={(e) => setProductQuery(e.target.value)}
              />
            </div>
          )}
          {editing && productQuery.trim() && productMatches.length === 0 && (
            <div className="bg-surface-container-low rounded-xl p-3 text-center text-on-surface-variant font-body-sm text-body-sm">
              لا توجد منتجات مطابقة للبحث.
            </div>
          )}
          {editing && productMatches.length > 0 && (
            <div className="bg-surface-container-low rounded-xl p-1 flex flex-col">
              {productMatches.map((p) => (
                <button
                  onClick={() => addProductToInvoice(p)}
                  className="flex items-center justify-between p-2 rounded-lg hover:bg-surface-container transition-colors"
                  key={p.id}
                >
                  <span className="font-label-md text-label-md font-semibold text-on-surface truncate">
                    {p.name}
                  </span>
                  <span className="font-label-sm text-label-sm text-primary font-bold shrink-0">
                    {formatNumber(p.price)} ₪ · متاح {formatNumber(p.stock)}
                  </span>
                </button>
              ))}
            </div>
          )}
          {editing ? (
            <div className="flex flex-col gap-2">
              {editItems.map((item) => {
                const product = _40[item.product_id]

                const units =
                  product && availableUnits(product).length > 1 ? availableUnits(product) : null

                return (
                  <div
                    className="flex flex-col gap-2 p-space-sm bg-surface-container-low rounded-xl"
                    key={item.key}
                  >
                    <div className="flex items-center justify-between gap-space-xs">
                      <span className="text-label-lg text-on-surface break-words min-w-0">
                        {item.name}
                      </span>
                      <span className="font-label-md text-label-md text-primary font-bold shrink-0">
                        {formatNumber(item.amt)} ₪
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="flex items-center bg-surface-container-lowest rounded-lg px-1 py-0.5 shadow-sm">
                        <button
                          onClick={() => changeQty(item, item.qty - 1)}
                          className="w-10 h-10 rounded-lg bg-surface-container text-on-surface flex items-center justify-center active:scale-95 text-lg"
                        >
                          -
                        </button>
                        <span className="w-7 text-center font-label-md text-label-md font-bold text-on-surface">
                          {item.qty}
                        </span>
                        <button
                          onClick={() => changeQty(item, item.qty + 1)}
                          className="w-10 h-10 rounded-lg bg-primary text-on-primary flex items-center justify-center active:scale-95 text-lg"
                        >
                          +
                        </button>
                      </div>
                      {units ? (
                        <div className="order-last w-full flex flex-wrap items-center gap-1">
                          {units.map((unit) => {
                            const selected = (item.unit || 'pack') === unit

                            return (
                              <button
                                onClick={() => changeUnit(item, unit)}
                                className={`h-10 px-2.5 rounded-lg text-label-md font-semibold flex items-center gap-1 whitespace-nowrap transition-all ${selected ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-lowest text-on-surface-variant'}`}
                                key={unit}
                              >
                                {unitLabel(unit)}
                                <span
                                  className={selected ? 'opacity-90' : 'text-primary font-bold'}
                                >
                                  {formatNumber(getUnitPrice(product, unit))}
                                </span>
                              </button>
                            )
                          })}
                        </div>
                      ) : (
                        <span className="flex-1 font-label-sm text-label-sm text-on-surface-variant">
                          {unitLabel(item.unit)} • {formatNumber(item.unit_price)} ₪ / وحدة
                        </span>
                      )}
                      <button
                        onClick={() => removeItem(item.key)}
                        aria-label="حذف الصنف"
                        className="mr-auto w-10 h-10 rounded-lg bg-error-container/40 text-error flex items-center justify-center active:scale-95 transition-transform"
                      >
                        <span className="material-symbols-outlined text-[16px]">delete</span>
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {(invoice?.items || []).map((item, index) => (
                <div
                  className="flex flex-col gap-1.5 p-space-sm bg-surface-container-low rounded-xl"
                  key={`${item.product_id}-${index}`}
                >
                  <div className="flex items-center justify-between">
                    <div className="flex flex-col min-w-0">
                      <span className="text-label-lg text-on-surface break-words min-w-0">
                        {item.name}
                      </span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">
                        {typeof item.manual_price == 'number'
                          ? `سعر يدوي: ${formatNumber(item.manual_price)} ₪`
                          : `${item.quantity} ${itemUnitLabel(item)} × ${formatNumber(item.unit_price ?? item.price)} ₪`}
                        {Number(item.discount) > 0 && (
                          <span className="text-error"> • خصم {formatNumber(item.discount)} ₪</span>
                        )}
                      </span>
                    </div>
                    <span className="font-label-md text-label-md text-primary font-bold shrink-0">
                      {formatNumber(itemNet(item))} ₪
                    </span>
                  </div>
                  {(() => {
                    const qty = Number(item.quantity || 1)
                    const product = _40[item.product_id]

                    const unitCost =
                      (Number(item.unit_cost) > 0
                        ? Number(item.unit_cost)
                        : product
                          ? getUnitCost(product, item.unit_type || 'pack')
                          : null) || 0

                    const profitBefore =
                      (typeof item.manual_price == 'number' && Number.isFinite(item.manual_price)
                        ? Number(item.manual_price)
                        : Number(item.unit_price ?? item.price ?? 0) * qty) -
                      unitCost * qty

                    const profitAfter = itemNet(item) - unitCost * qty

                    return (
                      <div className="flex flex-wrap gap-1.5">
                        <span
                          className={`px-2 py-1 rounded-lg bg-surface-container-lowest font-label-sm text-label-sm flex items-center gap-1 ${unitCost > 0 ? 'text-on-surface-variant' : 'text-outline'}`}
                        >
                          <span className="material-symbols-outlined text-[14px] text-outline">
                            payments
                          </span>
                          التكلفة:{' '}
                          <b className={unitCost > 0 ? 'text-on-surface' : 'text-outline'}>
                            {unitCost > 0 ? `${formatNumber(unitCost)} ₪` : 'غير محددة'}
                          </b>
                        </span>
                        {Number(item.discount) > 0 && (
                          <span className="px-2 py-1 rounded-lg bg-error-container/40 font-label-sm text-label-sm text-error font-semibold flex items-center gap-1">
                            <span className="material-symbols-outlined text-[14px]">percent</span>
                            خصم − {formatNumber(item.discount)} ₪
                          </span>
                        )}
                        <span
                          className={`px-2 py-1 rounded-lg font-label-sm text-label-sm font-bold flex items-center gap-1 ${profitAfter >= 0 ? 'bg-secondary-container/50 text-secondary' : 'bg-error-container/50 text-error'}`}
                        >
                          <span className="material-symbols-outlined text-[14px]">trending_up</span>
                          {Number(item.discount) > 0 ? 'الربح بعد الخصم' : 'الربح'}:{' '}
                          {formatNumber(profitAfter)} ₪
                        </span>
                        {Number(item.discount) > 0 && (
                          <span className="px-2 py-1 rounded-lg bg-surface-container-lowest font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                            قبل الخصم:{' '}
                            <b className="text-on-surface">{formatNumber(profitBefore)} ₪</b>
                          </span>
                        )}
                      </div>
                    )
                  })()}
                </div>
              ))}
            </div>
          )}
          <div className="bg-surface-container-high/60 rounded-xl p-space-sm flex flex-col gap-1">
            <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface-variant">
              <span>المجموع قبل الخصم</span>
              <span>{formatNumber(editing ? editGross : invoice?.subtotal || 0)} ₪</span>
            </div>
            {editing && (
              <div className="flex flex-col gap-1 bg-surface-container-low rounded-lg p-2">
                <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                  المبلغ النهائي (₪)، يتغير مع الأصناف ويمكنك كتابة غيره
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={formatNumber(editGross)}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-lowest text-body-lg font-bold text-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={itemsChanged ? String(finalTotal) : editTotal}
                  onChange={(e) => changeTotal(e.target.value)}
                />
              </div>
            )}
            {(editing ? editDiscount : invoice?.discount || 0) > 0 && (
              <div className="flex items-center justify-between font-label-sm text-label-sm text-error font-semibold">
                <span>الخصم الممنوح</span>
                <span>− {formatNumber(editing ? editDiscount : invoice?.discount || 0)} ₪</span>
              </div>
            )}
            <div
              className={`flex items-center justify-between font-label-md text-label-md font-bold ${invoiceProfit >= 0 ? 'text-secondary' : 'text-error'}`}
            >
              <span className="flex items-center gap-1">
                <span className="material-symbols-outlined text-[18px]">savings</span>صافي ربح
                الفاتورة
                {(editing ? editDiscount : invoice?.discount || 0) > 0 && (
                  <span className="font-label-sm text-label-sm text-on-surface-variant font-normal">
                    (بعد الخصم)
                  </span>
                )}
              </span>
              <span>{formatNumber(invoiceProfit)} ₪</span>
            </div>
            <div className="flex items-center justify-between font-headline-sm text-headline-sm text-primary font-bold">
              <span>الإجمالي النهائي</span>
              <span>{formatNumber(editing ? finalTotal : invoice?.total || 0)} ₪</span>
            </div>
          </div>
        </div>
      </Modal>
      <Modal
        open={returning && !!invoice}
        onClose={() => setReturning(false)}
        title="إرجاع الفاتورة كاملة"
        subtitle={invoice ? `الفاتورة ${invoiceLabel(invoice)}` : ''}
        icon="undo"
        iconClass="bg-error-container/40 text-error"
        footer={
          <>
            <button
              onClick={() => setReturning(false)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={confirmReturn}
              disabled={returnBusy}
              className="flex-1 h-12 rounded-xl bg-error text-on-error font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">undo</span>تأكيد الإرجاع
            </button>
          </>
        }
      >
        <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed">
          ستعيد للزبون <b className="text-on-surface">{formatNumber(invoice?.total || 0)} ₪</b>،
          وترجع كل الأصناف إلى المخزون. تبقى الفاتورة في السجل بعلامة «مرتجعة»، ولا يمكن التراجع عن
          الإرجاع. لإرجاع جزء من الفاتورة فقط استخدم «تعديل الفاتورة».
        </p>
      </Modal>
    </div>
  )
}
