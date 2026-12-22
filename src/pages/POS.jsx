import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Capacitor } from '@capacitor/core'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { expiryStatus, formatNumber, isExpired } from '../lib/format'
import { normalizeBarcode, scanBarcode } from '../lib/scanner'
import { categoryIcon, getProductsForSale } from '../lib/stock'
import {
  availableUnits,
  batchStockInUnits,
  distributeDiscount,
  getBatchUnitCost,
  getBatchUnitPrice,
  getUnitCost,
  getUnitPrice,
  packPerUnit,
  pillsPerUnit,
  stockInUnits,
  unitLabel,
} from '../lib/units'

const PAYMENT_METHODS = [
  {
    key: 'mada',
    label: 'بطاقة مدى',
    sub: 'دفع عبر POS',
    icon: 'credit_card',
    cls: 'bg-surface-container-lowest',
  },
  {
    key: 'applepay',
    label: 'Apple Pay',
    sub: 'تمرير الجوال',
    icon: 'contactless',
    cls: 'bg-surface-container-lowest',
  },
  {
    key: 'cash',
    label: 'نقدي (كاش)',
    sub: 'درج النقدية',
    icon: 'attach_money',
    cls: 'bg-surface-container-lowest',
  },
  {
    key: 'insurance',
    label: 'تأمين طبي',
    sub: 'مطالبة وافية',
    icon: 'health_and_safety',
    cls: 'bg-surface-container-lowest',
  },
]

function buildCategories(products) {
  const unique = new Set(products.map((p) => p.category).filter(Boolean))
  const present = Array.from(unique)

  const preferredOrder = [
    'مسكنات',
    'مضادات حيوية',
    'فيتامينات ومكملات',
    'أجهزة طبية',
    'الأمراض الهضمية',
    'سكري',
    'شرابات',
    'ضغط الدم',
  ]

  return preferredOrder
    .filter((c) => present.includes(c))
    .concat(present.filter((c) => !preferredOrder.includes(c)))
}

export default function POS() {
  const location = useLocation()
  const autoScanRef = useRef(location.state?.autoScan === true)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [rxOnly, setRxOnly] = useState(false)

  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem('pos-cart-v1')

      if (saved) {
        return JSON.parse(saved)
      }

      return {}
    } catch {
      return {}
    }
  })

  const [unitChoice, setUnitChoice] = useState({})
  const [cartOpen, setCartOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [finalPrice, setFinalPrice] = useState(() => localStorage.getItem('pos-discount-v1') || '')
  const [scanOpen, setScanOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [method, setMethod] = useState(() => localStorage.getItem('pos-method-v1') || 'cash')
  const [completing, setCompleting] = useState(false)
  const { uid } = useCurrentUser()
  const { showToast } = useToast()

  useEffect(() => {
    if (!autoScanRef.current) {
      return
    }

    autoScanRef.current = false
    let cancelled = false

    const timer = setTimeout(async () => {
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        const result = await scanBarcode()
        if (result.status === 'busy') {
          await new Promise((resolve) => setTimeout(resolve, 500))
          continue
        }
        if (result.status === 'ok') {
          if (!addByCode(result.code)) {
            setManualCode(result.code)
            setScanOpen(true)
          }
          return
        }
        setScanOpen(true)
        showToast(
          'المسح تعطّل',
          'حاول من زر الماسح بشاشة البيع، أو أدخل رمز الباركود بالمربع بالأسفل.',
          'warning',
        )
        return
      }
    }, 800)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [])

  const invoiceNo = useMemo(() => `INV-${String(Date.now()).slice(-5)}`, [])

  useEffect(() => {
    localStorage.setItem('pos-cart-v1', JSON.stringify(cart))
  }, [cart])

  useEffect(() => {
    localStorage.setItem('pos-discount-v1', finalPrice)
  }, [finalPrice])

  useEffect(() => {
    localStorage.setItem('pos-method-v1', method)
  }, [method])

  useEffect(() => {
    if (!cartOpen) {
      return
    }

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    return () => {
      document.body.style.overflow = previousOverflow
    }
  }, [cartOpen])

  const _39 = useLiveQuery(() => getProductsForSale(), [], []) || []
  const productsById = useMemo(() => Object.fromEntries(_39.map((p) => [p.id, p])), [_39])

  const batches =
    useLiveQuery(
      () =>
        db.batches.filter((b) => Number(b.quantity) > 0 && !isExpired(b.expiry_date)).toArray(),
      [],
      [],
    ) || []

  const batchesByProduct = useMemo(() => {
    const grouped = {}

    for (const b of batches) {
      if (!grouped[b.product_id]) {
        grouped[b.product_id] = []
      }
      grouped[b.product_id].push(b)
    }

    for (const productId of Object.keys(grouped)) {
      grouped[productId].sort((a, b) =>
        (a.expiry_date || '2099-12-31').localeCompare(b.expiry_date || '2099-12-31'),
      )
    }

    return grouped
  }, [batches])

  const categories = buildCategories(_39)

  const filtered = _39.filter((p) => {
    const q = query.trim().toLowerCase()

    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.scientific || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      (p.barcode || '').includes(q)

    const matchesCategory = category === 'all' || p.category === category
    const matchesRx = !rxOnly || p.rx

    return matchesQuery && matchesCategory && matchesRx
  })

  const items = Object.values(cart)
  const formatStock = (value) => Number(Number(value).toFixed(2)).toLocaleString('en-US')
  const lineAmount = (item) => Number(item.unit_price ?? item.price) * (item.qty || 1)
  const subtotal = items.reduce((sum, item) => sum + lineAmount(item), 0)
  const itemCount = items.reduce((sum, item) => sum + item.qty, 0)
  const requestedPrice = Number(finalPrice)

  const targetTotal =
    finalPrice.trim() === '' || !Number.isFinite(requestedPrice) || requestedPrice <= 0
      ? subtotal
      : Math.max(0, requestedPrice)

  const discount = Math.round((subtotal - targetTotal) * 100) / 100
  const roundUp = Math.max(0, -discount)
  const total = subtotal - discount

  const netProfit =
    total -
    items.reduce((sum, item) => {
      const unitCost =
        Number(item.unit_cost) > 0
          ? Number(item.unit_cost)
          : getUnitCost(item, item.unit || 'pack') || 0

      return sum + unitCost * (item.qty || 1)
    }, 0)

  const findBatch = (productId, batchId) =>
    batchId ? (batchesByProduct[productId] || []).find((b) => b.id === batchId) : null

  const maxQty = (item) => {
    const batch = findBatch(item.id, item.batch_id)

    if (batch) {
      return batchStockInUnits(batch, item, item.unit)
    }

    const product = productsById[item.id]

    if (product) {
      return stockInUnits(product, item.unit || 'pack')
    }

    return stockInUnits(item, item.unit || 'pack')
  }

  const resolveUnitCost = (item) => {
    const batch = findBatch(item.id, item.batch_id)
    const batchCost = batch ? getBatchUnitCost(batch, item, item.unit) : null
    return batchCost ?? getUnitCost(item, item.unit)
  }

  const resolveUnitPrice = (item) => {
    const batch = findBatch(item.id, item.batch_id)
    const batchPrice = batch ? getBatchUnitPrice(batch, item, item.unit) : null
    return batchPrice ?? getUnitPrice(item, item.unit)
  }

  const changeUnit = (item, unit) => {
    const available = stockInUnits(item, unit)

    setCart((prev) => ({
      ...prev,
      [item.id]: {
        ...item,
        unit,
        qty: Math.min(item.qty, Math.max(1, available)),
        unit_price: resolveUnitPrice({
          ...item,
          unit,
        }),
        unit_cost: resolveUnitCost({
          ...item,
          unit,
        }),
        pills_per_unit: pillsPerUnit(item, unit),
        pack_per_unit: packPerUnit(item, unit),
      },
    }))
  }

  const changeBatch = (item, batchId) => {
    const batch = findBatch(item.id, batchId)

    setCart((prev) => {
      const current = prev[item.id]

      if (!current) {
        return prev
      }

      const available = batch
        ? batchStockInUnits(batch, current, current.unit)
        : stockInUnits(current, current.unit)

      return {
        ...prev,
        [item.id]: {
          ...current,
          batch_id: batch ? batch.id : null,
          qty: Math.min(current.qty, Math.max(1, available)),
          unit_cost: batch
            ? getBatchUnitCost(batch, current, current.unit)
            : getUnitCost(current, current.unit),
          unit_price:
            (batch ? getBatchUnitPrice(batch, current, current.unit) : null) ??
            getUnitPrice(current, current.unit),
        },
      }
    })
  }

  const addToCart = (product, unit = unitChoice[product.id] || 'pack') => {
    const available = stockInUnits(product, unit)
    const existing = cart[product.id]

    if (existing && existing.unit === unit) {
      if (existing.qty + 1 > maxQty(existing)) {
        showToast(
          'الكمية غير متوفرة',
          `الكمية المتاحة من ${product.name} هي ${maxQty(existing)} ${unitLabel(unit)}.`,
          'warning',
        )
        return
      }
      setCart((prev) => ({
        ...prev,
        [product.id]: {
          ...existing,
          qty: existing.qty + 1,
        },
      }))
    } else {
      if (available < 1) {
        if (product.stock <= 0 && product.expired_stock > 0) {
          showToast(
            'منتهي الصلاحية',
            `كل المخزون المتبقي من ${product.name} منتهي الصلاحية ولا يمكن بيعه.`,
            'error',
          )
          return
        }
        showToast(
          'الكمية غير متوفرة',
          `لا تتوفر كمية كافية من ${product.name} للبيع كـ${unitLabel(unit)}.`,
          'warning',
        )
        return
      }
      const firstBatch = (batchesByProduct[product.id] || [])[0] || null
      setCart((prev) => ({
        ...prev,
        [product.id]: {
          ...product,
          qty: 1,
          unit,
          batch_id: firstBatch ? firstBatch.id : null,
          unit_price:
            (firstBatch ? getBatchUnitPrice(firstBatch, product, unit) : null) ??
            getUnitPrice(product, unit),
          unit_cost: firstBatch
            ? getBatchUnitCost(firstBatch, product, unit)
            : getUnitCost(product, unit),
          pills_per_unit: pillsPerUnit(product, unit),
          pack_per_unit: packPerUnit(product, unit),
        },
      }))
    }

    showToast('تمت الإضافة', `أُضيف ${product.name} إلى الفاتورة (${unitLabel(unit)}).`)
  }

  const findByCode = (code) => {
    const raw = String(code || '').trim()

    if (!raw) {
      return null
    }

    const normalized = normalizeBarcode(raw)

    return (
      _39.find((p) => p.barcode && normalizeBarcode(p.barcode) === normalized) ||
      _39.find((p) => p.sku && p.sku.trim().toLowerCase() === raw.toLowerCase())
    )
  }

  const addByCode = (code) => {
    const raw = String(code || '').trim()
    const product = findByCode(raw)

    if (product) {
      addToCart(product)
      return true
    }

    showToast(
      'الكود غير مطابق',
      `لا يوجد صنف بباركود «${raw || '—'}». تأكد من الرمز أو أضف الصنف من شاشة المخزون أولاً.`,
      'error',
    )

    return false
  }

  const handleScan = async () => {
    if (!Capacitor.isNativePlatform()) {
      setScanOpen(true)
      return
    }

    const result = await scanBarcode()

    if (result.status === 'ok') {
      if (!addByCode(result.code)) {
        setManualCode(result.code)
        setScanOpen(true)
      }
      return
    }

    if (result.status === 'unsupported' || result.status === 'module-unavailable') {
      setScanOpen(true)
      showToast('المسح غير متوفر', 'أدخل رمز الباركود يدوياً.', 'warning')
      return
    }

    if (result.status !== 'busy' && result.status === 'error') {
      setScanOpen(true)
      showToast('تعذر المسح', 'حدثت مشكلة بالماسح — أدخل الرمز يدوياً.', 'error')
    }
  }

  const submitManualCode = (e) => {
    e?.preventDefault?.()

    if (!manualCode.trim()) {
      showToast('أدخل الرمز أولاً', 'اكتب باركود الصنف ليُضاف تلقائياً إلى الفاتورة.', 'warning')
      return
    }

    if (addByCode(manualCode)) {
      setScanOpen(false)
      setManualCode('')
    }
  }

  const changeQty = (item, delta) => {
    const max = maxQty(item)

    setCart((prev) => {
      const current = prev[item.id]

      if (!current) {
        return prev
      }

      const qty = current.qty + delta

      if (qty <= 0) {
        const { [item.id]: _removed, ...rest } = prev
        return rest
      }

      if (qty > max) {
        showToast(
          'الكمية غير متوفرة',
          `الكمية المتاحة من ${item.name} هي ${max} ${unitLabel(item.unit)}.`,
          'warning',
        )
        return prev
      }

      return {
        ...prev,
        [item.id]: {
          ...current,
          qty,
        },
      }
    })
  }

  const completeSale = async () => {
    if (items.length !== 0) {
      try {
        setCompleting(true)
        const methodLabel = PAYMENT_METHODS.find((m) => m.key === method)?.label || 'نقدي'

        const distributed = distributeDiscount(
          items.map((item) => ({
            product_id: item.id,
            name: item.name,
            unit_type: item.unit || 'pack',
            quantity: Number(item.qty),
            unit_price: Number(item.unit_price ?? item.price ?? 0),
            unit_cost:
              Number.isFinite(Number(item.unit_cost)) && Number(item.unit_cost) > 0
                ? Number(item.unit_cost)
                : null,
            batch_id: item.batch_id || null,
            pills_per_unit: Number(item.pills_per_unit ?? 1),
            pack_per_unit: Number(item.pack_per_unit ?? 1),
            pack_pills: Number(item.pack_pills || 0) || null,
            price: Number(item.unit_price ?? item.price ?? 0),
            manual_price: null,
          })),
          total,
        )

        await db.executeOfflineSale({
          items: distributed.items,
          subtotal: distributed.subtotal,
          tax: 0,
          discount: distributed.discount,
          total: distributed.total,
          cashierId: uid,
        })

        setCart({})
        setCartOpen(false)
        setConfirmOpen(false)
        setFinalPrice('')
        setAdjustOpen(false)

        showToast(
          'تم إتمام عملية البيع',
          discount > 0
            ? `تم تسجيل الفاتورة ${invoiceNo} بمبلغ ${formatNumber(total)} ₪ بعد خصم ${formatNumber(discount)} ₪ (${methodLabel}).`
            : `تم تسجيل الفاتورة ${invoiceNo} بمبلغ ${formatNumber(total)} ₪ (${methodLabel}) بنجاح.`,
        )
      } catch (err) {
        showToast('لم يكتمل البيع', err.message, 'error')
      } finally {
        setCompleting(false)
      }
    }
  }

  return (
    <div className="flex flex-col gap-space-md p-space-md pb-44">
      <div className="flex items-center gap-space-sm sticky top-[100px] z-30">
        <div className="flex-1 flex items-center bg-surface-container-lowest rounded-xl px-space-md py-2.5 shadow-sm">
          <span className="material-symbols-outlined text-primary text-[22px] ml-space-sm">
            search
          </span>
          <input
            className="w-full bg-transparent font-body-md text-body-md text-on-surface placeholder:text-outline focus:outline-none"
            placeholder="ابحث بالاسم، الباركود أو الكود..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && query.trim() && /^[0-9A-Za-z-]{3,}$/.test(query.trim())) {
                e.preventDefault()
                addByCode(query)
              }
            }}
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              aria-label="مسح البحث"
              className="text-outline-variant hover:text-on-surface transition-colors"
            >
              <span className="material-symbols-outlined text-[18px]">close</span>
            </button>
          )}
        </div>
        <button
          onClick={handleScan}
          aria-label="مسح الباركود"
          className="flex items-center justify-center w-11 h-11 rounded-xl bg-primary text-on-primary shadow-sm hover:bg-primary-container active:scale-95 transition-all shrink-0"
        >
          <span className="material-symbols-outlined text-[24px]">barcode_scanner</span>
        </button>
        <button
          onClick={() => setRxOnly((v) => !v)}
          aria-label="الأصناف بوصفة فقط"
          className={`flex items-center justify-center w-11 h-11 rounded-xl shadow-sm active:scale-95 transition-all shrink-0 ${rxOnly ? 'bg-error-container text-on-error-container' : 'bg-surface-container-high text-on-surface-variant'}`}
        >
          <span className="material-symbols-outlined text-[22px]">prescriptions</span>
        </button>
      </div>
      <div className="flex items-center gap-space-sm overflow-x-auto py-space-xs -mx-margin px-margin scrollbar-hide">
        <button
          onClick={() => setCategory('all')}
          className={`cat-pill flex items-center gap-1.5 px-4 py-2 rounded-full font-label-md text-label-md whitespace-nowrap transition-all ${category === 'all' ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'}`}
        >
          <span className="material-symbols-outlined text-[18px]">medical_services</span>الكل
        </button>
        {categories.map((c) => (
          <button
            onClick={() => setCategory(c)}
            className={`cat-pill flex items-center gap-1.5 px-4 py-2 rounded-full font-label-md text-label-md whitespace-nowrap transition-all ${category === c ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container'}`}
            key={c}
          >
            <span className="material-symbols-outlined text-[18px]">{categoryIcon(c)}</span>
            {c}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between gap-space-sm bg-surface-container-lowest p-space-sm rounded-xl shadow-sm">
        <div className="flex items-center gap-space-sm min-w-0">
          <div className="w-8 h-8 rounded-lg bg-secondary-container text-on-secondary-container flex items-center justify-center shrink-0">
            <span className="material-symbols-outlined text-[18px]">shield_with_heart</span>
          </div>
          <div className="flex flex-col min-w-0">
            <span className="font-label-md text-label-md text-on-surface font-semibold">
              فحص التعارضات الدوائية نشط
            </span>
            <span className="font-label-sm text-label-sm text-on-surface-variant truncate">
              {rxOnly ? 'عرض الأصناف المقيدة بوصفة فقط' : 'يتم التحقق آلياً مع كل إضافة للسلة'}
            </span>
          </div>
        </div>
        <span className="font-label-sm text-label-sm px-2 py-0.5 rounded-full bg-secondary text-on-secondary font-medium shrink-0">
          {rxOnly ? 'وصفة' : 'سليم'}
        </span>
      </div>
      {filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 bg-surface-container-lowest rounded-xl shadow-sm text-center px-4">
          <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
            <span className="material-symbols-outlined text-3xl">search_off</span>
          </div>
          <p className="font-label-lg text-label-lg font-bold text-on-surface">
            لا توجد منتجات مطابقة
          </p>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
            جرّب تعديل البحث أو إزالة التصنيف لعرض المنتجات.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-space-sm">
          {filtered.map((product) => {
            const outOfStock = product.stock <= 0
            const outOfStockLabel = product.expired_stock > 0 ? 'منتهي الصلاحية' : 'نافد'
            const lowStock = !outOfStock && product.stock <= (product.low_stock_threshold ?? 2)
            product.low_stock_threshold
            const isRx = product.rx
            const isSupplement = /مكمل|فيتامين/i.test(product.category || '')

            const badge = isRx
              ? {
                  text: 'وصفة',
                  icon: 'prescriptions',
                  cls: 'bg-error-container text-on-error-container',
                }
              : lowStock
                ? {
                    text: `متبقي ${product.stock}`,
                    icon: '',
                    cls: 'bg-secondary-container text-on-secondary-container',
                  }
                : isSupplement
                  ? {
                      text: 'مكمل',
                      icon: '',
                      cls: 'bg-surface-container-lowest/90 text-primary',
                    }
                  : {
                      text: 'عام',
                      icon: '',
                      cls: 'bg-surface-container-lowest/90 text-primary',
                    }

            return (
              <article
                className="bg-surface-container-lowest rounded-xl p-space-sm flex flex-col justify-between shadow-sm hover:shadow-md transition-shadow relative"
                key={product.id}
              >
                <div className="relative w-full aspect-square rounded-lg overflow-hidden bg-surface-container-low flex items-center justify-center text-primary mb-space-xs">
                  <span className="material-symbols-outlined text-[44px]">
                    {categoryIcon(product.category)}
                  </span>
                  <div
                    className={`absolute top-1.5 right-1.5 px-1.5 py-0.5 rounded font-label-sm text-label-sm font-medium flex items-center gap-0.5 ${badge.cls}`}
                  >
                    {badge.icon && (
                      <span className="material-symbols-outlined text-[12px]">{badge.icon}</span>
                    )}
                    {badge.text}
                  </div>
                  {outOfStock && (
                    <div className="absolute bottom-1.5 right-1.5 bg-surface-container-lowest px-1.5 py-0.5 rounded font-label-sm text-label-sm text-error font-bold">
                      {outOfStockLabel}
                    </div>
                  )}
                </div>
                <div>
                  <div className="flex items-center justify-between mb-0.5 gap-1">
                    <span
                      className={`font-label-sm text-label-sm font-semibold truncate ${outOfStock ? 'text-error' : lowStock ? 'text-on-secondary-container' : 'text-secondary'}`}
                    >
                      {outOfStock
                        ? outOfStockLabel
                        : lowStock
                          ? 'مخزون حرج'
                          : `متوفر (${formatStock(product.stock)})`}
                    </span>
                    {product.scientific && (
                      <span className="font-label-sm text-label-sm text-outline truncate" dir="ltr">
                        {product.scientific}
                      </span>
                    )}
                  </div>
                  <h4 className="font-label-lg text-label-lg text-on-surface truncate leading-tight">
                    {product.name}
                  </h4>
                  <p className="font-label-sm text-label-sm text-on-surface-variant truncate">
                    {product.category}
                  </p>
                  {(Number(product.pack_pills) || 0) > 0 && (
                    <div className="flex items-center gap-1 mt-1 flex-wrap">
                      {(Number(product.pack_strips) || 0) > 0 && (
                        <span className="px-1.5 py-0.5 rounded-md bg-surface-container-low text-on-surface-variant font-label-sm text-label-sm flex items-center gap-0.5">
                          <span className="material-symbols-outlined text-[12px] text-outline">
                            view_column
                          </span>
                          {product.pack_strips} أشرطة
                        </span>
                      )}
                      <span className="px-1.5 py-0.5 rounded-md bg-surface-container-low text-on-surface-variant font-label-sm text-label-sm flex items-center gap-0.5">
                        <span className="material-symbols-outlined text-[12px] text-outline">
                          medication
                        </span>
                        {Number(product.pack_strips) > 0
                          ? `${product.pack_pills} حبات (${Math.round((Number(product.pack_pills) / Number(product.pack_strips)) * 100) / 100} بالشريط)`
                          : `${product.pack_pills} حبات`}
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex items-center justify-between mt-space-sm pt-space-xs">
                  <div className="flex flex-col">
                    <div className="flex items-baseline gap-space-xs">
                      <div className="flex flex-col">
                        <span className="font-label-sm text-label-sm text-outline">السعر</span>
                        <span className="font-headline-sm text-headline-sm text-primary font-bold leading-tight">
                          {formatNumber(product.price)}{' '}
                          <span className="font-label-sm text-label-sm font-normal">₪</span>
                        </span>
                      </div>
                      <div className="flex flex-col">
                        <span className="font-label-sm text-label-sm text-outline/80">التكلفة</span>
                        {(() => {
                          const costBatch = (batchesByProduct[product.id] || []).find(
                            (b) =>
                              Number.isFinite(Number(b.cost_per_unit)) &&
                              Number(b.cost_per_unit) > 0,
                          )

                          const cost = costBatch
                            ? getBatchUnitCost(costBatch, product, unitChoice[product.id] || 'pack')
                            : getUnitCost(product, unitChoice[product.id] || 'pack')

                          if (Number.isFinite(cost) && cost > 0) {
                            return (
                              <span className="font-label-md text-label-md text-on-surface-variant font-bold leading-tight">
                                {formatNumber(cost)}{' '}
                                <span className="font-label-sm text-label-sm font-normal">₪</span>
                              </span>
                            )
                          }

                          return (
                            <span className="font-label-md text-label-md text-outline leading-tight">
                              —
                            </span>
                          )
                        })()}
                      </div>
                    </div>
                  </div>
                  {outOfStock ? (
                    <span className="font-label-sm text-label-sm text-error font-semibold">
                      للطلب من المورد
                    </span>
                  ) : (
                    <button
                      onClick={() => addToCart(product, unitChoice[product.id] || 'pack')}
                      aria-label={`إضافة ${product.name}`}
                      className="w-10 h-10 rounded-xl bg-primary text-on-primary flex items-center justify-center hover:bg-primary-container active:scale-90 transition-all shadow-sm"
                    >
                      <span className="material-symbols-outlined text-[20px]">add</span>
                    </button>
                  )}
                </div>
                {!outOfStock && availableUnits(product).length > 1 && (
                  <div className="flex items-center gap-1 mt-2">
                    {availableUnits(product).map((unit) => {
                      const selected = (unitChoice[product.id] || 'pack') === unit

                      return (
                        <button
                          onClick={() =>
                            setUnitChoice((prev) => ({
                              ...prev,
                              [product.id]: unit,
                            }))
                          }
                          className={`flex-1 h-8 rounded-lg font-label-sm text-label-sm font-semibold flex items-center justify-center gap-1 transition-all ${selected ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-low text-on-surface-variant'}`}
                          key={unit}
                        >
                          <span>{unitLabel(unit)}</span>
                          <span className={selected ? 'opacity-90' : 'text-primary font-bold'}>
                            {formatNumber(getUnitPrice(product, unit))}
                          </span>
                        </button>
                      )
                    })}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
      {items.length > 0 && (
        <>
          {cartOpen && (
            <div
              className="fixed inset-0 z-40 bg-inverse-surface/40 backdrop-blur-sm"
              onClick={() => setCartOpen(false)}
            />
          )}
          <div className="fixed inset-x-0 bottom-16 z-[45] bg-surface-container-lowest rounded-t-3xl shadow-[0_-8px_30px_rgba(0,0,0,0.12)] transition-transform duration-300 ease-in-out">
            <div
              className="pt-3 pb-2 px-margin flex flex-col items-center cursor-pointer"
              onClick={() => setCartOpen((v) => !v)}
            >
              <div className="w-12 h-1.5 bg-outline-variant/60 rounded-full mb-2" />
              <div className="w-full flex items-center justify-between">
                <div className="flex items-center gap-space-sm">
                  <div className="relative w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center font-bold">
                    <span className="material-symbols-outlined text-[20px]">shopping_cart</span>
                    <span className="absolute -top-1.5 -right-1.5 bg-primary text-on-primary text-[10px] w-5 h-5 rounded-full flex items-center justify-center font-semibold">
                      {itemCount}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-label-lg text-label-lg text-on-surface font-bold">
                      سلة المشتريات الحالية
                    </span>
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      رقم الفاتورة: {invoiceNo}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-space-sm">
                  <div className="text-left">
                    <span className="font-label-sm text-label-sm text-outline block">
                      الإجمالي الكلي
                    </span>
                    <span className="font-headline-sm text-headline-sm text-primary font-bold">
                      {formatNumber(total)}{' '}
                      <span className="font-label-sm text-label-sm font-medium">₪</span>
                    </span>
                  </div>
                  <button
                    className="w-8 h-8 rounded-full bg-surface-container-low flex items-center justify-center text-on-surface-variant transition-transform"
                    style={{
                      transform: cartOpen ? 'rotate(180deg)' : 'none',
                    }}
                    aria-label="فتح أو إغلاق السلة"
                  >
                    <span className="material-symbols-outlined text-[20px]">expand_less</span>
                  </button>
                </div>
              </div>
            </div>
            {cartOpen && (
              <div className="max-h-[55dvh] overflow-y-auto overscroll-contain px-margin pb-space-md space-y-space-md">
                <div className="space-y-space-xs pt-space-xs">
                  {items.map((item) => {
                    const gross = lineAmount(item)
                    const storedCost = Number(item.unit_cost)

                    const unitCost =
                      (Number.isFinite(storedCost) && storedCost > 0
                        ? storedCost
                        : getUnitCost(item, item.unit || 'pack')) || 0

                    const totalCost = unitCost * (item.qty || 1)

                    const discountShare =
                      discount !== 0 && subtotal > 0 ? discount * (gross / subtotal) : 0

                    const profitBefore = gross - totalCost
                    const profitAfter = gross - discountShare - totalCost
                    const roundUpShare = Math.max(0, -discountShare)

                    return (
                      <div
                        className="flex flex-col gap-2 p-space-sm bg-surface-container-low rounded-xl"
                        key={item.id}
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex-1 min-w-0 pr-space-xs">
                            <h5 className="font-label-md text-label-md text-on-surface font-semibold truncate">
                              {item.name}
                            </h5>
                            <span className="font-label-sm text-label-sm text-on-surface-variant">
                              {formatNumber(item.unit_price ?? item.price)} ₪ للـ
                              {unitLabel(item.unit)}
                              {Number(item.unit_cost) > 0 && (
                                <span className="text-outline">
                                  {' '}
                                  • التكلفة {formatNumber(item.unit_cost)} ₪
                                </span>
                              )}
                            </span>
                          </div>
                          <div className="flex items-center gap-space-sm">
                            <div className="flex items-center bg-surface-container-lowest rounded-lg px-1 py-0.5 shadow-sm">
                              <button
                                onClick={() => changeQty(item, -1)}
                                className="w-7 h-7 rounded bg-surface-container text-on-surface flex items-center justify-center active:scale-95 text-sm"
                              >
                                -
                              </button>
                              <span className="w-7 text-center font-label-md text-label-md font-bold text-on-surface">
                                {item.qty}
                              </span>
                              <button
                                onClick={() => changeQty(item, 1)}
                                className="w-7 h-7 rounded bg-primary text-on-primary flex items-center justify-center active:scale-95 text-sm"
                              >
                                +
                              </button>
                            </div>
                            <span className="font-label-md text-label-md text-primary font-bold min-w-[54px] text-left">
                              {formatNumber(gross)}
                            </span>
                          </div>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <span className="px-2 py-1 rounded-lg bg-surface-container-lowest font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                            <span className="material-symbols-outlined text-[14px] text-outline">
                              payments
                            </span>
                            <span className="font-semibold text-on-surface">
                              {formatNumber(item.unit_price ?? item.price)} ₪
                            </span>
                            <span className="text-outline">للـ{unitLabel(item.unit)}</span>
                          </span>
                          <span
                            className={`px-2 py-1 rounded-lg font-label-sm text-label-sm flex items-center gap-1 ${unitCost > 0 ? 'bg-surface-container-lowest text-on-surface-variant' : 'bg-surface-container-lowest text-outline'}`}
                          >
                            <span className="material-symbols-outlined text-[14px] text-outline">
                              payments
                            </span>
                            <span className="text-outline">التكلفة</span>
                            <span className="font-semibold text-on-surface">
                              {unitCost > 0 ? `${formatNumber(unitCost)} ₪` : 'غير محددة'}
                            </span>
                          </span>
                          {discount > 0 && (
                            <span className="px-2 py-1 rounded-lg bg-error-container/40 font-label-sm text-label-sm text-error font-semibold flex items-center gap-1">
                              <span className="material-symbols-outlined text-[14px]">percent</span>
                              خصم − {formatNumber(discountShare)} ₪
                            </span>
                          )}
                          {roundUpShare > 0 && (
                            <span className="px-2 py-1 rounded-lg bg-tertiary-container/40 font-label-sm text-label-sm text-tertiary font-semibold flex items-center gap-1">
                              <span className="material-symbols-outlined text-[14px]">
                                trending_up
                              </span>
                              تقريب + {formatNumber(roundUpShare)} ₪
                            </span>
                          )}
                          <span
                            className={`px-2 py-1 rounded-lg font-label-sm text-label-sm font-bold flex items-center gap-1 ${profitAfter >= 0 ? 'bg-secondary-container/50 text-secondary' : 'bg-error-container/50 text-error'}`}
                          >
                            <span className="material-symbols-outlined text-[14px]">
                              trending_up
                            </span>
                            {discount > 0
                              ? 'الربح بعد الخصم'
                              : roundUpShare > 0
                                ? 'الربح بعد التقريب'
                                : 'الربح'}{' '}
                            {formatNumber(profitAfter)} ₪
                          </span>
                          {discount > 0 && (
                            <span className="px-2 py-1 rounded-lg bg-surface-container-lowest font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                              <span className="text-outline">قبل الخصم:</span>
                              <span className="font-semibold text-on-surface">
                                {formatNumber(profitBefore)} ₪
                              </span>
                            </span>
                          )}
                          {roundUpShare > 0 && (
                            <span className="px-2 py-1 rounded-lg bg-surface-container-lowest font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                              <span className="text-outline">قبل التقريب:</span>
                              <span className="font-semibold text-on-surface">
                                {formatNumber(profitBefore)} ₪
                              </span>
                            </span>
                          )}
                        </div>
                        {availableUnits(item).length > 1 && (
                          <div className="flex items-center gap-1.5">
                            {availableUnits(item).map((unit) => {
                              const selected = (item.unit || 'pack') === unit

                              return (
                                <button
                                  onClick={() => changeUnit(item, unit)}
                                  className={`flex-1 h-8 rounded-lg font-label-sm text-label-sm font-semibold flex items-center justify-center gap-1 transition-all ${selected ? 'bg-primary text-on-primary shadow-sm' : 'bg-surface-container-lowest text-on-surface-variant'}`}
                                  key={unit}
                                >
                                  <span>{unitLabel(unit)}</span>
                                  <span
                                    className={selected ? 'opacity-90' : 'text-primary font-bold'}
                                  >
                                    {formatNumber(getUnitPrice(item, unit))}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        )}
                        {(batchesByProduct[item.id] || []).length > 1 && (
                          <div className="flex flex-col gap-1.5 mt-1">
                            <span className="font-label-sm text-label-sm text-on-surface-variant flex items-center gap-1">
                              <span className="material-symbols-outlined text-[14px]">layers</span>
                              البيع من الدفعة:
                              {item.batch_id && findBatch(item.id, item.batch_id) && (
                                <span className="text-secondary font-semibold">
                                  «{findBatch(item.id, item.batch_id).batch_number || 'بدون رقم'}»
                                </span>
                              )}
                            </span>
                            <div className="flex flex-wrap gap-1.5">
                              <button
                                onClick={() => changeBatch(item, null)}
                                className={`h-8 px-2.5 rounded-lg font-label-sm text-label-sm font-semibold flex items-center gap-1 transition-all border ${item.batch_id ? 'bg-surface-container-lowest text-on-surface-variant border-outline-variant' : 'bg-primary text-on-primary border-primary shadow-sm'}`}
                              >
                                <span className="material-symbols-outlined text-[14px]">
                                  swap_horiz
                                </span>
                                آلي (الأقدم أولاً)
                              </button>
                              {(batchesByProduct[item.id] || []).map((batch) => {
                                const selected = item.batch_id === batch.id
                                const expiry = expiryStatus(batch.expiry_date)

                                const hasCost =
                                  Number.isFinite(Number(batch.cost_per_unit)) &&
                                  Number(batch.cost_per_unit) > 0

                                return (
                                  <button
                                    onClick={() => changeBatch(item, batch.id)}
                                    className={`h-8 px-2.5 rounded-lg font-label-sm text-label-sm font-semibold flex items-center gap-1 transition-all border ${selected ? 'bg-secondary-container text-on-secondary-container border-secondary shadow-sm' : 'bg-surface-container-lowest text-on-surface-variant border-outline-variant'}`}
                                    title={`${batch.batch_number || 'بدون رقم'} — تنتهي ${expiry.label} — ${batch.quantity} علبة`}
                                    key={batch.id}
                                  >
                                    <span className="max-w-[90px] truncate">
                                      {batch.batch_number || 'بدون رقم'}
                                    </span>
                                    <span
                                      className={`w-2 h-2 rounded-full ${expiry.tone === 'error' ? 'bg-error' : expiry.tone === 'warning' ? 'bg-amber-400' : 'bg-secondary'}`}
                                    />
                                    <span>{batch.quantity} عب</span>
                                    {hasCost && (
                                      <span
                                        className={
                                          selected ? 'opacity-80' : 'text-primary font-bold'
                                        }
                                      >
                                        {formatNumber(Number(batch.cost_per_unit))}
                                      </span>
                                    )}
                                    {getBatchUnitPrice(batch, item, item.unit) != null && (
                                      <span
                                        className={
                                          selected ? 'opacity-80' : 'text-secondary font-bold'
                                        }
                                      >
                                        بـ {formatNumber(getBatchUnitPrice(batch, item, item.unit))}
                                      </span>
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
                <div className="bg-surface-container-high/60 rounded-xl p-space-sm space-y-1.5">
                  <div className="flex items-center justify-between font-label-sm text-label-sm text-on-surface-variant">
                    <span>
                      {discount > 0
                        ? 'المجموع قبل الخصم'
                        : roundUp > 0
                          ? 'المجموع قبل التقريب'
                          : 'المجموع الفرعي'}
                    </span>
                    <span>{formatNumber(subtotal)} ₪</span>
                  </div>
                  <button
                    onClick={() => setAdjustOpen((v) => !v)}
                    className={`w-full flex items-center justify-between p-2.5 rounded-xl transition-all active:scale-[0.99] ${adjustOpen || discount !== 0 ? 'bg-secondary-container/40' : 'bg-surface-container-low'}`}
                  >
                    <span className="flex items-center gap-1.5 font-label-sm text-label-sm font-semibold text-on-surface">
                      <span className="material-symbols-outlined text-[16px] text-secondary">
                        tune
                      </span>
                      تسوية السعر النهائي
                    </span>
                    <span
                      className={`font-label-sm text-label-sm font-bold ${discount !== 0 ? 'text-secondary' : 'text-on-surface-variant'}`}
                    >
                      {discount > 0
                        ? `− ${formatNumber(discount)} ₪ خصم`
                        : roundUp > 0
                          ? `+ ${formatNumber(roundUp)} ₪ تقريب`
                          : 'بدون تعديل'}
                    </span>
                  </button>
                  {adjustOpen && (
                    <div className="flex flex-col gap-1.5 p-2.5 rounded-xl bg-surface-container-low">
                      <label className="font-label-sm text-label-sm font-semibold text-on-surface">
                        السعر الإجمالي النهائي (₪)
                      </label>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        placeholder={formatNumber(subtotal)}
                        className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface font-body-lg text-body-lg text-primary font-bold focus:outline-none focus:ring-2 focus:ring-primary/20"
                        value={finalPrice}
                        onChange={(e) => setFinalPrice(e.target.value)}
                      />
                      <span className="font-body-sm text-body-sm text-on-surface-variant">
                        اكتب المبلغ النهائي اللي حيقبّضه الزبون — أقل من الإجمالي = خصم، وأعلى منه =
                        تقريب للسعر (مثلاً من 6.88 لـ 7) وتُحسب المبيعات والربح على السعر المكتوب.
                      </span>
                      <span className="font-label-sm text-label-sm text-secondary font-semibold">
                        استشاري: {formatNumber(subtotal)} ₪ — لو ما بدك تعدّل اترك الخانة فاضية.
                      </span>
                    </div>
                  )}
                  {discount > 0 && (
                    <div className="flex items-center justify-between font-label-sm text-label-sm text-error font-semibold">
                      <span>قيمة الخصم الممنوح</span>
                      <span>− {formatNumber(discount)} ₪</span>
                    </div>
                  )}
                  {roundUp > 0 && (
                    <div className="flex items-center justify-between font-label-sm text-label-sm text-secondary font-semibold">
                      <span>قيمة التقريب (زيادة على الإجمالي)</span>
                      <span>+ {formatNumber(roundUp)} ₪</span>
                    </div>
                  )}
                  <div
                    className={`flex items-center justify-between font-label-md text-label-md font-bold ${netProfit >= 0 ? 'text-secondary' : 'text-error'}`}
                  >
                    <span className="flex items-center gap-1">
                      <span className="material-symbols-outlined text-[18px]">savings</span>صافي ربح
                      هذه الفاتورة
                      {discount > 0 && (
                        <span className="font-label-sm text-label-sm text-on-surface-variant font-normal">
                          (بعد الخصم)
                        </span>
                      )}
                      {roundUp > 0 && (
                        <span className="font-label-sm text-label-sm text-on-surface-variant font-normal">
                          (بعد التقريب)
                        </span>
                      )}
                    </span>
                    <span>{formatNumber(netProfit)} ₪</span>
                  </div>
                  <div className="pt-1.5 flex items-center justify-between font-headline-sm text-headline-sm text-on-surface font-bold">
                    <span>
                      الإجمالي النهائي{' '}
                      {discount > 0 ? '(بعد الخصم)' : roundUp > 0 ? '(بعد التقريب)' : ''}
                    </span>
                    <span className="text-primary">{formatNumber(total)} ₪</span>
                  </div>
                </div>
                <div>
                  <span className="font-label-md text-label-md text-on-surface-variant mb-2 block font-semibold">
                    طريقة الدفع
                  </span>
                  <div className="grid grid-cols-3 gap-space-xs">
                    {[
                      {
                        key: 'cash',
                        label: 'نقدي',
                        icon: 'payments',
                      },
                      {
                        key: 'mada',
                        label: 'مدى / بطاقة',
                        icon: 'credit_card',
                      },
                      {
                        key: 'insurance',
                        label: 'تأمين صحي',
                        icon: 'health_and_safety',
                      },
                    ].map((m) => (
                      <button
                        onClick={() => setMethod(m.key)}
                        className={`p-space-sm rounded-xl text-center flex flex-col items-center gap-1 transition-all ${method === m.key ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-low text-on-surface-variant'}`}
                        key={m.key}
                      >
                        <span className="material-symbols-outlined text-[20px]">{m.icon}</span>
                        <span className="font-label-sm text-label-sm font-semibold">{m.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
                <button
                  onClick={() => setConfirmOpen(true)}
                  className="w-full h-14 rounded-2xl bg-secondary text-on-secondary font-headline-sm text-headline-sm font-bold flex items-center justify-center gap-space-sm shadow-md hover:bg-primary active:scale-[0.99] transition-all"
                >
                  <span className="material-symbols-outlined text-[24px]">point_of_sale</span>إتمام
                  البيع وإصدار الفاتورة
                </button>
              </div>
            )}
          </div>
        </>
      )}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="تأكيد إتمام البيع"
        subtitle="راجع الإجمالي ثم أكّد إصدار الفاتورة"
        icon="point_of_sale"
        iconClass="bg-primary/10 text-primary"
        footer={
          <>
            <button
              onClick={() => setConfirmOpen(false)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={completeSale}
              disabled={completing}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all disabled:opacity-60"
            >
              <span className="material-symbols-outlined text-[18px]">
                {completing ? 'sync' : 'task_alt'}
              </span>
              {completing ? 'جاري الإتمام...' : 'تأكيد البيع'}
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="bg-surface-container-low rounded-xl p-space-sm flex flex-col gap-1.5">
            <div className="flex items-center justify-between font-label-md text-label-md text-on-surface-variant">
              <span>عدد الأصناف</span>
              <span className="text-on-surface font-semibold">{itemCount}</span>
            </div>
            <div className="flex items-center justify-between font-label-md text-label-md text-on-surface-variant">
              <span>طريقة الدفع</span>
              <span className="text-on-surface font-semibold">
                {PAYMENT_METHODS.find((m) => m.key === method)?.label || 'نقدي'}
              </span>
            </div>
            <div className="flex items-center justify-between font-label-md text-label-md text-on-surface-variant">
              <span>
                {discount > 0
                  ? 'المجموع قبل الخصم'
                  : roundUp > 0
                    ? 'المجموع قبل التقريب'
                    : 'المجموع الفرعي'}
              </span>
              <span className="text-on-surface font-semibold">{formatNumber(subtotal)} ₪</span>
            </div>
            {discount > 0 && (
              <div className="flex items-center justify-between font-label-md text-label-md text-error">
                <span>الخصم الممنوح</span>
                <span className="font-bold">− {formatNumber(discount)} ₪</span>
              </div>
            )}
            {roundUp > 0 && (
              <div className="flex items-center justify-between font-label-md text-label-md text-secondary">
                <span>تقريب السعر (زيادة)</span>
                <span className="font-bold">+ {formatNumber(roundUp)} ₪</span>
              </div>
            )}
            <div className="flex items-center justify-between font-label-md text-label-md text-on-surface-variant">
              <span>
                صافي ربح الفاتورة {discount > 0 ? 'بعد الخصم' : roundUp > 0 ? 'بعد التقريب' : ''}
              </span>
              <span className={`font-bold ${netProfit >= 0 ? 'text-secondary' : 'text-error'}`}>
                {formatNumber(netProfit)} ₪
              </span>
            </div>
            <div className="pt-1.5 mt-0.5 border-t border-outline-variant/40 flex items-center justify-between">
              <span className="font-label-lg text-label-lg text-on-surface font-bold">
                الإجمالي المطلوب
              </span>
              <span className="font-headline-sm text-headline-sm text-primary font-bold">
                {formatNumber(total)} ₪
              </span>
            </div>
          </div>
          <span className="font-body-sm text-body-sm text-on-surface-variant">
            سيتم تسجيل الفاتورة {invoiceNo} في سجل المعاملات وسجل اليومية فور التأكيد.
          </span>
        </div>
      </Modal>
      <Modal
        open={scanOpen}
        onClose={() => {
          setScanOpen(false)
          setManualCode('')
        }}
        title="إدخال أو مسح الباركود"
        subtitle="سيُضاف الدواء إلى الفاتورة فوراً بمجرد التعرّف عليه"
        icon="barcode_scanner"
        iconClass="bg-primary/10 text-primary"
        footer={
          <button
            onClick={submitManualCode}
            className="w-full bg-primary text-on-primary font-label-lg text-label-lg py-3 rounded-lg active:scale-[0.98] transition-transform shadow-sm flex items-center justify-center gap-1"
          >
            <span className="material-symbols-outlined text-[18px]">add_shopping_cart</span>
            <span>إضافة إلى الفاتورة</span>
          </button>
        }
      >
        <form onSubmit={submitManualCode} className="flex flex-col gap-space-md">
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm text-on-surface-variant">
              رمز الباركود المطبوع على العبوة
            </label>
            <input
              dir="ltr"
              autoFocus
              className="bg-surface-container-low text-on-surface px-3 h-12 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary font-body-lg text-body-lg text-center tracking-wider"
              placeholder="628100293800..."
              inputMode="numeric"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.replace(/\s/g, ''))}
            />
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              عند المسح بماسح خارجي يُكتب الرمز مباشرة ثم Enter
            </span>
          </div>
        </form>
      </Modal>
    </div>
  )
}
