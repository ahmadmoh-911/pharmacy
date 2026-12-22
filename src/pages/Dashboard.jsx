import { useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import BackupReminder from '../components/BackupReminder'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { REPORTS_NAV, paymentLabel } from '../lib/constants'
import { formatNumber } from '../lib/format'
import { categoryIcon, getProductsWithStock } from '../lib/stock'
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
      label: 'قبل يوم',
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
      const prevCount = yesterdaySales.length

      const prevProfit = yesterdaySales.reduce((sum, s) => {
        for (const item of s.items || []) {
          sum += lineProfit(item, productsById[item.product_id])
        }

        return sum
      }, 0)

      const weekStart = new Date(todayStart)
      weekStart.setDate(todayStart.getDate() - 7)

      const weekSales = sales.filter(
        (s) => new Date(s.created_at) >= weekStart && new Date(s.created_at) < todayStart,
      )

      const avgDailyRevenue =
        weekSales.length > 0 ? weekSales.reduce((sum, s) => sum + Number(s.total || 0), 0) / 7 : 0

      const lowStock = products
        .filter((p) => p.stock <= (p.low_stock_threshold ?? 2))
        .sort((a, b) => a.stock - b.stock)

      const expiring = batches
        .filter((b) => (new Date(b.expiry_date) - new Date()) / 86400000 <= 90)
        .sort((a, b) => new Date(a.expiry_date) - new Date(b.expiry_date))
        .slice(0, 6)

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
        prevCount,
        prevProfit,
        avgDailyRevenue,
        lowStock,
        expiring,
        expiringProducts,
        recentSales,
        topProducts,
        products,
        totalProducts: products.length,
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

  const alertCount = useMemo(
    () => (data?.expiring.length || 0) + (data?.lowStock.length || 0),
    [data],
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

  const expiringNames = Array.from(
    new Set(
      data.expiring
        .map((b) => {
          return data.expiringProducts?.[b.product_id]?.name
        })
        .filter(Boolean),
    ),
  )

  const lowStockNames = data.lowStock.map((p) => p.name)

  const expiringText = data.expiring.map((b) => {
    const product = data.expiringProducts[b.product_id]
    return `${product?.name || 'صنف'} (${formatNumber(b.quantity)} عبوة) — ${b.batch_number}`
  }).join(`
`)

  const lowStockText = data.lowStock
    .slice(0, 6)
    .map((p) => `${p.name} (${formatNumber(p.stock)} علبة)`).join(`
`)

  const percentChange = (current, previous) =>
    previous > 0 ? ((current - previous) / previous) * 100 : current > 0 ? 100 : 0

  const revenueChange = percentChange(data.todayRevenue, data.prevRevenue)
  const profitChange = percentChange(data.todayProfit, data.prevProfit)
  const formatPercent = (value) => `${value >= 0 ? '+' : ''}${Math.round(value)}%`

  const revenueBar =
    data.avgDailyRevenue > 0
      ? Math.min(100, (data.todayRevenue / data.avgDailyRevenue) * 100)
      : data.todayRevenue > 0
        ? 6
        : 0

  const invoiceBar =
    data.prevCount > 0
      ? Math.min(100, (data.invoiceCount / data.prevCount) * 100)
      : data.invoiceCount > 0
        ? Math.min(100, Math.max(6, data.invoiceCount * 10))
        : 0

  const profitBar =
    data.todayRevenue > 0
      ? Math.min(100, Math.max(4, (data.todayProfit / data.todayRevenue) * 100))
      : 0

  const showPreview = (title, body) =>
    setPreview({
      title,
      body,
    })

  return (
    <div className="flex flex-col gap-space-md p-space-md">
      <section className="flex items-center justify-between bg-surface-container-lowest p-space-md rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 border border-surface-container/60">
        <div className="flex items-center gap-space-sm min-w-0">
          <div className="relative w-12 h-12 rounded-2xl overflow-hidden bg-primary-container/20 flex-shrink-0 shadow-sm flex items-center justify-center text-primary">
            <span className="material-symbols-outlined text-[26px] text-primary">person</span>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-headline-sm text-headline-sm text-on-surface font-bold truncate">
              {fullName ? `مرحباً، ${fullName}` : 'مرحباً'} 👋
            </span>
            <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
              {formatDay(new Date())}
            </span>
          </div>
        </div>
      </section>
      <BackupReminder />
      <section className="flex flex-col gap-space-sm">
        <div className="flex items-center justify-between px-space-xs">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-primary text-[20px]">warning</span>
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
              تنبيهات حرجة
            </h2>
          </div>
          <span className="bg-error-container text-on-error-container font-label-sm text-label-sm px-2.5 py-0.5 rounded-full font-bold shadow-xs">
            {alertCount} إجراءات عاجلة
          </span>
        </div>
        {data.expiring.length > 0 && (
          <div className="relative overflow-hidden bg-surface-container-lowest rounded-2xl p-space-md shadow-sm border border-surface-container/60 hover:shadow-md transition-all duration-300 flex flex-col gap-space-sm">
            <div className="absolute top-0 right-0 w-1.5 h-full bg-tertiary-container" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex items-start gap-space-sm min-w-0">
                <div className="w-10 h-10 rounded-xl bg-surface-container-high flex items-center justify-center flex-shrink-0 text-tertiary shadow-xs">
                  <span className="material-symbols-outlined text-[24px]">event_busy</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-label-lg text-label-lg text-on-surface font-bold">
                    {data.expiring.find((b) => new Date(b.expiry_date) < new Date())
                      ? 'أدوية تجاوزت تاريخ الصلاحية'
                      : 'أدوية أوشكت صلاحيتها على الانتهاء'}
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                    {expiringNames.slice(0, 2).join('، ') || 'دفعات'} تنتهي خلال 90 يوماً
                  </span>
                </div>
              </div>
              <button
                onClick={() => showPreview('صلاحيات الأدوية (90 يوماً)', expiringText)}
                className="px-3 py-1.5 rounded-xl bg-surface-container text-tertiary font-label-md text-label-md font-semibold hover:bg-surface-variant active:scale-95 transition-all flex items-center gap-1 flex-shrink-0 shadow-xs"
              >
                <span>معاينة</span>
                <span className="material-symbols-outlined text-[16px]">chevron_left</span>
              </button>
            </div>
          </div>
        )}
        {data.lowStock.length > 0 && (
          <div className="relative overflow-hidden bg-surface-container-lowest rounded-2xl p-space-md shadow-sm border border-surface-container/60 hover:shadow-md transition-all duration-300 flex flex-col gap-space-sm">
            <div className="absolute top-0 right-0 w-1.5 h-full bg-error" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex items-start gap-space-sm min-w-0">
                <div className="w-10 h-10 rounded-xl bg-surface-container-high flex items-center justify-center flex-shrink-0 text-error shadow-xs">
                  <span className="material-symbols-outlined text-[24px]">priority_high</span>
                </div>
                <div className="flex flex-col min-w-0">
                  <span className="font-label-lg text-label-lg text-on-surface font-bold">
                    {data.lowStock.length} أصناف قاربت على النفاد
                  </span>
                  <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                    {lowStockNames.slice(0, 2).join('، ') || ''} بحاجة لتوريد عاجل
                  </span>
                </div>
              </div>
              <button
                onClick={() => showPreview('أصناف المخزون المنخفض', lowStockText)}
                className="px-3 py-1.5 rounded-xl bg-surface-container text-error font-label-md text-label-md font-semibold hover:bg-surface-variant active:scale-95 transition-all flex items-center gap-1 flex-shrink-0 shadow-xs"
              >
                <span>معاينة</span>
                <span className="material-symbols-outlined text-[16px]">chevron_left</span>
              </button>
            </div>
          </div>
        )}
        {alertCount === 0 && (
          <div className="bg-surface-container-lowest rounded-2xl p-space-md shadow-sm border border-surface-container/60 flex items-center gap-space-sm">
            <span className="w-10 h-10 rounded-xl bg-secondary-container/40 flex items-center justify-center text-secondary">
              <span className="material-symbols-outlined text-[22px]">verified</span>
            </span>
            <div className="flex flex-col min-w-0">
              <span className="font-label-lg text-label-lg font-bold text-on-surface">
                لا توجد تنبيهات عاجلة
              </span>
              <span className="font-body-sm text-body-sm text-on-surface-variant">
                المخزون والصلاحيات ضمن الحدود الآمنة.
              </span>
            </div>
          </div>
        )}
      </section>
      <section className="flex flex-col gap-space-sm">
        <div className="flex items-center justify-between px-space-xs">
          <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
            مؤشرات الأداء الحيوية
          </h2>
          <span className="font-label-sm text-label-sm text-on-surface-variant">
            تحديث فوري تلقائي
          </span>
        </div>
        <div className="grid grid-cols-2 gap-space-sm">
          <div
            onClick={() => setDaysAgo(0)}
            title="اضغط لاستعراض مبيعات أي يوم سابق"
            className="cursor-pointer bg-surface-container-lowest p-space-md rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 border border-surface-container/60 flex flex-col justify-between active:scale-[0.99]"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">payments</span>
              </span>
              <div
                title={
                  data.prevRevenue > 0
                    ? `أمس: ${formatNumber(data.prevRevenue)} ₪ — هذا البار يعكس المبيعات الفعلية مقابل متوسط الأيام السابقة`
                    : 'قارن مع أمس أولاً — إن سجّلت مبيعات اليوم يبدو البار من البيانات الحقيقية'
                }
                className="flex items-center gap-0.5 text-secondary font-label-sm text-label-sm font-bold bg-secondary-container/40 px-2 py-0.5 rounded-full"
              >
                <span className="material-symbols-outlined text-[14px]">
                  {revenueChange >= 0 ? 'trending_up' : 'trending_down'}
                </span>
                <span dir="ltr">{formatPercent(revenueChange)}</span>
              </div>
            </div>
            <div>
              <span className="font-body-sm text-body-sm text-on-surface-variant block">
                مبيعات اليوم الإجمالية
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold">
                  {formatNumber(data.todayRevenue)}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                  ₪
                </span>
              </div>
            </div>
            <div
              className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden"
              title={`مبيعات اليوم ${Math.round(revenueBar)}% من متوسط الأيام السبعة الماضية`}
            >
              <div
                className="bg-primary h-full rounded-full transition-all duration-700"
                style={{
                  width: `${Math.max(0, Math.min(100, revenueBar || 0))}%`,
                }}
              />
            </div>
          </div>
          <div
            onClick={() => setDaysAgo(0)}
            title="اضغط لاستعراض فواتير أي يوم سابق"
            className="cursor-pointer bg-surface-container-lowest p-space-md rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 border border-surface-container/60 flex flex-col justify-between active:scale-[0.99]"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="w-9 h-9 rounded-xl bg-tertiary-fixed text-on-tertiary-fixed-variant flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">receipt</span>
              </span>
              <span
                title={
                  data.prevCount > 0
                    ? `أمس: ${data.prevCount} فاتورة`
                    : 'لا يوجد سجل للفواتير بأمس — النسبة تُحسب عند وجود مقارن'
                }
                className="font-label-sm text-label-sm text-tertiary font-semibold bg-tertiary-fixed/50 px-2 py-0.5 rounded-full"
              >
                {data.prevCount > 0
                  ? `${Math.round((data.invoiceCount / data.prevCount) * 100)}% من أمس`
                  : 'اليوم'}
              </span>
            </div>
            <div>
              <span className="font-body-sm text-body-sm text-on-surface-variant block">
                فواتير البيع
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold">
                  {data.invoiceCount}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                  فاتورة
                </span>
              </div>
            </div>
            <div
              className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden"
              title={`فواتير اليوم ${Math.round(invoiceBar)}% من فواتير الأمس`}
            >
              <div
                className="bg-tertiary h-full rounded-full transition-all duration-700"
                style={{
                  width: `${Math.max(0, Math.min(100, invoiceBar || 0))}%`,
                }}
              />
            </div>
          </div>
          <div
            onClick={() => setDaysAgo(0)}
            title="اضغط لاستعراض ربح أي يوم سابق"
            className="cursor-pointer bg-surface-container-lowest p-space-md rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 border border-surface-container/60 flex flex-col justify-between active:scale-[0.99]"
          >
            <div className="flex items-center justify-between mb-2">
              <span className="w-9 h-9 rounded-xl bg-secondary-container/40 text-secondary flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">savings</span>
              </span>
              <div
                title={
                  data.prevProfit > 0
                    ? `ربح أمس: ${formatNumber(data.prevProfit)} ₪`
                    : 'لا يوجد ربح محسوب بالأمس للقياس'
                }
                className="flex items-center gap-0.5 text-secondary font-label-sm text-label-sm font-bold bg-secondary-container/40 px-2 py-0.5 rounded-full"
              >
                <span className="material-symbols-outlined text-[14px]">
                  {profitChange >= 0 ? 'trending_up' : 'trending_down'}
                </span>
                <span dir="ltr">{formatPercent(profitChange)}</span>
              </div>
            </div>
            <div>
              <span className="font-body-sm text-body-sm text-on-surface-variant block">
                صافي الربح اليوم
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold">
                  {formatNumber(data.todayProfit)}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                  ₪
                </span>
              </div>
            </div>
            <div
              className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden"
              title={`هامش الربح الحقيقي اليوم: ${Math.round(profitBar)}% من إيرادات اليوم`}
            >
              <div
                className="bg-secondary h-full rounded-full transition-all duration-700"
                style={{
                  width: `${Math.max(0, Math.min(100, profitBar || 0))}%`,
                }}
              />
            </div>
          </div>
          <div className="bg-surface-container-lowest p-space-md rounded-2xl shadow-sm hover:shadow-md transition-all duration-300 border border-surface-container/60 flex flex-col justify-between">
            <div className="flex items-center justify-between mb-2">
              <span className="w-9 h-9 rounded-xl bg-error-container/50 text-on-error-container flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px]">inventory_2</span>
              </span>
              <span className="font-label-sm text-label-sm text-error font-semibold bg-error-container/50 px-2 py-0.5 rounded-full">
                عاجل
              </span>
            </div>
            <div>
              <span className="font-body-sm text-body-sm text-on-surface-variant block">
                تنبيهات المخزون
              </span>
              <div className="flex items-baseline gap-1 mt-0.5">
                <span className="font-headline-lg-mobile text-headline-lg-mobile text-on-surface font-bold">
                  {alertCount}
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant font-medium">
                  صنف
                </span>
              </div>
            </div>
            <div className="w-full bg-surface-container-high h-1.5 rounded-full mt-3 overflow-hidden">
              <div
                className="bg-error h-full rounded-full"
                style={{
                  width: `${Math.min(95, Math.max(12, alertCount * 18))}%`,
                }}
              />
            </div>
          </div>
        </div>
      </section>
      <Modal
        open={daysAgo !== null}
        onClose={() => setDaysAgo(null)}
        title="استعراض أيام المبيعات"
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
              className={`shrink-0 px-3 py-1.5 rounded-full font-label-sm text-label-sm font-semibold transition-all ${daysAgo === option.n ? 'bg-primary text-on-primary shadow-xs' : 'bg-surface-container-high text-on-surface-variant active:scale-95'}`}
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
                className="h-9 px-3 rounded-lg bg-surface-container-high text-on-surface font-label-sm text-label-sm font-medium flex items-center gap-1 active:scale-95 transition-transform"
              >
                <span className="material-symbols-outlined text-[16px]">chevron_right</span>يوم أقدم
              </button>
              <div className="flex-1 text-center font-label-md text-label-md text-on-surface font-bold">
                {formatDay(dayReport.start)}
              </div>
              <button
                onClick={() => setDaysAgo((n) => (n > 0 ? n - 1 : 0))}
                disabled={daysAgo === 0}
                className="h-9 px-3 rounded-lg bg-surface-container-high text-on-surface font-label-sm text-label-sm font-medium flex items-center gap-1 active:scale-95 transition-transform disabled:opacity-40"
              >
                أحدث<span className="material-symbols-outlined text-[16px]">chevron_left</span>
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
              <div className="flex flex-col gap-1.5 max-h-64 overflow-y-auto">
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
                            {formatTime(sale.created_at)} • {sale.items?.length || 0} صنف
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
      <section className="flex flex-col gap-space-sm">
        <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold px-space-xs">
          الإجراءات السريعة
        </h2>
        <div className="grid grid-cols-4 gap-space-xs">
          <button
            onClick={() => navigate('/pos')}
            className="flex flex-col items-center justify-center p-space-sm bg-primary text-on-primary rounded-2xl shadow-sm hover:shadow-md hover:bg-primary-container transition-all duration-200 active:scale-95 gap-1.5 min-h-[88px]"
          >
            <div className="w-11 h-11 rounded-2xl bg-on-primary/15 flex items-center justify-center shadow-xs">
              <span className="material-symbols-outlined text-[22px]">point_of_sale</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold text-center leading-tight">
              فاتورة بيع
            </span>
          </button>
          <button
            onClick={() =>
              navigate('/pos', {
                state: {
                  autoScan: true,
                },
              })
            }
            className="flex flex-col items-center justify-center p-space-sm bg-surface-container-lowest text-on-surface rounded-2xl shadow-sm border border-surface-container/60 hover:shadow-md hover:bg-surface-container transition-all duration-200 active:scale-95 gap-1.5 min-h-[88px]"
          >
            <div className="w-11 h-11 rounded-2xl bg-tertiary/10 text-tertiary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">barcode_scanner</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold text-center leading-tight">
              مسح باركود
            </span>
          </button>
          <button
            onClick={() =>
              navigate('/inventory', {
                state: {
                  add: true,
                },
              })
            }
            className="flex flex-col items-center justify-center p-space-sm bg-surface-container-lowest text-on-surface rounded-2xl shadow-sm border border-surface-container/60 hover:shadow-md hover:bg-surface-container transition-all duration-200 active:scale-95 gap-1.5 min-h-[88px]"
          >
            <div className="w-11 h-11 rounded-2xl bg-secondary/15 text-secondary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">add_box</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold text-center leading-tight">
              إضافة صنف
            </span>
          </button>
          <button
            onClick={() => navigate(REPORTS_NAV.path)}
            className="flex flex-col items-center justify-center p-space-sm bg-surface-container-lowest text-on-surface rounded-2xl shadow-sm border border-surface-container/60 hover:shadow-md hover:bg-surface-container transition-all duration-200 active:scale-95 gap-1.5 min-h-[88px]"
          >
            <div className="w-11 h-11 rounded-2xl bg-tertiary/10 text-tertiary flex items-center justify-center">
              <span className="material-symbols-outlined text-[22px]">{REPORTS_NAV.icon}</span>
            </div>
            <span className="font-label-sm text-label-sm font-semibold text-center leading-tight">
              التقارير
            </span>
          </button>
        </div>
      </section>
      <section className="flex flex-col gap-space-sm">
        <div className="flex items-center justify-between px-space-xs">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-primary text-[20px]">history</span>
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
              أحدث العمليات والفواتير
            </h2>
          </div>
          <button
            onClick={() => setDaysAgo(0)}
            className="font-label-md text-label-md text-primary font-semibold hover:underline"
          >
            عرض الكل
          </button>
        </div>
        {data.recentSales.length === 0 ? (
          <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-surface-container/50 p-space-md flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-[34px] text-outline">receipt_long</span>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              لا توجد مبيعات مسجلة بعد — ابدأ من نقطة البيع.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-space-xs">
            {data.recentSales.map((sale) => {
              return (
                <div
                  onClick={() => openInvoice(sale)}
                  className="flex items-center justify-between p-space-md bg-surface-container-lowest rounded-2xl shadow-sm border border-surface-container/50 hover:shadow-md hover:bg-surface-container/40 transition-all duration-200 cursor-pointer"
                  key={sale.id}
                >
                  <div className="flex items-center gap-space-sm min-w-0">
                    <div className="w-10 h-10 rounded-2xl bg-secondary-container/40 text-on-secondary-container flex items-center justify-center flex-shrink-0">
                      <span className="material-symbols-outlined text-[20px]">receipt_long</span>
                    </div>
                    <div className="flex flex-col min-w-0">
                      <div className="flex items-center gap-space-xs">
                        <span className="font-label-lg text-label-lg text-on-surface font-bold truncate">
                          فاتورة {invoiceLabel(sale)}
                        </span>
                        <span
                          className={`font-label-sm text-label-sm px-2 py-0.5 rounded-full flex-shrink-0 ${isReturned(sale) ? 'bg-error-container text-on-error-container' : 'bg-secondary-container text-on-secondary-container'}`}
                        >
                          {isReturned(sale) ? 'مرتجعة' : 'مكتملة'}
                        </span>
                      </div>
                      <span className="font-body-sm text-body-sm text-on-surface-variant truncate">
                        {sale.items?.length || 0} صنف · {timeAgo(sale.created_at)}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end flex-shrink-0">
                    <span className="font-headline-sm text-headline-sm text-primary font-bold">
                      {formatNumber(sale.total)}
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">₪</span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
      <section className="flex flex-col gap-space-sm mb-space-md">
        <div className="flex items-center justify-between px-space-xs">
          <div className="flex items-center gap-space-xs">
            <span className="material-symbols-outlined text-secondary text-[20px]">
              trending_up
            </span>
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-bold">
              الأدوية الأكثر طلباً اليوم
            </h2>
          </div>
          <span className="font-label-sm text-label-sm text-on-surface-variant">
            حسب وتيرة الصرف
          </span>
        </div>
        {data.topProducts.length === 0 ? (
          <div className="bg-surface-container-lowest rounded-2xl shadow-sm border border-surface-container/50 p-space-md text-center">
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              لم تُصرف أدوية اليوم بعد — تظهر هنا الأدوية الأعلى طلباً.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-space-xs">
            {data.topProducts.map(({ product, qty }) => (
              <div
                className="flex items-center justify-between p-space-md bg-surface-container-lowest rounded-2xl shadow-sm border border-surface-container/50 hover:shadow-md transition-all duration-200"
                key={product.id}
              >
                <div className="flex items-center gap-space-sm min-w-0">
                  <div className="w-12 h-12 rounded-2xl bg-surface-container flex items-center justify-center text-primary flex-shrink-0 shadow-xs">
                    <span className="material-symbols-outlined text-[24px]">
                      {categoryIcon(product.category)}
                    </span>
                  </div>
                  <div className="flex flex-col min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="font-label-lg text-label-lg text-on-surface font-bold truncate">
                        {product.name}
                      </span>
                      <span
                        className={`font-label-sm text-label-sm px-2 py-0.5 rounded-full font-medium ${product.stock <= (product.low_stock_threshold ?? 2) ? 'bg-error-container text-on-error-container' : 'bg-secondary-container/40 text-on-secondary-container'}`}
                      >
                        {product.stock <= (product.low_stock_threshold ?? 2) ? 'منخفض' : 'متوفر'}
                      </span>
                    </div>
                    <span className="font-body-sm text-body-sm text-on-surface-variant">
                      تم صرف {qty} وحدة · المتبقي: {formatNumber(product.stock)}
                    </span>
                  </div>
                </div>
                <div className="text-left flex-shrink-0">
                  <span className="font-label-lg text-label-lg text-secondary font-bold block">
                    {formatNumber(product.price)} ₪
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <Modal
        open={!!preview}
        onClose={() => setPreview(null)}
        title={preview?.title || ''}
        icon="info"
        iconClass="bg-primary/10 text-primary"
        footer={
          <button
            onClick={() => setPreview(null)}
            className="px-space-md py-2 rounded-lg bg-primary text-on-primary font-label-md text-label-md font-semibold hover:bg-primary-container transition-transform active:scale-95"
          >
            تم الاطلاع
          </button>
        }
      >
        <div className="font-body-md text-body-md text-on-surface-variant whitespace-pre-line leading-relaxed">
          {preview?.body}
        </div>
      </Modal>
      <Modal
        open={!!invoice}
        onClose={() => setInvoice(null)}
        title={invoice ? `${editing ? 'تعديل ' : ''}الفاتورة ${invoiceLabel(invoice)}` : ''}
        subtitle={
          invoice
            ? `${formatDateTime(invoice.created_at)}${editing ? ' · عدّل الكميات والوحدة ثم احفظ' : ` · ${invoice.items?.length || 0} أصناف${paymentLabel(invoice.payment_method) ? ` · الدفع: ${paymentLabel(invoice.payment_method)}` : ''}`}`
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
                placeholder="إضافة صنف جديد للفاتورة (بحث بالاسم أو الباركود)..."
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
                      <span className="font-label-md text-label-md text-on-surface font-semibold truncate">
                        {item.name}
                      </span>
                      <span className="font-label-md text-label-md text-primary font-bold shrink-0">
                        {formatNumber(item.amt)} ₪
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex items-center bg-surface-container-lowest rounded-lg px-1 py-0.5 shadow-sm">
                        <button
                          onClick={() => changeQty(item, item.qty - 1)}
                          className="w-7 h-7 rounded bg-surface-container text-on-surface flex items-center justify-center active:scale-95 text-sm"
                        >
                          -
                        </button>
                        <span className="w-7 text-center font-label-md text-label-md font-bold text-on-surface">
                          {item.qty}
                        </span>
                        <button
                          onClick={() => changeQty(item, item.qty + 1)}
                          className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center active:scale-95 text-sm"
                        >
                          +
                        </button>
                      </div>
                      {units ? (
                        <div className="flex items-center gap-1 flex-1 min-w-0">
                          {units.map((unit) => {
                            const selected = (item.unit || 'pack') === unit

                            return (
                              <button
                                onClick={() => changeUnit(item, unit)}
                                className={`h-8 px-2.5 rounded-lg font-label-sm text-label-sm font-semibold flex items-center gap-1 transition-all ${selected ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-lowest text-on-surface-variant'}`}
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
                        className="w-8 h-8 rounded-lg bg-error-container/40 text-error flex items-center justify-center active:scale-95 transition-transform"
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
                      <span className="font-label-md text-label-md text-on-surface font-semibold truncate">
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
                  السعر الإجمالي (₪)، يتغير مع الأصناف ويمكنك كتابة غيره
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder={formatNumber(editGross)}
                  className="w-full h-10 px-3 rounded-lg bg-surface-container-lowest text-on-surface font-label-md font-bold text-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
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
