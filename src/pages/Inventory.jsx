import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import ExpiryHint from '../components/ExpiryHint'
import SupplierPicker from '../components/SupplierPicker'
import Modal from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { NO_EXPIRY, expiryStatus, formatNumber } from '../lib/format'
import { normalizeBarcode, scanBarcode } from '../lib/scanner'
import { categoryIcon, getProductsWithStock } from '../lib/stock'
import { hasSubUnits } from '../lib/units'

/**
 * The main product name, SKU and barcode accept no Arabic letters or digits.
 */
const stripArabic = (value) =>
  String(value || '').replace(
    /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF\u0660-\u0669\u06F0-\u06F9]+/g,
    '',
  )

/**
 * The Arabic name accepts no Latin letters.
 */
const stripLatin = (value) => String(value || '').replace(/[A-Za-z]+/g, '')

const isRxCategory = (category) => category.includes('(Rx)')

const stockBadge = (stock, threshold, expired) => {
  if (expired > 0) {
    return {
      label:
        expired >= stock
          ? `منتهي الصلاحية، ${formatNumber(stock)} علبة`
          : `${formatNumber(stock)} علبة، منها ${formatNumber(expired)} منتهية`,
      cls: 'bg-error-container text-on-error-container',
    }
  }

  return stock <= (threshold ?? 2)
    ? {
        label: stock > 0 ? `ناقص، باقي ${formatNumber(stock)} علبة` : 'نافد',
        cls: 'bg-error-container text-on-error-container',
      }
    : {
        label: `متوفر ${formatNumber(stock)} علبة`,
        cls: 'bg-secondary-container text-on-secondary-container',
      }
}

const EMPTY_PRODUCT = {
  name: '',
  scientific: '',
  sku: '',
  barcode: '',
  category: 'أدوية عامة (OTC)',
  price: '',
  cost: '',
  pack_strips: '',
  pack_pills: '',
  supplier: '',
  low_stock_threshold: '2',
}

const EMPTY_BATCH = {
  batch_number: '',
  quantity: '',
  expiry_date: '',
  shelf: '',
  cost_per_unit: '',
  price_per_unit: '',
}

const CATEGORIES = [
  'أدوية عامة (OTC)',
  'وصفة طبية فقط (Rx)',
  'فيتامينات ومكملات',
  'مستحضرات تجميل وعناية',
]

export default function Inventory() {
  const location = useLocation()
  const navigate = useNavigate()
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState('all')
  const [stockFilter, setStockFilter] = useState('all')
  const [addOpen, setAddOpen] = useState(false)
  const [detail, setDetail] = useState(null)
  const [editForm, setEditForm] = useState(null)
  const [form, setForm] = useState(EMPTY_PRODUCT)
  const [batchForm, setBatchForm] = useState(EMPTY_BATCH)
  const [newBatch, setNewBatch] = useState(EMPTY_BATCH)
  const [scanning, setScanning] = useState(false)
  const [pin, setPin] = useState('')
  const [pinRequest, setPinRequest] = useState(null)
  const [qtyChange, setQtyChange] = useState(null)
  const EDIT_PIN = '2006'

  const requirePin = (onOk) =>
    setPinRequest({
      ok: onOk,
    })

  const submitPin = () => {
    if (pinRequest) {
      if (String(pin).trim() === EDIT_PIN) {
        const { ok: onOk } = pinRequest
        setPinRequest(null)
        setPin('')
        onOk()
      } else {
        showToast('الرمز خاطئ', 'لا يمكنك إجراء التعديل — الرمز الذي أدخلته غير صحيح.', 'error')
      }
    }
  }

  const { showToast } = useToast()

  // The main name keeps no Arabic letters; says so instead of dropping them silently.
  const englishName = (value) => {
    const name = stripArabic(value)

    if (name !== value) {
      showToast('الاسم الأساسي بالإنجليزي', 'اكتب الاسم العربي في الخانة التي تحته.', 'info')
    }

    return name
  }

  useEffect(() => {
    if (location.state?.add === true) {
      openAdd()
      window.history.replaceState({}, '')
    }
  }, [])

  const loadedProducts = useLiveQuery(() => getProductsWithStock())
  const products = loadedProducts || []

  const wantedId = location.state?.productId

  useEffect(() => {
    const product = wantedId && products.find((p) => p.id === wantedId)

    if (product) {
      setDetail(product)
      navigate('.', { replace: true, state: null })
    }
  }, [wantedId, products])

  const suppliers =
    useLiveQuery(
      () =>
        db.accounts
          .filter((a) => a.category === 'supplier' || a.debt_type === 'payable')
          .toArray()
          .then((rows) =>
            Array.from(new Set(rows.map((a) => String(a.name || '').trim()).filter(Boolean))).sort(
              (a, b) => a.localeCompare(b, 'ar'),
            ),
          ),
      [],
      [],
    ) || []

  const _56 =
    useLiveQuery(
      () =>
        detail
          ? db.batches.where('product_id').equals(detail.id).sortBy('expiry_date')
          : Promise.resolve([]),
      [detail],
      [],
    ) || []

  const categoryOptions = [
    'all',
    ...Array.from(new Set(products.map((p) => p.category).filter(Boolean))),
  ]

  const stats = products.reduce(
    (acc, p) => {
      acc.total++

      if (p.stock <= 0) {
        acc.out++
      } else if (p.stock <= (p.low_stock_threshold ?? 2)) {
        acc.low++
      }

      acc.value += p.stock * Number(p.price || 0)

      return acc
    },
    {
      total: 0,
      out: 0,
      low: 0,
      value: 0,
    },
  )

  const filtered = products.filter((p) => {
    const q = query.trim().toLowerCase()

    const matchesQuery =
      !q ||
      p.name.toLowerCase().includes(q) ||
      (p.scientific || '').toLowerCase().includes(q) ||
      (p.sku || '').toLowerCase().includes(q) ||
      normalizeBarcode(p.barcode).includes(normalizeBarcode(q))

    const matchesCategory = category === 'all' || p.category === category
    let matchesStock = true

    if (stockFilter !== 'all') {
      if (stockFilter === 'low') {
        matchesStock = p.stock > 0 && p.stock <= (p.low_stock_threshold ?? 2)
      }
      if (stockFilter === 'out') {
        matchesStock = p.stock <= 0
      }
      if (stockFilter === 'optimal') {
        matchesStock = p.stock > (p.low_stock_threshold ?? 2)
      }
    }

    return matchesQuery && matchesCategory && matchesStock
  })

  const openAdd = () => {
    setForm(EMPTY_PRODUCT)
    setBatchForm(EMPTY_BATCH)
    setAddOpen(true)
  }

  const scan = async () => {
    setScanning(true)

    try {
      const result = await scanBarcode()

      if (result.status === 'ok') {
        return result.code
      }

      if (result.status === 'unsupported') {
        showToast(
          'المسح متاح على تطبيق أندرويد فقط',
          'اكتب الرمز يدوياً في خانة الباركود أو استخدم ماسحاً خارجياً.',
          'info',
        )
      } else if (result.status === 'module-unavailable') {
        showToast('المسح غير متوفر', 'اكتب الرمز يدوياً في خانة الباركود.', 'warning')
      } else if (result.status === 'error') {
        showToast('تعذر المسح', 'حدثت مشكلة بالماسح — اكتب الرمز يدوياً.', 'error')
      }

      return null
    } finally {
      setScanning(false)
    }
  }

  const scanNewProduct = async () => {
    const code = await scan()

    if (!code) {
      return
    }

    const existing = products.find(
      (p) => p.barcode && normalizeBarcode(p.barcode) === normalizeBarcode(code),
    )

    if (existing) {
      showToast('الصنف مسجل مسبقاً', `${existing.name} موجود بالفعل بهذا الباركود.`)
      return
    }

    setForm({
      ...EMPTY_PRODUCT,
      barcode: code,
    })

    setBatchForm(EMPTY_BATCH)
    setAddOpen(true)
    showToast(
      'تم التقاط الباركود',
      `أكمل بيانات الصنف الجديد (${code}) وسيُربط الرمز به عند الحفظ.`,
    )
  }

  const scanIntoForm = async () => {
    const code = await scan()

    if (code) {
      setForm((prev) => ({
        ...prev,
        barcode: code,
      }))
      showToast('تم التقاط الباركود', `الرمز: ${code}`)
    }
  }

  const saveProduct = async (e) => {
    e.preventDefault()

    if (!form.name.trim()) {
      showToast('اكتمال البيانات مطلوب', 'أدخل اسم الصنف التجاري أولاً.', 'warning')
      return
    }

    if (!form.price || !Number.isFinite(Number(form.price)) || Number(form.price) <= 0) {
      showToast('سعر البيع مطلوب', 'أدخل سعر بيع صحيحاً للعلبة قبل الحفظ.', 'warning')
      return
    }

    if (!form.cost || !Number.isFinite(Number(form.cost)) || Number(form.cost) <= 0) {
      showToast('تكلفة الشراء مطلوبة', 'أدخل تكلفة الشراء (سعر التكلفة) قبل الحفظ.', 'warning')
      return
    }

    if (
      !batchForm.quantity ||
      !Number.isFinite(Number(batchForm.quantity)) ||
      Number(batchForm.quantity) <= 0
    ) {
      showToast('الكمية مطلوبة', 'اكتب كم علبة عندك قبل الحفظ.', 'warning')
      return
    }

    const strips = Number(form.pack_strips)
    const pills = Number(form.pack_pills)
    const noPack = form.pack_strips === '' && form.pack_pills === ''

    if (
      !noPack &&
      (!Number.isFinite(strips) ||
        !Number.isFinite(pills) ||
        strips < 1 ||
        pills < 1 ||
        pills % strips !== 0)
    ) {
      showToast(
        'بيانات العبوة غير صحيحة',
        'أدخل عدد الأشرطة وإجمالي الحبات بحيث تقبل القسمة (مثال: 20 حبة ÷ 2 شريط).',
        'warning',
      )
      return
    }

    try {
      // Both or neither, so a refused batch doesn't leave a product behind.
      await db.transaction('rw', db.products, db.batches, db.syncQueue, async () => {
        const productId = await db.addProduct({
          name: form.name.trim(),
          scientific: form.scientific.trim(),
          sku: form.sku.trim() || `SKU-${Date.now().toString().slice(-6)}`,
          barcode: normalizeBarcode(form.barcode),
          category: form.category,
          rx: isRxCategory(form.category),
          price: form.price || 0,
          cost: form.cost || null,
          pack_strips: noPack ? 0 : strips,
          pack_pills: noPack ? 0 : pills,
          supplier: form.supplier.trim(),
          low_stock_threshold: form.low_stock_threshold || 2,
          shelf: batchForm.shelf,
        })

        if (batchForm.quantity) {
          await db.addBatch({
            product_id: productId,
            batch_number: batchForm.batch_number || `${form.sku || 'BN'}-B1`,
            quantity: batchForm.quantity,
            expiry_date: batchForm.expiry_date || NO_EXPIRY,
            shelf: batchForm.shelf,
            cost_per_unit: batchForm.cost_per_unit || null,
            price_per_unit: batchForm.price_per_unit || null,
          })
        }
      })

      setAddOpen(false)
      showToast('تمت إضافة الصنف', 'الصنف جاهز للبيع الآن.')
    } catch (err) {
      showToast('تعذر الحفظ', err.message, 'error')
    }
  }

  const saveNewBatch = async (e) => {
    e.preventDefault()

    if (!detail) {
      return
    }

    const quantity = Number(newBatch.quantity)

    if (!newBatch.quantity || Number.isNaN(quantity) || quantity <= 0) {
      showToast('اكتمال البيانات مطلوب', 'حدّد كمية صحيحة أكبر من صفر.', 'warning')
      return
    }

    try {
      await db.addBatch({
        product_id: detail.id,
        batch_number: newBatch.batch_number || `${detail.sku || 'BN'}-B${_56.length + 1}`,
        quantity,
        expiry_date: newBatch.expiry_date || NO_EXPIRY,
        shelf: newBatch.shelf || detail.shelf,
        cost_per_unit: newBatch.cost_per_unit || null,
        price_per_unit: newBatch.price_per_unit || null,
      })

      setNewBatch(EMPTY_BATCH)
      showToast('تمت إضافة الكمية', 'زادت كمية الصنف في المخزون.')
    } catch (err) {
      showToast('تعذر الحفظ', err.message, 'error')
    }
  }

  const applyQuantity = async (batchId, quantity) => {
    try {
      await db.adjustBatch(batchId, quantity)
      showToast('تمت عملية الجرد', 'تم تحديث الكمية الفعلية للدفعة.')
    } catch (err) {
      showToast('تعذر الجرد', err.message, 'error')
    }
  }

  const askQuantityChange = (batchId, quantity, oldQty) => {
    setQtyChange({
      batchId,
      quantity,
      oldQty,
    })
  }

  const confirmQuantityChange = () => {
    if (!qtyChange) {
      return
    }

    const { batchId, quantity } = qtyChange
    setQtyChange(null)
    requirePin(() => applyQuantity(batchId, quantity))
  }

  const saveEdit = async () => {
    if (!editForm) {
      return
    }

    if (!editForm.name.trim()) {
      showToast('اكتمال البيانات مطلوب', 'أدخل اسم الصنف التجاري أولاً.', 'warning')
      return
    }

    const current = editForm
    const strips = Number(current.pack_strips)
    const pills = Number(current.pack_pills)

    const noPack =
      (current.pack_strips === '' || current.pack_strips == null) &&
      (current.pack_pills === '' || current.pack_pills == null)

    if (
      !noPack &&
      (!Number.isFinite(strips) ||
        !Number.isFinite(pills) ||
        strips < 1 ||
        pills < 1 ||
        pills % strips !== 0)
    ) {
      showToast(
        'بيانات العبوة غير صحيحة',
        'أدخل عدد الأشرطة وإجمالي الحبات بحيث تقبل القسمة (مثال: 20 حبة ÷ 2 شريط).',
        'warning',
      )
      return
    }

    try {
      await db.updateProduct(editForm.id, {
        name: editForm.name.trim(),
        scientific: editForm.scientific.trim(),
        sku: editForm.sku.trim() || editForm.sku,
        barcode: normalizeBarcode(editForm.barcode),
        category: editForm.category,
        shelf: editForm.shelf,
        rx: !!editForm.rx,
        price: editForm.price || 0,
        cost: editForm.cost || null,
        pack_strips: noPack ? 0 : strips,
        pack_pills: noPack ? 0 : pills,
        supplier: editForm.supplier || '',
        low_stock_threshold: editForm.low_stock_threshold || 2,
      })

      setEditForm(null)
      showToast('تم تعديل الصنف', `تم تحديث بيانات ${editForm.name} بالكامل.`)
    } catch (err) {
      showToast('تعذر التعديل', err.message, 'error')
    }
  }

  const requestSaveEdit = () => {
    requirePin(saveEdit)
  }

  const scanIntoEdit = async () => {
    const code = await scan()

    if (code) {
      setEditForm(
        (prev) =>
          prev && {
            ...prev,
            barcode: code,
          },
      )
      showToast('تم التقاط الباركود', `الرمز: ${code}`)
    }
  }

  return (
    <div className="flex flex-col gap-space-md p-space-md">
      <section className="flex items-center gap-space-sm">
        <h1 className="hidden lg:block flex-1 text-headline-md text-on-surface">المخزون</h1>
        <button
          onClick={openAdd}
          className="flex-1 lg:flex-none h-12 px-space-md rounded-xl bg-primary text-on-primary text-label-lg shadow-sm flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
        >
          <span className="material-symbols-outlined text-[22px]">add</span>إضافة صنف
        </button>
        <button
          onClick={scanNewProduct}
          disabled={scanning}
          className="flex-1 lg:flex-none h-12 px-space-md rounded-xl bg-primary/10 text-primary text-label-lg flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform disabled:opacity-60"
        >
          <span className="material-symbols-outlined text-[22px]">barcode_scanner</span>
          {scanning ? 'جارٍ المسح...' : 'إضافة بالمسح'}
        </button>
      </section>
      <section className="flex flex-col gap-space-sm">
        <div className="relative">
          <span className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-primary">
            <span className="material-symbols-outlined text-[22px]">search</span>
          </span>
          <input
            className="w-full h-12 pr-11 pl-4 rounded-xl bg-surface-container-lowest text-body-lg text-on-surface"
            placeholder="ابحث بالاسم أو الباركود"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="grid grid-cols-4 gap-space-xs">
          {[
            { key: 'all', label: 'الكل', count: stats.total, cls: 'text-on-surface' },
            {
              key: 'optimal',
              label: 'متوفر',
              count: stats.total - stats.out - stats.low,
              cls: 'text-secondary',
            },
            { key: 'low', label: 'ناقص', count: stats.low, cls: 'text-error' },
            { key: 'out', label: 'نافد', count: stats.out, cls: 'text-error' },
          ].map((item) => (
            <button
              onClick={() => setStockFilter(item.key)}
              aria-pressed={stockFilter === item.key}
              className={`flex flex-col items-center py-space-xs rounded-xl border-2 bg-surface-container-lowest transition-colors ${stockFilter === item.key ? 'border-primary' : 'border-transparent shadow-sm'}`}
              key={item.key}
            >
              <span className={`text-headline-sm font-bold ${item.cls}`}>{item.count}</span>
              <span className="text-label-md text-on-surface-variant">{item.label}</span>
            </button>
          ))}
        </div>
        {categoryOptions.length > 2 && (
          <select
            aria-label="التصنيف"
            className="w-full h-12 rounded-xl bg-surface-container-lowest text-body-md text-on-surface"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {categoryOptions.map((c) => (
              <option value={c} key={c}>
                {c === 'all' ? 'كل التصنيفات' : c}
              </option>
            ))}
          </select>
        )}
      </section>
      {!loadedProducts ? null : filtered.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-10 bg-surface-container-lowest rounded-xl shadow-sm text-center px-4">
          <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
            <span className="material-symbols-outlined text-3xl">inventory_2</span>
          </div>
          <p className="font-label-lg text-label-lg font-bold text-on-surface">
            {products.length === 0 ? 'المخزون فارغ' : 'لا توجد أصناف مطابقة'}
          </p>
          <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
            {products.length === 0
              ? 'اضغط «إضافة صنف» لإدخال أول دواء مع سعره وكميته.'
              : 'جرّب اسماً آخر أو اختر «الكل».'}
          </p>
        </div>
      ) : (
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-space-sm">
          {filtered.map((product) => {
            const badge = stockBadge(
              product.stock,
              product.low_stock_threshold,
              product.expired_stock,
            )
            const expiry = expiryStatus(product.expiry)

            return (
              <article
                className="flex flex-col p-space-sm rounded-xl bg-surface-container-lowest shadow-sm gap-space-sm justify-between"
                key={product.id}
              >
                <div className="flex items-start gap-space-sm">
                  <span className="w-11 h-11 rounded-xl bg-primary/10 text-primary shrink-0 flex items-center justify-center">
                    <span className="material-symbols-outlined text-[24px]">
                      {categoryIcon(product.category)}
                    </span>
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-space-sm">
                      <h2 className="text-body-lg font-semibold text-on-surface min-w-0 break-words">
                        {product.name}
                      </h2>
                      <span className="text-body-lg font-bold text-primary shrink-0">
                        {formatNumber(product.price)} ₪
                      </span>
                    </div>
                    {product.scientific && (
                      <p className="text-body-sm text-on-surface-variant break-words">
                        <bdi>{product.scientific}</bdi>
                      </p>
                    )}
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 mt-1">
                      <span className={`px-2.5 py-0.5 rounded-full text-label-md ${badge.cls}`}>
                        {badge.label}
                      </span>
                      {(expiry.tone === 'error' || expiry.tone === 'warning') &&
                        !(product.expired_stock > 0) && (
                          <span className="px-2.5 py-0.5 rounded-full text-label-md bg-amber-100 text-amber-800">
                            {expiry.label}
                          </span>
                        )}
                    </div>
                    <p className="text-body-sm text-on-surface-variant mt-1">
                      {[
                        product.category,
                        product.rx && !isRxCategory(product.category || '') && 'بوصفة',
                        product.shelf && `الرف ${product.shelf}`,
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-space-xs">
                  <button
                    onClick={() =>
                      setEditForm({
                        id: product.id,
                        name: product.name,
                        scientific: product.scientific || '',
                        sku: product.sku || '',
                        barcode: product.barcode || '',
                        category: product.category || 'أدوية عامة (OTC)',
                        shelf: product.shelf || '',
                        rx: product.rx,
                        price: product.price,
                        cost: product.cost ?? '',
                        pack_strips: product.pack_strips || '',
                        pack_pills: product.pack_pills || '',
                        supplier: product.supplier || '',
                        low_stock_threshold: product.low_stock_threshold || 2,
                      })
                    }
                    className="order-last min-h-[2.75rem] px-3 rounded-lg text-label-lg flex items-center justify-center gap-1.5 active:scale-95 transition-transform bg-surface-container text-on-surface"
                  >
                    <span className="material-symbols-outlined text-[18px]">edit</span>تعديل
                  </button>
                  <button
                    onClick={() => setDetail(product)}
                    className="min-h-[2.75rem] px-3 rounded-lg bg-primary/10 text-primary text-label-lg flex items-center justify-center gap-1.5 active:scale-95 transition-transform"
                  >
                    <span className="material-symbols-outlined text-[18px]">inventory_2</span>
                    الكميات
                  </button>
                </div>
              </article>
            )
          })}
        </section>
      )}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="إضافة صنف جديد"
        subtitle="الخانات التي عليها * مطلوبة"
        icon="add_box"
        iconClass="bg-primary/10 text-primary"
        footer={
          <>
            <button
              onClick={() => setAddOpen(false)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={saveProduct}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ الصنف
            </button>
          </>
        }
      >
        <form onSubmit={saveProduct} className="flex flex-col gap-space-sm">
          <div className="flex flex-col gap-1">
            <label className="text-label-md font-semibold text-on-surface">
              اسم الدواء بالإنجليزي *
            </label>
            <input
              dir="ltr"
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md text-left focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="Panadol Extra 650mg"
              value={form.name}
              onChange={(e) =>
                setForm({
                  ...form,
                  name: englishName(e.target.value),
                })
              }
            />
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              يظهر هذا الاسم في كل الشاشات.
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <label className="text-label-md font-semibold text-on-surface">
              الاسم بالعربية (اختياري)
            </label>
            <input
              className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
              placeholder="مثال: بنادول إكسترا أقراص"
              value={form.scientific}
              onChange={(e) =>
                setForm({
                  ...form,
                  scientific: stripLatin(e.target.value),
                })
              }
            />
          </div>
          <div className="grid grid-cols-2 gap-space-sm">
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface">الباركود</label>
              <div className="relative flex items-center gap-1">
                <input
                  className="w-full h-11 pr-3 pl-10 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  dir="ltr"
                  placeholder="6281002938001"
                  value={stripArabic(form.barcode)}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      barcode: stripArabic(e.target.value),
                    })
                  }
                />
                <button
                  type="button"
                  onClick={scanIntoForm}
                  disabled={scanning}
                  aria-label="مسح الباركود بالكاميرا"
                  className="absolute left-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center active:scale-90 transition-transform shrink-0 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]">
                    {scanning ? 'progress_activity animate-spin' : 'barcode_scanner'}
                  </span>
                </button>
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface">التصنيف</label>
              <select
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                value={form.category}
                onChange={(e) =>
                  setForm({
                    ...form,
                    category: e.target.value,
                  })
                }
              >
                {CATEGORIES.map((c) => (
                  <option value={c} key={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-space-sm">
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface">
                سعر الشراء للعلبة (₪) *
              </label>
              <input
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                type="number"
                placeholder="0.00"
                value={form.cost}
                onChange={(e) =>
                  setForm({
                    ...form,
                    cost: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-label-md font-semibold text-on-surface">
                سعر البيع للعلبة (₪) *
              </label>
              <input
                className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                type="number"
                placeholder="0.00"
                value={form.price}
                onChange={(e) =>
                  setForm({
                    ...form,
                    price: e.target.value,
                  })
                }
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-space-sm">
            <div className="flex flex-col gap-1">
              <label className="text-label-md text-on-surface">الكمية (علبة) *</label>
              <input
                className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                type="number"
                placeholder="50"
                value={batchForm.quantity}
                onChange={(e) =>
                  setBatchForm({
                    ...batchForm,
                    quantity: e.target.value,
                  })
                }
              />
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-label-md text-on-surface">تاريخ الانتهاء</label>
              <input
                className="w-full h-11 px-2 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                type="date"
                value={batchForm.expiry_date}
                onChange={(e) =>
                  setBatchForm({
                    ...batchForm,
                    expiry_date: e.target.value,
                  })
                }
              />
            </div>
          </div>
          <ExpiryHint date={batchForm.expiry_date} />
          <div className="p-space-sm rounded-xl bg-surface-container-low flex flex-col gap-space-xs">
            <span className="font-label-md text-label-md font-bold text-primary">
              للبيع بالشريط أو الحبة (اختياري)
            </span>
            <div className="grid grid-cols-2 gap-space-xs">
              <div className="flex flex-col gap-1">
                <label className="text-label-md text-on-surface">عدد الأشرطة</label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                  type="number"
                  min="0"
                  placeholder="2"
                  value={form.pack_strips}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      pack_strips: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md text-on-surface">عدد كل الحبات</label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                  type="number"
                  min="0"
                  placeholder="20"
                  value={form.pack_pills}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      pack_pills: e.target.value,
                    })
                  }
                />
              </div>
            </div>
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              {(() => {
                const strips = Number(form.pack_strips)
                const pills = Number(form.pack_pills)

                if (form.pack_strips === '' && form.pack_pills === '') {
                  return 'اتركهما فارغين إذا كان الصنف يُباع بالعلبة فقط.'
                }

                if (strips >= 1 && pills > 0 && pills % strips === 0) {
                  return `الشريط الواحد = ${pills / strips} حبة، وسيُحسب سعر الحبة والشريط تلقائياً من سعر البيع.`
                }

                if (strips >= 1 && pills > 0) {
                  return 'إجمالي الحبات يجب أن يقبل القسمة على عدد الأشرطة (مثال: 20 ÷ 2).'
                }

                return 'اكتب الرقمين معاً.'
              })()}
            </span>
          </div>

          <details className="rounded-xl bg-surface-container-low group">
            <summary className="min-h-[3rem] px-space-sm flex items-center justify-between gap-space-sm cursor-pointer list-none text-label-lg text-on-surface">
              تفاصيل أخرى: المورد، الرف، رقم الدفعة
              <span className="material-symbols-outlined text-[22px] shrink-0 group-open:rotate-180">
                expand_more
              </span>
            </summary>
            <div className="p-space-sm pt-0 flex flex-col gap-space-sm">
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">المورد</label>
                <SupplierPicker
                  value={form.supplier}
                  suppliers={suppliers}
                  onPick={(supplier) =>
                    setForm({
                      ...form,
                      supplier,
                    })
                  }
                />
              </div>
              <div className="grid grid-cols-2 gap-space-xs">
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">الرف</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    placeholder="B-02"
                    value={batchForm.shelf}
                    onChange={(e) =>
                      setBatchForm({
                        ...batchForm,
                        shelf: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">رقم الدفعة</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    placeholder="BN-2026-01"
                    value={batchForm.batch_number}
                    onChange={(e) =>
                      setBatchForm({
                        ...batchForm,
                        batch_number: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
            </div>
          </details>
        </form>
      </Modal>
      <Modal
        open={!!detail}
        onClose={() => setDetail(null)}
        title={detail ? detail.name : ''}
        subtitle={detail ? [detail.scientific, detail.category].filter(Boolean).join(' · ') : ''}
        icon="medical_services"
      >
        {detail && (
          <div className="flex flex-col gap-space-md">
            <div className="grid grid-cols-3 gap-space-xs">
              {[
                {
                  label: 'سعر الشراء',
                  value: detail.cost > 0 ? `${formatNumber(detail.cost)} ₪` : 'غير محدد',
                },
                { label: 'سعر البيع', value: `${formatNumber(detail.price)} ₪` },
                {
                  label: 'ربح العلبة',
                  value:
                    detail.cost > 0 ? `${formatNumber(detail.price - detail.cost)} ₪` : 'غير محدد',
                },
              ].map((item) => (
                <div
                  className="p-space-xs rounded-xl bg-surface-container-low flex flex-col items-center text-center min-w-0"
                  key={item.label}
                >
                  <span className="text-label-md text-on-surface-variant">{item.label}</span>
                  <span className="text-label-lg font-bold text-on-surface">{item.value}</span>
                </div>
              ))}
            </div>
            <p className="text-body-sm text-on-surface-variant">
              {[
                hasSubUnits(detail)
                  ? `العلبة ${detail.pack_strips} شريط، ${detail.pack_pills} حبة`
                  : 'يُباع بالعلبة فقط',
                detail.supplier && `المورد: ${detail.supplier}`,
                detail.rx && 'يحتاج وصفة',
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
            <div className="flex flex-col gap-space-xs">
              <div className="flex items-center justify-between">
                <span className="font-label-lg text-label-lg font-bold text-on-surface">
                  الكميات الموجودة
                </span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  المجموع: {formatNumber(_56.reduce((sum, b) => sum + b.quantity, 0))} علبة
                </span>
              </div>
              {_56.length === 0 && (
                <p className="font-body-sm text-body-sm text-on-surface-variant bg-surface-container-low rounded-lg p-space-sm">
                  لا توجد كمية مسجلة بعد. أضفها من الأسفل.
                </p>
              )}
              {(() => {
                return _56.map((batch) => {
                  const expiry = expiryStatus(batch.expiry_date)

                  const hasOwnCost =
                    Number.isFinite(Number(batch.cost_per_unit)) && Number(batch.cost_per_unit) > 0

                  const cost = Number(hasOwnCost ? batch.cost_per_unit : detail?.cost || 0)

                  return (
                    <div
                      className="p-space-sm rounded-xl bg-surface-container-low flex flex-col gap-space-xs"
                      key={batch.id}
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span
                            className={`w-2.5 h-2.5 rounded-full ${expiry.tone === 'error' ? 'bg-error' : expiry.tone === 'warning' ? 'bg-amber-400' : 'bg-secondary'}`}
                          />
                          <span className="font-label-md text-label-md font-bold text-on-surface truncate">
                            {batch.batch_number}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <label className="flex items-center gap-1.5 text-label-md text-on-surface-variant">
                            <input
                              type="number"
                              className="w-20 h-10 px-1 rounded-lg bg-surface-container-lowest text-on-surface text-body-lg font-bold text-center"
                              defaultValue={batch.quantity}
                              min="0"
                              onBlur={(e) => {
                                const value = Number(e.target.value)

                                if (!Number.isNaN(value) && value !== Number(batch.quantity)) {
                                  if (value < 0) {
                                    e.target.value = batch.quantity
                                    showToast(
                                      'كمية غير صالحة',
                                      'الكمية لا يمكن أن تكون سالبة.',
                                      'warning',
                                    )
                                    return
                                  }

                                  askQuantityChange(batch.id, value, Number(batch.quantity))
                                }
                              }}
                              aria-label="تحديث كمية الدفعة"
                            />
                            علبة
                          </label>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-x-space-md gap-y-1">
                        <span className="flex items-center gap-1.5 text-on-surface-variant font-label-sm text-label-sm">
                          <span className="material-symbols-outlined text-[16px]">
                            event_available
                          </span>
                          الانتهاء: {expiry.label}
                        </span>
                        <span className="flex items-center gap-1.5 text-on-surface-variant font-label-sm text-label-sm">
                          <span className="material-symbols-outlined text-[16px]">shelves</span>
                          الرف: {batch.shelf || 'غير محدد'}
                        </span>
                      </div>
                      <span className="flex flex-wrap items-center gap-1.5 text-label-md">
                        <span className="material-symbols-outlined text-[16px] text-primary">
                          payments
                        </span>
                        <span className="text-on-surface-variant">سعر الشراء للعلبة:</span>
                        {cost > 0 ? (
                          <span
                            className={`font-bold ${hasOwnCost && Number(batch.cost_per_unit) !== Number(detail?.cost) ? 'text-secondary' : 'text-on-surface'}`}
                          >
                            {formatNumber(cost)} ₪
                          </span>
                        ) : (
                          <span className="text-on-surface-variant">
                            غير محدد، يُحسب بسعر شراء الصنف
                          </span>
                        )}
                        {hasOwnCost && Number(batch.cost_per_unit) !== Number(detail?.cost) && (
                          <span className="px-1.5 py-0.5 rounded-md bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-bold">
                            لهذه الدفعة فقط
                          </span>
                        )}
                      </span>
                      {Number.isFinite(Number(batch.price_per_unit)) &&
                      Number(batch.price_per_unit) > 0 ? (
                        <span className="flex flex-wrap items-center gap-1.5 text-label-md">
                          <span className="material-symbols-outlined text-[16px] text-primary">
                            sell
                          </span>
                          <span className="text-on-surface-variant">سعر البيع للعلبة:</span>
                          <span
                            className={`font-bold ${Number(batch.price_per_unit) !== Number(detail?.price) ? 'text-secondary' : 'text-on-surface'}`}
                          >
                            {formatNumber(Number(batch.price_per_unit))} ₪
                          </span>
                          {Number(batch.price_per_unit) !== Number(detail?.price) && (
                            <span className="px-1.5 py-0.5 rounded-md bg-secondary-container text-on-secondary-container font-label-sm text-label-sm font-bold">
                              لهذه الدفعة فقط
                            </span>
                          )}
                        </span>
                      ) : null}
                    </div>
                  )
                })
              })()}
            </div>
            <form
              onSubmit={saveNewBatch}
              className="p-space-sm rounded-xl bg-surface-container-low flex flex-col gap-space-xs"
            >
              <span className="font-label-md text-label-md font-bold text-primary">
                إضافة كمية جديدة
              </span>
              <div className="grid grid-cols-2 gap-space-sm items-end">
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">الكمية (علبة) *</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    type="number"
                    min="1"
                    placeholder="50"
                    value={newBatch.quantity}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        quantity: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">تاريخ الانتهاء</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    type="date"
                    value={newBatch.expiry_date}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        expiry_date: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">سعر الشراء للعلبة</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={detail.cost > 0 ? String(detail.cost) : '0.00'}
                    value={newBatch.cost_per_unit}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        cost_per_unit: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">سعر البيع للعلبة</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder={String(detail.price)}
                    value={newBatch.price_per_unit}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        price_per_unit: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">رقم الدفعة</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    placeholder="BN-2026-02"
                    value={newBatch.batch_number}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        batch_number: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">الرف</label>
                  <input
                    className="w-full h-11 px-3 rounded-lg bg-surface-container-lowest text-on-surface text-body-md"
                    placeholder={detail.shelf || 'B-02'}
                    value={newBatch.shelf}
                    onChange={(e) =>
                      setNewBatch({
                        ...newBatch,
                        shelf: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
              <ExpiryHint date={newBatch.expiry_date} />
              <span className="text-body-sm text-on-surface-variant">
                إذا تركت الأسعار فارغة تبقى أسعار الصنف كما هي.
              </span>
              <button
                type="submit"
                className="h-12 rounded-xl bg-primary text-on-primary text-label-lg flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <span className="material-symbols-outlined text-[20px]">add</span>إضافة الكمية
              </button>
            </form>
          </div>
        )}
      </Modal>
      <Modal
        open={!!editForm}
        onClose={() => setEditForm(null)}
        title="تعديل الصنف"
        subtitle={editForm ? editForm.name : ''}
        icon="edit_note"
        iconClass="bg-primary/10 text-primary"
        footer={
          <>
            <button
              onClick={() => setEditForm(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={requestSaveEdit}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-95 transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>حفظ التعديلات
            </button>
          </>
        }
      >
        {editForm && (
          <div className="flex flex-col gap-space-sm">
            <div className="grid grid-cols-2 gap-space-sm">
              <div className="flex flex-col gap-1 col-span-2">
                <label className="text-label-md font-semibold text-on-surface">
                  اسم الدواء بالإنجليزي *
                </label>
                <input
                  dir="ltr"
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md text-left focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={editForm.name}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      name: englishName(e.target.value),
                    })
                  }
                />
                <span className="font-body-sm text-body-sm text-on-surface-variant">
                  يظهر هذا الاسم في كل الشاشات.
                </span>
              </div>
              <div className="flex flex-col gap-1 col-span-2">
                <label className="text-label-md font-semibold text-on-surface">
                  الاسم بالعربية (اختياري)
                </label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={editForm.scientific}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      scientific: stripLatin(e.target.value),
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1 col-span-2">
                <label className="text-label-md font-semibold text-on-surface">الباركود</label>
                <div className="relative flex items-center gap-1">
                  <input
                    className="w-full h-11 pr-3 pl-10 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                    dir="ltr"
                    value={editForm.barcode}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        barcode: stripArabic(e.target.value),
                      })
                    }
                  />
                  <button
                    type="button"
                    onClick={scanIntoEdit}
                    disabled={scanning}
                    aria-label="مسح الباركود بالكاميرا"
                    className="absolute left-1.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center active:scale-90 transition-transform shrink-0 disabled:opacity-50"
                  >
                    <span className="material-symbols-outlined text-[18px]">
                      {scanning ? 'progress_activity animate-spin' : 'barcode_scanner'}
                    </span>
                  </button>
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">التصنيف</label>
                <select
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={editForm.category}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      category: e.target.value,
                      rx: isRxCategory(e.target.value),
                    })
                  }
                >
                  {(CATEGORIES.includes(editForm.category)
                    ? CATEGORIES
                    : [editForm.category, ...CATEGORIES]
                  ).map((c) => (
                    <option value={c} key={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">الكود</label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20 text-left"
                  dir="ltr"
                  value={editForm.sku}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      sku: stripArabic(e.target.value),
                    })
                  }
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-space-sm items-end">
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">
                  سعر الشراء (₪)
                </label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  type="number"
                  step="0.01"
                  value={editForm.cost ?? ''}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      cost: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">سعر البيع (₪)</label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  type="number"
                  step="0.01"
                  value={editForm.price}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      price: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">التنبيه عند</label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  type="number"
                  min="0"
                  value={editForm.low_stock_threshold}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      low_stock_threshold: e.target.value,
                    })
                  }
                />
              </div>
            </div>
            <div className="p-space-sm rounded-xl bg-surface-container-low flex flex-col gap-space-xs">
              <span className="font-label-md text-label-md font-bold text-primary">
                للبيع بالشريط أو الحبة (اختياري)
              </span>
              <div className="grid grid-cols-2 gap-space-xs">
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">عدد الأشرطة</label>
                  <input
                    className="w-full h-10 px-2.5 rounded-lg bg-surface-container-lowest text-on-surface font-body-sm text-body-sm focus:outline-none"
                    type="number"
                    min="0"
                    placeholder="2"
                    value={editForm.pack_strips ?? ''}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        pack_strips: e.target.value,
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-label-md text-on-surface">عدد كل الحبات</label>
                  <input
                    className="w-full h-10 px-2.5 rounded-lg bg-surface-container-lowest text-on-surface font-body-sm text-body-sm focus:outline-none"
                    type="number"
                    min="0"
                    placeholder="20"
                    value={editForm.pack_pills ?? ''}
                    onChange={(e) =>
                      setEditForm({
                        ...editForm,
                        pack_pills: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-space-sm">
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">المورد</label>
                <SupplierPicker
                  value={editForm.supplier || ''}
                  suppliers={suppliers}
                  onPick={(supplier) =>
                    setEditForm({
                      ...editForm,
                      supplier,
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">الرف</label>
                <input
                  className="w-full h-11 px-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
                  placeholder="رف B-02"
                  value={editForm.shelf}
                  onChange={(e) =>
                    setEditForm({
                      ...editForm,
                      shelf: e.target.value,
                    })
                  }
                />
              </div>
              <div className="flex flex-col gap-1">
                <label className="text-label-md font-semibold text-on-surface">
                  هل يحتاج وصفة؟
                </label>
                <div className="grid grid-cols-2 gap-1">
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm({
                        ...editForm,
                        rx: false,
                      })
                    }
                    className={`h-11 rounded-lg font-label-md text-label-md font-semibold transition-all ${editForm.rx ? 'bg-surface-container text-on-surface-variant' : 'bg-primary text-on-primary'}`}
                  >
                    لا
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setEditForm({
                        ...editForm,
                        rx: true,
                      })
                    }
                    className={`h-11 rounded-lg font-label-md text-label-md font-semibold transition-all ${editForm.rx ? 'bg-error text-on-error' : 'bg-surface-container text-on-surface-variant'}`}
                  >
                    نعم
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
      <Modal
        open={qtyChange !== null}
        onClose={() => setQtyChange(null)}
        title="تأكيد تعديل الكمية"
        icon="fact_check"
        iconClass="bg-secondary-container/30 text-secondary"
        footer={
          <>
            <button
              onClick={() => setQtyChange(null)}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={confirmQuantityChange}
              className="flex-1 h-12 rounded-xl bg-error text-on-error font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">check</span>تعديل الكمية
            </button>
          </>
        }
      >
        <div className="flex flex-col gap-space-sm">
          <div className="flex items-start gap-2 rounded-xl bg-surface-container-low p-3">
            <span className="material-symbols-outlined text-[20px] text-secondary mt-0.5">
              info
            </span>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              ستتغير الكمية من <b dir="ltr">{qtyChange?.oldQty}</b> إلى{' '}
              <b dir="ltr">{qtyChange?.quantity}</b> علبة.
            </p>
          </div>
        </div>
      </Modal>
      <Modal
        open={pinRequest !== null}
        onClose={() => {
          setPinRequest(null)
          setPin('')
        }}
        title="رمز التعديل"
        subtitle="مطلوب لتغيير بيانات مسجلة"
        icon="lock"
        iconClass="bg-error-container/30 text-error"
        footer={
          <>
            <button
              onClick={() => {
                setPinRequest(null)
                setPin('')
              }}
              className="h-12 px-5 rounded-xl bg-surface-container-highest text-on-surface font-label-lg text-label-lg font-semibold active:scale-95 transition-transform"
            >
              إلغاء
            </button>
            <button
              onClick={submitPin}
              className="flex-1 h-12 rounded-xl bg-primary text-on-primary font-label-lg text-label-lg font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all"
            >
              <span className="material-symbols-outlined text-[18px]">lock_open</span>تأكيد
            </button>
          </>
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault()
            submitPin()
          }}
          className="flex flex-col gap-space-sm"
        >
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            اكتب رمز التعديل المكوّن من 4 أرقام.
          </p>
          <input
            type="password"
            inputMode="numeric"
            autoFocus
            dir="ltr"
            maxLength={4}
            className="w-full h-14 px-3 rounded-xl bg-surface-container-low text-on-surface font-headline-sm text-headline-sm text-center tracking-[0.5em] focus:outline-none focus:ring-2 focus:ring-primary/20"
            placeholder="••••"
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
          />
        </form>
      </Modal>
    </div>
  )
}
