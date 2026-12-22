import { useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { Capacitor } from '@capacitor/core'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { formatExpiry, formatNumber, isExpired } from '../lib/format'
import { normalizeBarcode, scanBarcode } from '../lib/scanner'
import { categoryIcon, getProductsForSale } from '../lib/stock'
import {
  availableUnits,
  distributeDiscount,
  getBatchUnitCost,
  getBatchUnitPrice,
  getUnitCost,
  getUnitPrice,
  invoiceLabel,
  packPerUnit,
  pillsPerUnit,
  stockInUnits,
  unitLabel,
} from '../lib/units'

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

// One cart line per product and unit, so packs and strips of a product can be sold together.
const lineKey = (productId, unit) => `${productId}:${unit}`

export default function POS() {
  const location = useLocation()
  const navigate = useNavigate()
  const autoScanRef = useRef(location.state?.autoScan === true)
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [rxOnly, setRxOnly] = useState(false)

  const [cart, setCart] = useState(() => {
    try {
      const saved = localStorage.getItem('pos-cart-v1')

      if (saved) {
        // Carts saved before a product could have several lines were keyed by product id.
        return Object.fromEntries(
          Object.values(JSON.parse(saved)).map((line) => {
            const unit = line.unit || 'pack'
            const key = lineKey(line.id, unit)
            return [key, { ...line, unit, key }]
          }),
        )
      }

      return {}
    } catch {
      return {}
    }
  })

  const [cartOpen, setCartOpen] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [adjustOpen, setAdjustOpen] = useState(false)
  const [finalPrice, setFinalPrice] = useState(() => localStorage.getItem('pos-discount-v1') || '')
  const [scanOpen, setScanOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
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

  const invoiceNo = useLiveQuery(() => db.nextInvoiceNumber(), [], '')

  useEffect(() => {
    localStorage.setItem('pos-cart-v1', JSON.stringify(cart))
  }, [cart])

  useEffect(() => {
    localStorage.setItem('pos-discount-v1', finalPrice)
  }, [finalPrice])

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

  const loadedProducts = useLiveQuery(() => getProductsForSale())
  const products = loadedProducts || []
  const productsById = useMemo(() => Object.fromEntries(products.map((p) => [p.id, p])), [products])

  const batches =
    useLiveQuery(
      () => db.batches.filter((b) => Number(b.quantity) > 0 && !isExpired(b.expiry_date)).toArray(),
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

  const categories = buildCategories(products)

  const filtered = products.filter((p) => {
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

  // Largest quantity this line can have, given what the product's other lines already take.
  const maxQty = (item, ignoreKey = null) => {
    const product = productsById[item.id] || item
    const batch = findBatch(item.id, item.batch_id)
    let packs = Number(product.stock) || 0
    let inBatch = batch ? Number(batch.quantity) || 0 : Infinity

    for (const line of items) {
      if (line.id !== item.id || line.key === item.key || line.key === ignoreKey) {
        continue
      }

      const used = line.qty * (Number(line.pack_per_unit) || 1)
      packs -= used

      if (batch && line.batch_id === batch.id) {
        inBatch -= used
      }
    }

    return stockInUnits({ ...item, stock: Math.min(packs, inBatch) }, item.unit || 'pack')
  }

  // Earliest batch with room for at least one whole unit, or null to draw from several.
  const batchForUnit = (line) =>
    (batchesByProduct[line.id] || []).find((b) => maxQty({ ...line, batch_id: b.id }) >= 1) || null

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

  // Price of the next one added: that of the cart line, or of the batch it would come from.
  const nextPrice = (product, unit) => {
    const key = lineKey(product.id, unit)
    const line = cart[key] || { ...product, key, unit }

    return resolveUnitPrice({ ...line, batch_id: line.batch_id || batchForUnit(line)?.id })
  }

  // Cost of a pack: that of the first batch that has one, or the product's own.
  const nextCost = (product) => {
    const batch = (batchesByProduct[product.id] || []).find((b) => Number(b.cost_per_unit) > 0)
    return batch ? getBatchUnitCost(batch, product, 'pack') : getUnitCost(product, 'pack')
  }

  // Fills in what depends on the line's unit and batch.
  const priceLine = (line) => ({
    ...line,
    unit_price: resolveUnitPrice(line),
    unit_cost: resolveUnitCost(line),
    pills_per_unit: pillsPerUnit(line, line.unit),
    pack_per_unit: packPerUnit(line, line.unit),
  })

  const changeUnit = (item, unit) => {
    if (unit === item.unit) {
      return
    }

    const key = lineKey(item.id, unit)
    const existing = cart[key]
    const chosen = findBatch(item.id, item.batch_id)
    let line = existing

    if (!line) {
      line = { ...item, unit }
      const batch = chosen && maxQty(line) >= 1 ? chosen : batchForUnit(line)
      line = priceLine({ ...line, batch_id: batch ? batch.id : null })
    }

    const available = maxQty(line, item.key)
    const qty = Math.min((existing?.qty || 0) + item.qty, available)

    if (qty <= (existing?.qty || 0)) {
      showToast(
        'الكمية غير متوفرة',
        `لا تتوفر كمية كافية من ${item.name} للبيع كـ${unitLabel(unit)}.`,
        'warning',
      )
      return
    }

    setCart((prev) => {
      const next = {}

      // Same place in the list, joined with the line that already has this unit.
      for (const [k, value] of Object.entries(prev)) {
        if (k === key || (k === item.key && !existing)) {
          next[key] = { ...line, key, qty }
        } else if (k !== item.key) {
          next[k] = value
        }
      }

      return next
    })
  }

  const changeBatch = (item, batchId) => {
    const line = priceLine({ ...item, batch_id: batchId })
    const available = maxQty(line)

    if (available < 1) {
      showToast(
        'الكمية غير متوفرة',
        `لا تكفي هذه الدفعة من ${item.name} للبيع كـ${unitLabel(item.unit)}.`,
        'warning',
      )
      return
    }

    setCart((prev) =>
      prev[item.key]
        ? { ...prev, [item.key]: { ...line, qty: Math.min(prev[item.key].qty, available) } }
        : prev,
    )
  }

  const addToCart = (product, unit = 'pack') => {
    const key = lineKey(product.id, unit)
    const existing = cart[key]

    if (existing) {
      const max = maxQty(existing)

      if (existing.qty + 1 > max) {
        showToast(
          'الكمية غير متوفرة',
          `الكمية المتاحة من ${product.name} هي ${max} ${unitLabel(unit)}.`,
          'warning',
        )
        return
      }

      setCart((prev) => ({ ...prev, [key]: { ...existing, qty: existing.qty + 1 } }))
    } else {
      const line = { ...product, key, unit, batch_id: null, qty: 1 }

      if (maxQty(line) < 1) {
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

      const batch = batchForUnit(line)
      setCart((prev) => ({ ...prev, [key]: priceLine({ ...line, batch_id: batch?.id || null }) }))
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
      products.find((p) => p.barcode && normalizeBarcode(p.barcode) === normalized) ||
      products.find((p) => p.sku && p.sku.trim().toLowerCase() === raw.toLowerCase())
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
      const current = prev[item.key]

      if (!current) {
        return prev
      }

      const qty = current.qty + delta

      if (qty <= 0) {
        const { [item.key]: _removed, ...rest } = prev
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
        [item.key]: {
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

        const sale = await db.executeOfflineSale({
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
            ? `تم تسجيل الفاتورة ${invoiceLabel(sale)} بمبلغ ${formatNumber(total)} ₪ بعد خصم ${formatNumber(discount)} ₪.`
            : `تم تسجيل الفاتورة ${invoiceLabel(sale)} بمبلغ ${formatNumber(total)} ₪ بنجاح.`,
        )
      } catch (err) {
        showToast('لم يكتمل البيع', err.message, 'error')
      } finally {
        setCompleting(false)
      }
    }
  }

  const isWide = () => window.matchMedia('(min-width: 1024px)').matches

  const sorted = [...filtered.filter((p) => p.stock > 0), ...filtered.filter((p) => !(p.stock > 0))]

  const chipClass = (selected) =>
    `flex items-center gap-1.5 px-4 h-10 rounded-full text-label-md whitespace-nowrap shrink-0 transition-colors ${selected ? 'bg-primary text-on-primary' : 'bg-surface-container-lowest text-on-surface-variant border border-outline-variant/50 hover:bg-surface-container'}`

  return (
    <div
      className={`p-space-md lg:pb-space-md lg:grid lg:grid-cols-[minmax(0,1fr)_25rem] lg:gap-space-lg lg:items-start ${items.length > 0 ? 'pb-24' : ''}`}
    >
      <div className="flex flex-col gap-space-sm min-w-0">
        <div className="sticky top-[var(--header-height)] z-30 -mx-space-md px-space-md -mt-space-md pt-space-md pb-space-xs bg-background flex items-center gap-space-sm">
          <div className="relative flex-1 min-w-0">
            <span className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-primary">
              <span className="material-symbols-outlined text-[22px]">search</span>
            </span>
            <input
              className="w-full h-12 pr-11 pl-11 rounded-xl bg-surface-container-lowest text-body-lg text-on-surface"
              placeholder="ابحث بالاسم أو الباركود"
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
                className="absolute inset-y-0 left-0 w-11 flex items-center justify-center text-on-surface-variant"
              >
                <span className="material-symbols-outlined text-[20px]">close</span>
              </button>
            )}
          </div>
          <button
            onClick={handleScan}
            aria-label="مسح الباركود"
            className="flex items-center justify-center gap-1.5 h-12 px-3 rounded-xl bg-primary text-on-primary text-label-lg active:scale-95 transition-transform shrink-0"
          >
            <span className="material-symbols-outlined text-[24px]">barcode_scanner</span>
            <span className="hidden sm:inline">مسح الباركود</span>
          </button>
        </div>
        <div className="flex items-center gap-space-xs overflow-x-auto -mx-margin px-margin scrollbar-hide">
          <button onClick={() => setCategory('all')} className={chipClass(category === 'all')}>
            الكل
          </button>
          <button
            onClick={() => setRxOnly((v) => !v)}
            aria-label="الأصناف بوصفة فقط"
            aria-pressed={rxOnly}
            className={chipClass(rxOnly)}
          >
            <span className="material-symbols-outlined text-[18px]">prescriptions</span>
            بوصفة فقط
          </button>
          {categories.map((c) => (
            <button onClick={() => setCategory(c)} className={chipClass(category === c)} key={c}>
              <span className="material-symbols-outlined text-[18px]">{categoryIcon(c)}</span>
              {c}
            </button>
          ))}
        </div>
        {!loadedProducts ? null : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-10 bg-surface-container-lowest rounded-xl shadow-sm text-center px-4">
            <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
              <span className="material-symbols-outlined text-3xl">
                {products.length === 0 ? 'inventory_2' : 'search_off'}
              </span>
            </div>
            <p className="text-label-lg text-on-surface">
              {products.length === 0 ? 'لا توجد أصناف للبيع بعد' : 'لا توجد أصناف مطابقة'}
            </p>
            <p className="text-body-sm text-on-surface-variant mt-1">
              {products.length === 0
                ? 'أضف أول صنف مع سعره وكميته، وسيظهر هنا للبيع.'
                : 'جرّب اسماً آخر أو اختر «الكل».'}
            </p>
            {products.length === 0 && (
              <button
                onClick={() => navigate('/inventory', { state: { add: true } })}
                className="mt-space-sm h-11 px-5 rounded-xl bg-primary text-on-primary text-label-lg flex items-center gap-1.5"
              >
                <span className="material-symbols-outlined text-[20px]">add</span>إضافة صنف
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-space-sm">
            {sorted.map((product) => {
              const outOfStock = product.stock <= 0
              const lowStock = !outOfStock && product.stock <= (product.low_stock_threshold ?? 2)
              const cost = nextCost(product)

              return (
                <article
                  className="bg-surface-container-lowest rounded-xl p-space-sm flex flex-col justify-between gap-space-sm shadow-sm"
                  key={product.id}
                >
                  <div className="flex items-start gap-space-sm">
                    <span
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${outOfStock ? 'bg-surface-container text-outline' : 'bg-primary/10 text-primary'}`}
                    >
                      <span className="material-symbols-outlined text-[24px]">
                        {categoryIcon(product.category)}
                      </span>
                    </span>
                    <div className="flex-1 min-w-0">
                      <h4 className="text-body-lg font-semibold text-on-surface break-words">
                        {product.name}
                      </h4>
                      {product.scientific && (
                        <p className="text-body-sm text-on-surface-variant break-words">
                          <bdi>{product.scientific}</bdi>
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1 text-label-md">
                        <span
                          className={
                            outOfStock || lowStock ? 'text-error font-semibold' : 'text-secondary'
                          }
                        >
                          {outOfStock
                            ? product.expired_stock > 0
                              ? 'منتهي الصلاحية'
                              : 'نفد من المخزون'
                            : `${lowStock ? 'باقي' : 'متوفر'} ${formatStock(product.stock)} علبة`}
                        </span>
                        {product.rx && (
                          <span className="px-2 rounded-full bg-error-container text-on-error-container">
                            بوصفة
                          </span>
                        )}
                        {cost > 0 && (
                          <span className="text-on-surface-variant">
                            التكلفة {formatNumber(cost)} ₪
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  {!outOfStock && (
                    <div className="flex flex-wrap gap-space-xs">
                      {availableUnits(product).map((unit) => {
                        const inCart = cart[lineKey(product.id, unit)]?.qty || 0

                        return (
                          <button
                            onClick={() => addToCart(product, unit)}
                            aria-label={`إضافة ${product.name} (${unitLabel(unit)})`}
                            className={`relative flex-1 min-w-[5.5rem] min-h-[3.25rem] px-2 py-1 rounded-xl flex flex-col items-center justify-center active:scale-95 transition-all ${inCart > 0 ? 'bg-primary text-on-primary' : 'bg-primary/10 text-primary hover:bg-primary/20'}`}
                            key={unit}
                          >
                            <span className="text-label-md flex items-center gap-0.5 whitespace-nowrap">
                              <span className="material-symbols-outlined text-[16px]">add</span>
                              {unitLabel(unit)}
                              {inCart > 0 && <b>({inCart})</b>}
                            </span>
                            <span className="text-label-lg font-bold whitespace-nowrap">
                              {formatNumber(nextPrice(product, unit))} ₪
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
      </div>
      {cartOpen && items.length > 0 && (
        <div
          className="lg:hidden fixed inset-0 z-[44] bg-inverse-surface/40"
          onClick={() => setCartOpen(false)}
        />
      )}
      <aside
        className={`${items.length > 0 ? 'flex' : 'hidden lg:flex'} flex-col fixed lg:sticky inset-x-0 lg:inset-x-auto bottom-[var(--bottom-bar-height)] lg:bottom-auto lg:top-[calc(var(--header-height)+1rem)] z-[45] lg:z-10 max-h-[calc(100dvh-var(--header-height)-var(--bottom-bar-height)-1.5rem)] lg:max-h-[calc(100dvh-var(--header-height)-2rem)] bg-surface-container-lowest rounded-t-2xl lg:rounded-2xl shadow-[0_-8px_30px_rgba(0,0,0,0.14)] lg:shadow-card overflow-hidden`}
        aria-label="الفاتورة الحالية"
      >
        <button
          type="button"
          onClick={() => !isWide() && setCartOpen((v) => !v)}
          aria-label="فتح أو إغلاق السلة"
          aria-expanded={cartOpen}
          className={`shrink-0 w-full px-margin py-3 flex items-center justify-between gap-space-sm text-right lg:cursor-default lg:bg-surface-container-lowest lg:text-on-surface ${cartOpen ? 'bg-surface-container-lowest text-on-surface' : 'bg-primary text-on-primary'}`}
        >
          <span className="flex items-center gap-space-sm min-w-0">
            <span className="material-symbols-outlined text-[24px] shrink-0">shopping_cart</span>
            <span className="flex flex-col min-w-0">
              <span className="text-label-lg font-bold">
                {cartOpen ? 'الفاتورة الحالية' : <span className="lg:hidden">عرض السلة</span>}
                {!cartOpen && <span className="hidden lg:inline">الفاتورة الحالية</span>}
              </span>
              <span className="text-label-md opacity-90">
                {itemCount > 0 ? `عدد القطع: ${itemCount}` : `فاتورة رقم ${invoiceNo}`}
              </span>
            </span>
          </span>
          <span className="flex items-center gap-space-xs shrink-0">
            <span className="text-headline-md font-bold">{formatNumber(total)} ₪</span>
            <span
              className={`lg:hidden material-symbols-outlined text-[24px] transition-transform ${cartOpen ? 'rotate-180' : ''}`}
            >
              expand_less
            </span>
          </span>
        </button>
        {items.length === 0 ? (
          <div className="px-space-md pb-space-xl pt-space-md text-center">
            <span className="material-symbols-outlined text-[40px] text-outline">
              add_shopping_cart
            </span>
            <p className="text-body-md text-on-surface-variant mt-1">
              اضغط على سعر الصنف لإضافته إلى الفاتورة.
            </p>
          </div>
        ) : (
          <>
            <div
              className={`${cartOpen ? 'flex' : 'hidden'} lg:flex flex-col gap-space-sm flex-1 min-h-0 overflow-y-auto overscroll-contain px-margin py-space-xs`}
            >
              {items.map((item) => {
                const gross = lineAmount(item)
                const storedCost = Number(item.unit_cost)

                const unitCost =
                  (Number.isFinite(storedCost) && storedCost > 0
                    ? storedCost
                    : getUnitCost(item, item.unit || 'pack')) || 0

                const discountShare =
                  discount !== 0 && subtotal > 0 ? discount * (gross / subtotal) : 0

                const profit = gross - discountShare - unitCost * (item.qty || 1)
                const units = availableUnits(item)
                const itemBatches = batchesByProduct[item.id] || []

                return (
                  <div
                    className="flex flex-col gap-space-xs p-space-sm bg-surface-container-low rounded-xl shrink-0"
                    key={item.key}
                  >
                    <div className="flex items-start justify-between gap-space-sm">
                      <h5 className="text-label-lg text-on-surface min-w-0 break-words">
                        {item.name}
                      </h5>
                      <span className="text-body-lg text-primary font-bold shrink-0">
                        {formatNumber(gross)} ₪
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-space-xs">
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => changeQty(item, -1)}
                          aria-label={item.qty > 1 ? 'إنقاص الكمية' : 'حذف من الفاتورة'}
                          className="w-10 h-10 rounded-lg bg-surface-container-highest text-on-surface flex items-center justify-center active:scale-95"
                        >
                          <span className="material-symbols-outlined text-[20px]">
                            {item.qty > 1 ? 'remove' : 'delete'}
                          </span>
                        </button>
                        <span className="min-w-[2.25rem] text-center text-body-lg font-bold text-on-surface">
                          {item.qty}
                        </span>
                        <button
                          onClick={() => changeQty(item, 1)}
                          aria-label="زيادة الكمية"
                          className="w-10 h-10 rounded-lg bg-primary text-on-primary flex items-center justify-center active:scale-95"
                        >
                          <span className="material-symbols-outlined text-[20px]">add</span>
                        </button>
                      </div>
                      {units.length > 1 ? (
                        <div className="flex items-center p-0.5 rounded-lg bg-surface-container-highest">
                          {units.map((unit) => (
                            <button
                              onClick={() => changeUnit(item, unit)}
                              aria-pressed={(item.unit || 'pack') === unit}
                              className={`h-9 px-3 rounded-md text-label-md whitespace-nowrap transition-colors ${(item.unit || 'pack') === unit ? 'bg-surface-container-lowest text-primary font-bold shadow-sm' : 'text-on-surface-variant'}`}
                              key={unit}
                            >
                              {unitLabel(unit)}
                            </button>
                          ))}
                        </div>
                      ) : (
                        <span className="text-label-md text-on-surface-variant">
                          {unitLabel(item.unit)}
                        </span>
                      )}
                    </div>
                    <p className="text-body-sm text-on-surface-variant">
                      سعر ال{unitLabel(item.unit)} {formatNumber(item.unit_price ?? item.price)} ₪
                      {unitCost > 0 && ` · التكلفة ${formatNumber(unitCost)} ₪`} ·{' '}
                      <b className={profit >= 0 ? 'text-secondary' : 'text-error'}>
                        {profit >= 0 ? 'الربح' : 'الخسارة'} {formatNumber(Math.abs(profit))} ₪
                      </b>
                    </p>
                    {itemBatches.length > 1 && (
                      <label className="flex flex-col gap-1 text-label-md text-on-surface-variant">
                        الدفعة
                        <select
                          className="w-full h-10 rounded-lg bg-surface-container-lowest text-body-sm text-on-surface"
                          value={findBatch(item.id, item.batch_id) ? item.batch_id : ''}
                          onChange={(e) => changeBatch(item, e.target.value || null)}
                        >
                          <option value="">تلقائي: الأقرب انتهاءً أولاً</option>
                          {itemBatches.map((batch) => (
                            <option value={batch.id} key={batch.id}>
                              {[
                                batch.batch_number || 'بدون رقم',
                                `تنتهي ${formatExpiry(batch.expiry_date)}`,
                                `${formatStock(batch.quantity)} علبة`,
                                `${formatNumber(resolveUnitPrice({ ...item, batch_id: batch.id }))} ₪`,
                              ].join(' · ')}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                  </div>
                )
              })}
              <button
                onClick={() => setAdjustOpen((v) => !v)}
                aria-expanded={adjustOpen}
                className="shrink-0 w-full min-h-[2.75rem] flex items-center justify-between gap-space-sm px-space-sm rounded-xl border border-outline-variant/60 text-label-md text-on-surface"
              >
                <span className="flex items-center gap-1.5">
                  <span className="material-symbols-outlined text-[20px] text-primary">sell</span>
                  خصم أو تغيير السعر النهائي
                </span>
                <span className="material-symbols-outlined text-[20px] text-on-surface-variant">
                  {adjustOpen ? 'expand_less' : 'expand_more'}
                </span>
              </button>
              {adjustOpen && (
                <label className="shrink-0 flex flex-col gap-1 text-label-md text-on-surface">
                  المبلغ الذي سيدفعه الزبون (₪)
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    inputMode="decimal"
                    placeholder={formatNumber(subtotal)}
                    className="w-full h-12 px-3 rounded-lg bg-surface-container-lowest text-body-lg text-primary font-bold"
                    value={finalPrice}
                    onChange={(e) => setFinalPrice(e.target.value)}
                  />
                  <span className="text-body-sm text-on-surface-variant">
                    أقل من المجموع يُحسب خصماً، وأكثر منه يُحسب تقريباً. اتركه فارغاً لإبقاء السعر.
                  </span>
                </label>
              )}
            </div>
            <div
              className={`${cartOpen ? 'flex' : 'hidden'} lg:flex flex-col gap-1 shrink-0 px-margin pt-space-sm pb-space-md border-t border-outline-variant/40`}
            >
              {discount !== 0 && (
                <>
                  <div className="flex items-center justify-between text-label-md text-on-surface-variant">
                    <span>المجموع</span>
                    <span>{formatNumber(subtotal)} ₪</span>
                  </div>
                  <div
                    className={`flex items-center justify-between text-label-md ${discount > 0 ? 'text-error' : 'text-secondary'}`}
                  >
                    <span>{discount > 0 ? 'الخصم' : 'التقريب (زيادة)'}</span>
                    <span>
                      {discount > 0 ? '−' : '+'} {formatNumber(Math.abs(discount))} ₪
                    </span>
                  </div>
                </>
              )}
              <div className="flex items-center justify-between text-label-md">
                <span className="text-on-surface-variant">
                  {netProfit >= 0 ? 'ربح الفاتورة' : 'خسارة الفاتورة'}
                </span>
                <span className={`font-bold ${netProfit >= 0 ? 'text-secondary' : 'text-error'}`}>
                  {formatNumber(Math.abs(netProfit))} ₪
                </span>
              </div>
              <button
                onClick={() => setConfirmOpen(true)}
                className="mt-1 w-full min-h-[3.25rem] px-space-md rounded-xl bg-primary text-on-primary flex items-center justify-between gap-space-sm shadow-md active:scale-[0.99] transition-transform"
              >
                <span className="text-body-lg font-bold">إتمام البيع</span>
                <span className="text-headline-sm font-bold">{formatNumber(total)} ₪</span>
              </button>
            </div>
          </>
        )}
      </aside>
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="تأكيد البيع"
        subtitle={`فاتورة رقم ${invoiceNo}`}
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
        <div className="flex flex-col items-center text-center gap-1 py-space-sm">
          <span className="text-body-md text-on-surface-variant">المطلوب من الزبون</span>
          <span className="text-[40px] leading-[56px] font-bold text-primary">
            {formatNumber(total)} ₪
          </span>
          <span className="text-body-md text-on-surface-variant">
            عدد القطع: {itemCount}
            {discount > 0 && ` · بعد خصم ${formatNumber(discount)} ₪`}
            {roundUp > 0 && ` · بعد تقريب ${formatNumber(roundUp)} ₪`}
          </span>
        </div>
      </Modal>
      <Modal
        open={scanOpen}
        onClose={() => {
          setScanOpen(false)
          setManualCode('')
        }}
        title="إضافة بالباركود"
        subtitle="يُضاف الصنف إلى الفاتورة مباشرة"
        icon="barcode_scanner"
        iconClass="bg-primary/10 text-primary"
        footer={
          <button
            onClick={submitManualCode}
            className="w-full h-12 bg-primary text-on-primary font-label-lg text-label-lg rounded-xl active:scale-[0.98] transition-transform shadow-sm flex items-center justify-center gap-1.5"
          >
            <span className="material-symbols-outlined text-[18px]">add_shopping_cart</span>
            <span>إضافة إلى الفاتورة</span>
          </button>
        }
      >
        <form onSubmit={submitManualCode} className="flex flex-col gap-space-md">
          <div className="flex flex-col gap-1">
            <label className="font-label-sm text-label-sm text-on-surface-variant">
              الرقم المطبوع تحت الباركود على العبوة
            </label>
            <input
              dir="ltr"
              autoFocus
              className="bg-surface-container-low text-on-surface px-3 h-12 rounded-lg focus:outline-none focus:ring-2 focus:ring-primary font-body-lg text-body-lg text-center tracking-wider"
              placeholder="6281002938001"
              inputMode="numeric"
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value.replace(/\s/g, ''))}
            />
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              إذا كان عندك ماسح باركود، امسح العبوة وسيُضاف الصنف وحده.
            </span>
          </div>
        </form>
      </Modal>
    </div>
  )
}
