import Dexie from 'dexie'
import { NO_EXPIRY, formatNumber, isExpired, toDayKey } from '../lib/format'
import { normalizeBarcode } from '../lib/scanner'
import { cleanPacks, distributeDiscount, isReturned, itemPacks, lineProfit } from '../lib/units'

// Belong to this device only: left out of backups and kept when one is imported.
const DEVICE_SETTINGS = ['backup-state', 'backup-folder']

// A backup without any of these is incomplete, and importing it would lose data.
const REQUIRED_TABLES = ['products', 'batches', 'sales', 'accounts', 'vouchers', 'settings']

/**
 * The number, or an error when it is negative or not a number.
 */
function nonNegative(value, label) {
  const number = Number(value || 0)

  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${label}: لا تُقبل الأرقام السالبة.`)
  }

  return number
}

class PharmaProDB extends Dexie {
  constructor() {
    super('pharmapro')

    this.version(1).stores({
      products: 'id, name, sku, category, updated_at',
      batches: 'id, product_id, batch_number, expiry_date',
      sales: 'id, created_at, synced',
      cart: 'id',
      syncQueue: '++id, status, table, action, timestamp',
      settings: 'key',
      profiles: 'id, role_id',
    })

    this.version(2).stores({
      products: 'id, name, sku, category, updated_at',
      batches: 'id, product_id, batch_number, expiry_date',
      sales: 'id, created_at, synced',
      cart: 'id',
      syncQueue: '++id, status, table, action, timestamp',
      settings: 'key',
      profiles: 'id, role_id',
      accounts: 'id, category, name, status',
      vouchers: 'id, account_id, type, created_at',
    })

    this.version(3).stores({
      products: 'id, name, sku, category, updated_at',
      batches: 'id, product_id, batch_number, expiry_date',
      sales: 'id, created_at, synced',
      cart: 'id',
      syncQueue: '++id, status, table, action, timestamp',
      settings: 'key',
      profiles: 'id, role_id',
      accounts: 'id, category, name, status',
      vouchers: 'id, account_id, type, created_at',
      daily: 'id, day',
    })

    this.version(4).stores({
      products: 'id, name, sku, category, updated_at',
      batches: 'id, product_id, batch_number, expiry_date',
      sales: 'id, created_at, synced',
      cart: 'id',
      syncQueue: '++id, status, table, action, timestamp',
      settings: 'key',
      profiles: 'id, role_id',
      accounts: 'id, category, name, status',
      vouchers: 'id, account_id, type, created_at',
      daily: 'id, day',
      purchases: 'id, supplier_id, created_at',
    })

    this.syncQueue = this.table('syncQueue')
    this.products = this.table('products')
    this.batches = this.table('batches')
    this.accounts = this.table('accounts')
    this.vouchers = this.table('vouchers')
    this.daily = this.table('daily')
    this.purchases = this.table('purchases')
  }

  /**
   * Stock (in packs) and nearest expiry of every product that has batches, by product id.
   * Reads the batches once, so it stays fast with thousands of products.
   */
  async stockByProduct() {
    const summary = {}

    for (const b of await this.batches.toArray()) {
      const row = (summary[b.product_id] ||= { stock: 0, expired: 0, expiry: null })
      row.stock += b.quantity || 0

      if (isExpired(b.expiry_date)) {
        row.expired += b.quantity || 0
      }

      if (b.quantity > 0 && b.expiry_date && (!row.expiry || b.expiry_date < row.expiry)) {
        row.expiry = b.expiry_date
      }
    }

    return summary
  }

  /**
   * Batches of a product that may be sold: in stock and not expired, earliest expiry first.
   */
  async sellableBatches(productId) {
    return this.batches
      .where('product_id')
      .equals(productId)
      .filter((b) => b.quantity > 0 && !isExpired(b.expiry_date))
      .sortBy('expiry_date')
  }

  /**
   * Error for a product whose sellable stock doesn't cover the requested quantity.
   */
  async shortStockError(productId, name) {
    const expired = await this.batches
      .where('product_id')
      .equals(productId)
      .filter((b) => b.quantity > 0 && isExpired(b.expiry_date))
      .count()

    return new Error(
      expired > 0
        ? `الكمية الصالحة للبيع من «${name}» غير كافية، وباقي المخزون منتهي الصلاحية.`
        : `الكمية المتاحة من «${name}» غير كافية.`,
    )
  }

  /**
   * Records a change for a later sync. Sync is off, so the queue only accumulates.
   */
  async enqueue(table, action, payload) {
    return this.syncQueue.add({
      table,
      action,
      payload,
      status: 'pending',
      retries: 0,
      timestamp: new Date().toISOString(),
    })
  }

  /**
   * Refuses negative prices and a barcode that another product already has.
   */
  async checkProduct(data, existing = null) {
    nonNegative(data.price, 'سعر البيع')
    nonNegative(data.cost, 'سعر الشراء')
    nonNegative(data.low_stock_threshold, 'حد التنبيه')

    const barcode = normalizeBarcode(data.barcode)

    if (barcode && barcode !== normalizeBarcode(existing?.barcode)) {
      const owner = await this.products
        .filter((p) => p.id !== existing?.id && normalizeBarcode(p.barcode) === barcode)
        .first()

      if (owner) {
        throw new Error(`الباركود مستخدم للصنف «${owner.name}». لكل صنف باركود خاص به.`)
      }
    }
  }

  async addProduct(data) {
    await this.checkProduct(data)
    const now = new Date().toISOString()
    const id = data.id || crypto.randomUUID()

    const product = {
      id,
      name: data.name,
      sku: data.sku,
      scientific: data.scientific || '',
      barcode: data.barcode || '',
      category: data.category || 'General',
      shelf: data.shelf || '',
      rx: !!data.rx,
      price: Number(data.price || 0),
      cost: data.cost ? Number(data.cost) : null,
      pack_strips: Number(data.pack_strips) || 0,
      pack_pills: Number(data.pack_pills) || 0,
      supplier: data.supplier || '',
      low_stock_threshold: Number(data.low_stock_threshold || 2),
      created_at: now,
      updated_at: now,
    }

    await this.products.put(product)
    await this.enqueue('products', 'UPSERT', product)

    return id
  }

  async updateProduct(productId, data) {
    const existing = await this.products.get(productId)

    if (!existing) {
      throw new Error('الصنف غير موجود في المخزون المحلي.')
    }

    await this.checkProduct(data, existing)

    const updated = {
      ...existing,
      name: data.name,
      sku: data.sku,
      scientific: data.scientific || '',
      barcode: data.barcode || '',
      category: data.category || 'General',
      shelf: data.shelf || '',
      rx: !!data.rx,
      price: Number(data.price || 0),
      cost: data.cost ? Number(data.cost) : null,
      pack_strips: Number(data.pack_strips) || 0,
      pack_pills: Number(data.pack_pills) || 0,
      supplier: data.supplier || existing.supplier || '',
      low_stock_threshold: Number(data.low_stock_threshold || 2),
      updated_at: new Date().toISOString(),
    }

    await this.products.put(updated)
    await this.enqueue('products', 'UPSERT', updated)

    return updated
  }

  /**
   * Adds a batch to a product; quantity is in packs.
   */
  async addBatch({
    product_id: productId,
    batch_number: batchNumber,
    quantity,
    expiry_date: expiryDate,
    cost_per_unit: costPerUnit,
    price_per_unit: pricePerUnit,
    shelf,
  }) {
    const id = crypto.randomUUID()

    const batch = {
      id,
      product_id: productId,
      batch_number: batchNumber,
      quantity: nonNegative(quantity, 'الكمية'),
      cost_per_unit: nonNegative(costPerUnit, 'سعر شراء الدفعة') || null,
      price_per_unit: nonNegative(pricePerUnit, 'سعر بيع الدفعة') || null,
      shelf: String(shelf || '').trim(),
      expiry_date: expiryDate,
      received_at: new Date().toISOString(),
    }

    await this.batches.put(batch)
    await this.enqueue('batches', 'UPSERT', batch)

    return id
  }

  /**
   * Sets a batch's quantity after a stock count.
   */
  async adjustBatch(batchId, quantity) {
    const batch = await this.batches.get(batchId)

    if (!batch) {
      throw new Error('Batch not found')
    }

    const updated = {
      ...batch,
      quantity: nonNegative(quantity, 'الكمية'),
    }

    await this.batches.put(updated)

    await this.enqueue('batches', 'UPDATE', {
      id: batchId,
      quantity,
    })

    return updated
  }

  /**
   * Deletes a product and all its batches.
   */
  async deleteProduct(productId) {
    const batches = await this.batches.where('product_id').equals(productId).toArray()
    await this.batches.bulkDelete(batches.map((b) => b.id))
    await this.products.delete(productId)

    await this.enqueue('products', 'DELETE', {
      id: productId,
    })
  }

  /**
   * Clears local data. Settings survive unless keepSettings is false.
   */
  async resetLocalData({ keepSettings = true } = {}) {
    const preserved = keepSettings ? await this.settings.toArray() : []

    await this.transaction(
      'rw',
      this.products,
      this.batches,
      this.sales,
      this.cart,
      this.syncQueue,
      this.accounts,
      this.vouchers,
      this.settings,
      async () => {
        await this.products.clear()
        await this.batches.clear()
        await this.sales.clear()
        await this.cart.clear()
        await this.syncQueue.clear()
        await this.accounts.clear()
        await this.vouchers.clear()

        if (!keepSettings) {
          await this.settings.clear()
        }
      },
    )

    if (keepSettings) {
      await this.settings.bulkPut(preserved)
    }

    console.log('[db] Local data reset complete.')
  }

  /**
   * Refuses a second supplier (or customer) with the same name.
   */
  async checkAccountName(name, debtType, ownId = null) {
    const wanted = String(name || '')
      .trim()
      .toLowerCase()
    const taken = await this.accounts
      .filter(
        (a) =>
          a.id !== ownId &&
          a.debt_type === debtType &&
          String(a.name || '')
            .trim()
            .toLowerCase() === wanted,
      )
      .first()

    if (taken) {
      throw new Error(`يوجد حساب باسم «${taken.name}» من قبل.`)
    }
  }

  /**
   * Creates a supplier, customer or insurance account.
   */
  async addAccount(data) {
    nonNegative(data.balance, 'الرصيد')
    await this.checkAccountName(data.name, data.debt_type || 'payable')

    const id = data.id || crypto.randomUUID()

    const account = {
      id,
      category: data.category || 'supplier',
      name: data.name,
      code: data.code || '',
      sublabel: data.sublabel || '',
      debt_type: data.debt_type || 'payable',
      balance: Number(data.balance || 0),
      credit: Number(data.credit || 0),
      opening_balance: Number(data.balance || 0),
      opening_credit: Number(data.credit || 0),
      status: data.status || 'open',
      detail: data.detail || '',
      due_date: data.due_date || null,
      last_payment: data.last_payment || null,
      created_at: new Date().toISOString(),
    }

    await this.accounts.put(account)

    return id
  }

  async updateAccount(accountId, patch) {
    const existing = await this.accounts.get(accountId)

    if (!existing) {
      throw new Error('الحساب غير موجود')
    }

    if (patch.name && patch.name.trim() !== existing.name) {
      await this.checkAccountName(patch.name, existing.debt_type, accountId)
    }

    const updated = {
      ...existing,
      name: String(patch.name ?? existing.name).trim() || existing.name,
      code: patch.code ?? existing.code,
      sublabel: patch.sublabel ?? existing.sublabel,
      detail: patch.detail ?? existing.detail,
      due_date: patch.due_date ?? existing.due_date,
      updated_at: new Date().toISOString(),
    }

    await this.accounts.put(updated)

    return updated
  }

  /**
   * Records a payment or receipt and updates the account balance. A payment larger than
   * the balance leaves the rest as credit with the supplier.
   */
  async recordVoucher({ account_id: accountId, type, amount, method = 'نقدي', note = '' }) {
    const account = await this.accounts.get(accountId)

    if (!account) {
      throw new Error('الحساب غير موجود')
    }

    const id = crypto.randomUUID()
    const now = new Date().toISOString()
    const value = Number(amount || 0)
    let _123 = Number(account.balance || 0)
    let credit = Number(account.credit || 0)
    let creditAdded = 0

    if (type === 'payment') {
      if (value <= _123) {
        _123 -= value
      } else {
        creditAdded = value - _123
        credit += creditAdded
        _123 = 0
      }
    } else {
      _123 = Math.max(0, _123 - value)
    }

    const updatedAccount = {
      ...account,
      balance: _123,
      credit,
      last_payment: value,
    }

    if (_123 <= 0) {
      updatedAccount.status = credit > 0 ? 'credit' : 'cleared'
    }

    await this.accounts.put(updatedAccount)

    const voucher = {
      id,
      account_id: accountId,
      type,
      amount: value,
      method,
      note: note || account.name,
      credit_added: creditAdded,
      created_at: now,
    }

    await this.vouchers.put(voucher)

    return voucher
  }

  /**
   * Records a supplier invoice: uses the supplier's credit first, then the amount paid now,
   * and adds what remains to the balance. It does not change stock.
   */
  async addPurchase({
    supplier_id: supplierId,
    items,
    total,
    paid = 0,
    method = 'نقدي',
    note = '',
  }) {
    const account = await this.accounts.get(supplierId)

    if (!account) {
      throw new Error('المورد غير موجود')
    }

    const now = new Date().toISOString()
    const purchaseId = crypto.randomUUID()
    const _137 = Number(total || 0)
    const paidNow = Math.max(0, Number(paid || 0))
    const availableCredit = Number(account.credit || 0)
    const creditUsed = Math.min(availableCredit, _137)
    const afterCredit = _137 - creditUsed
    const remaining = afterCredit - paidNow

    const lines = (items || []).map((it) => ({
      product_id: it.product_id,
      name: it.name,
      quantity: Number(it.quantity || 0),
      unit_cost: Number(it.unit_cost || 0),
    }))

    const purchase = {
      id: purchaseId,
      supplier_id: supplierId,
      supplier_name: account.name,
      items: lines.map(({ product_id: productId, name, quantity, unit_cost: unitCost }) => ({
        product_id: productId,
        name,
        quantity,
        unit_cost: unitCost,
      })),
      total: _137,
      credit_used: creditUsed,
      paid: Math.min(paidNow, afterCredit),
      status: remaining <= 0 ? 'paid' : creditUsed > 0 || paidNow > 0 ? 'partial' : 'owed',
      note: note || `فاتورة شراء ${account.name}`,
      created_at: now,
      synced: false,
    }

    await this.transaction(
      'rw',
      this.purchases,
      this.accounts,
      this.vouchers,
      this.syncQueue,
      async () => {
        await this.purchases.put(purchase)
        await this.enqueue('purchases', 'INSERT', purchase)
        const newCredit = availableCredit - creditUsed
        const newBalance = Number(account.balance || 0) + afterCredit

        await this.accounts.put({
          ...account,
          credit: newCredit,
          balance: newBalance,
          status: newBalance > 0 ? 'open' : newCredit > 0 ? 'credit' : 'cleared',
        })

        if (paidNow > 0) {
          await this.recordVoucher({
            account_id: supplierId,
            type: 'payment',
            amount: paidNow,
            method,
            note:
              purchase.status === 'paid'
                ? `سداد كامل لفاتورة الشراء ${note || ''}`.trim()
                : `دفعة جزئية مقابل فاتورة شراء ${note || ''}`.trim(),
          })
        }
      },
    )

    return purchase
  }

  /**
   * An account's purchases and vouchers in date order; `amount` is what each one adds to
   * what we owe (negative for a payment).
   */
  async _accountEvents(accountId) {
    const [purchases, vouchers] = await Promise.all([
      this.purchases.where('supplier_id').equals(accountId).toArray(),
      this.vouchers.where('account_id').equals(accountId).toArray(),
    ])

    return [
      ...purchases.map((p) => ({ at: p.created_at || '', amount: Number(p.total || 0) })),
      ...vouchers.map((v) => ({
        at: v.created_at || '',
        amount: -Number(v.amount || 0),
        voucher: v,
      })),
    ].sort((a, b) => String(a.at).localeCompare(String(b.at)))
  }

  /**
   * Older accounts have no opening balance; derives it from the current balance.
   */
  async _ensureOpening(accountId) {
    const account = await this.accounts.get(accountId)

    if (!account) {
      return account
    }

    if (account.opening_balance === undefined || account.opening_credit === undefined) {
      const events = await this._accountEvents(accountId)
      const current = Number(account.balance || 0) - Number(account.credit || 0)
      const opening = current - events.reduce((sum, e) => sum + e.amount, 0)
      const updated = {
        ...account,
        opening_balance: Math.max(0, opening),
        opening_credit: Math.max(0, -opening),
      }
      await this.accounts.put(updated)
      return updated
    }

    return account
  }

  /**
   * Rebuilds an account's balance after one of its records was edited or deleted. Starts from
   * the opening balance and adds each purchase and voucher; a total below zero is credit.
   */
  async recomputeAccount(accountId) {
    const account = await this.accounts.get(accountId)

    if (!account) {
      return
    }

    let owed = Number(account.opening_balance ?? 0) - Number(account.opening_credit ?? 0)
    let lastPayment = 0

    for (const { amount, voucher } of await this._accountEvents(accountId)) {
      const creditBefore = Math.max(0, -owed)
      owed = Math.round((owed + amount) * 100) / 100

      if (voucher) {
        lastPayment = Number(voucher.amount || 0)
        const creditAdded = Math.max(0, -owed) - creditBefore

        if (Number(voucher.credit_added || 0) !== creditAdded) {
          await this.vouchers.update(voucher.id, { credit_added: creditAdded })
        }
      }
    }

    const balance = Math.max(0, owed)
    const credit = Math.max(0, -owed)

    const updated = {
      ...account,
      balance,
      credit,
      last_payment: lastPayment,
    }

    updated.status = balance > 0 ? 'open' : credit > 0 ? 'credit' : 'cleared'
    await this.accounts.put(updated)

    return updated
  }

  async updateVoucher(voucherId, { amount, method, note }) {
    const voucher = await this.vouchers.get(voucherId)

    if (!voucher) {
      throw new Error('السند غير موجود')
    }

    await this._ensureOpening(voucher.account_id)
    const newAmount = Number(amount ?? voucher.amount ?? 0)

    const updated = {
      ...voucher,
      amount: Math.max(0, newAmount),
      method: method || voucher.method || 'نقدي',
      note: note != null && String(note).trim() !== '' ? String(note).trim() : voucher.note,
    }

    await this.vouchers.put(updated)
    await this.recomputeAccount(voucher.account_id)

    return updated
  }

  async deleteVoucher(voucherId) {
    const voucher = await this.vouchers.get(voucherId)

    if (!voucher) {
      throw new Error('السند غير موجود')
    }

    await this._ensureOpening(voucher.account_id)
    await this.vouchers.delete(voucherId)
    await this.recomputeAccount(voucher.account_id)

    return voucher
  }

  async updatePurchaseAmount(purchaseId, total) {
    const purchase = await this.purchases.get(purchaseId)

    if (!purchase) {
      throw new Error('الفاتورة غير موجودة')
    }

    await this._ensureOpening(purchase.supplier_id)
    const newTotal = Math.max(0, Number(total ?? purchase.total ?? 0))

    const status =
      newTotal - Number(purchase.credit_used || 0) - Number(purchase.paid || 0) <= 0
        ? 'paid'
        : Number(purchase.credit_used || 0) > 0 || Number(purchase.paid || 0) > 0
          ? 'partial'
          : 'owed'

    await this.purchases.put({
      ...purchase,
      total: newTotal,
      status,
    })

    await this.recomputeAccount(purchase.supplier_id)

    return {
      ...purchase,
      total: newTotal,
      status,
    }
  }

  /**
   * Closes the open day when the date changes, saving its totals, and opens today.
   */
  async rollDay() {
    const today = toDayKey(new Date())

    if (!today) {
      return {
        rolled: false,
        day: null,
      }
    }

    const open = await this.daily.get('open')

    if (open && open.day === today) {
      return {
        rolled: false,
        day: today,
      }
    }

    return this.transaction('rw', this.daily, this.sales, async () => {
      if (open) {
        const daySales = await this.sales
          .filter((s) => !isReturned(s) && toDayKey(new Date(s.created_at)) === open.day)
          .toArray()
        const revenue = daySales.reduce((sum, s) => sum + Number(s.total || 0), 0)
        const profit = daySales.reduce((sum, s) => {
          for (const item of s.items || []) {
            sum += lineProfit(item, null)
          }

          return sum
        }, 0)
        await this.daily.put({
          id: open.day,
          day: open.day,
          revenue,
          profit,
          count: daySales.length,
          closed_at: new Date().toISOString(),
        })
      }

      await this.daily.put({
        id: 'open',
        day: today,
        revenue: 0,
        count: 0,
        opened_at: new Date().toISOString(),
      })

      return {
        rolled: true,
        day: today,
      }
    })
  }

  /**
   * Totals shown on the accounts and settings pages.
   */
  async computeFinancialSnapshot() {
    const [accounts, sales, vouchers, opening] = await Promise.all([
      this.accounts.toArray(),
      this.sales.toArray(),
      this.vouchers.toArray(),
      this.settings.get('cash-opening'),
    ])

    const payables = accounts
      .filter((a) => a.debt_type === 'payable')
      .reduce((sum, a) => sum + Number(a.balance || 0), 0)

    const receivables = accounts
      .filter((a) => a.debt_type === 'receivable')
      .reduce((sum, a) => sum + Number(a.balance || 0), 0)

    const credits = accounts
      .filter((a) => a.debt_type === 'payable')
      .reduce((sum, a) => sum + Number(a.credit || 0), 0)

    const salesTotal = sales
      .filter((s) => !isReturned(s))
      .reduce((sum, s) => sum + Number(s.total || 0), 0)

    const receipts = vouchers
      .filter((v) => v.type === 'receipt')
      .reduce((sum, v) => sum + Number(v.amount || 0), 0)

    const _209 = vouchers
      .filter((v) => v.type === 'payment')
      .reduce((sum, v) => sum + Number(v.amount || 0), 0)

    const cash = Number(opening?.value ?? 0) + salesTotal + receipts - _209

    return {
      payables,
      receivables,
      credits,
      cash,
    }
  }

  /**
   * Number for the next invoice. Counting starts after the invoices already saved.
   */
  async nextInvoiceNumber() {
    const counter = await this.settings.get('invoice-counter')
    return (counter?.value ?? (await this.sales.count())) + 1
  }

  /**
   * Takes the sold quantities out of stock, from the chosen batch or else from the earliest
   * expiry first, then saves the sale. Expired batches are never sold. All of it happens in
   * one transaction, so a sale that fails leaves the stock as it was.
   */
  async executeOfflineSale({
    items,
    subtotal,
    tax,
    total,
    discount = 0,
    cashierId,
    prescriptionId,
  }) {
    const now = new Date().toISOString()
    const saleId = crypto.randomUUID()
    const _237 = []

    const tables = [this.batches, this.sales, this.syncQueue, this.settings]

    return this.transaction('rw', tables, async () => {
      // Lines with a chosen batch go first, so automatic lines don't use that batch up.
      const ordered = [...items].sort((a, b) => Number(!!b.batch_id) - Number(!!a.batch_id))

      for (const item of ordered) {
        if (item.batch_id) {
          const chosen = await this.batches.get(item.batch_id)
          if (!chosen) {
            throw new Error(`الدفعة المختارة للصنف «${item.name}» غير موجودة.`)
          }
          if (chosen.product_id !== item.product_id) {
            throw new Error(`الدفعة المختارة لا تخص الصنف «${item.name}».`)
          }
          if (isExpired(chosen.expiry_date)) {
            throw new Error(
              `الدفعة «${chosen.batch_number || 'بدون رقم'}» من الصنف «${item.name}» منتهية الصلاحية ولا يمكن بيعها. احذف الصنف من السلة وأضفه من جديد.`,
            )
          }
          const needed = Number(item.quantity) * (Number(item.pack_per_unit) || 1)
          const inBatch = Math.max(0, Number(chosen.quantity) || 0)
          const left = cleanPacks(inBatch - needed, item.pack_pills)
          if (left < 0) {
            throw new Error(
              `الكمية المتاحة من الدفعة «${chosen.batch_number}» (${formatNumber(inBatch)} علبة) أقل من المطلوب للصنف «${item.name}». اختر دفعة أخرى أو قلّل الكمية.`,
            )
          }
          await this.batches.update(chosen.id, {
            quantity: left,
          })
          _237.push({
            product_id: item.product_id,
            batch_id: chosen.id,
            quantity: needed,
          })
          continue
        }
        const available = await this.sellableBatches(item.product_id)
        let toSell = Number(item.quantity) * (Number(item.pack_per_unit) || 1)
        for (const batch of available) {
          if (toSell <= 0) {
            break
          }
          const take = Math.min(batch.quantity, toSell)
          await this.batches.update(batch.id, {
            quantity: cleanPacks(batch.quantity - take, item.pack_pills),
          })
          _237.push({
            product_id: item.product_id,
            batch_id: batch.id,
            quantity: take,
          })
          toSell = cleanPacks(toSell - take, item.pack_pills)
        }
        if (toSell > 0) {
          throw await this.shortStockError(item.product_id, item.name)
        }
      }

      const number = await this.nextInvoiceNumber()
      await this.settings.put({ key: 'invoice-counter', value: number })

      const sale = {
        id: saleId,
        number,
        cashier_id: cashierId,
        prescription_id: prescriptionId || null,
        items: items.map((it) => ({
          ...it,
          batch_id: it.batch_id || null,
        })),
        subtotal,
        tax,
        discount: Math.max(0, Number(discount) || 0),
        total,
        deducted: _237,
        created_at: now,
        synced: false,
      }

      await this.sales.add(sale)
      await this.enqueue('sales', 'INSERT', sale)

      return sale
    })
  }

  /**
   * Puts packs of a sale back into stock: first into the batches they were taken from. Older
   * sales didn't record those, so the rest goes to the batch chosen on the invoice, or else
   * to one that hasn't expired, so good stock doesn't become unsellable.
   * Returns the sale's `deducted` list without what was put back.
   */
  async restock(productId, packs, packPills, sale) {
    let left = packs
    const remaining = []

    for (const entry of [...(sale.deducted || [])].reverse()) {
      const batch =
        entry.product_id === productId && left > 0 ? await this.batches.get(entry.batch_id) : null
      const back = batch ? Math.min(entry.quantity, left) : 0

      if (back > 0) {
        await this.batches.update(batch.id, {
          quantity: cleanPacks(Number(batch.quantity || 0) + back, packPills),
        })
        left = cleanPacks(left - back, packPills)
      }

      const quantity = cleanPacks(entry.quantity - back, packPills)

      if (quantity > 0) {
        remaining.unshift({ ...entry, quantity })
      }
    }

    if (left > 0) {
      const batches = await this.batches.where('product_id').equals(productId).sortBy('expiry_date')
      const soldFrom = (sale.items || []).find(
        (it) => it.product_id === productId && it.batch_id,
      )?.batch_id
      const target =
        batches.find((b) => b.id === soldFrom) ||
        batches.find((b) => !isExpired(b.expiry_date)) ||
        batches[0]

      if (target) {
        await this.batches.update(target.id, {
          quantity: cleanPacks(Number(target.quantity || 0) + left, packPills),
        })
      } else {
        await this.batches.add({
          id: `ret-${Date.now().toString(36)}-${productId.slice(0, 6)}`,
          product_id: productId,
          batch_number: `RET-${Date.now().toString().slice(-6)}`,
          quantity: left,
          expiry_date: NO_EXPIRY,
          received_at: new Date().toISOString(),
        })
      }
    }

    return remaining
  }

  /**
   * Returns a whole invoice: its quantities go back to stock and it stops counting in sales,
   * profit and cash. The invoice itself stays in the history, marked as returned.
   */
  async returnSale(saleId) {
    return this.transaction('rw', this.batches, this.sales, this.syncQueue, async () => {
      const sale = await this.sales.get(saleId)

      if (!sale) {
        throw new Error('الفاتورة غير موجودة')
      }

      if (isReturned(sale)) {
        throw new Error('هذه الفاتورة مرتجعة من قبل.')
      }

      let deducted = sale.deducted || []

      for (const productId of new Set((sale.items || []).map((it) => it.product_id))) {
        const lines = sale.items.filter((it) => it.product_id === productId)
        const packPills = lines.find((it) => it.pack_pills)?.pack_pills
        const packs = cleanPacks(
          lines.reduce((sum, it) => sum + itemPacks(it), 0),
          packPills,
        )
        deducted = await this.restock(productId, packs, packPills, { ...sale, deducted })
      }

      const returned = {
        ...sale,
        deducted,
        returned_at: new Date().toISOString(),
        synced: false,
      }

      await this.sales.put(returned)
      await this.enqueue('sales', 'RETURN', returned)

      return returned
    })
  }

  /**
   * Edits a saved sale and moves stock by the difference between the old and new items,
   * in one transaction. Added quantities never come from expired batches.
   */
  async updateSale(saleId, { items, subtotal, tax = 0, total }) {
    return this.transaction('rw', this.batches, this.sales, this.syncQueue, async () => {
      const existing = await this.sales.get(saleId)

      if (!existing) {
        throw new Error('الفاتورة غير موجودة')
      }

      if (isReturned(existing)) {
        throw new Error('هذه الفاتورة مرتجعة ولا يمكن تعديلها.')
      }

      const now = new Date().toISOString()
      let taken = existing.deducted || []

      const packsByProduct = (list) =>
        (list || []).reduce((acc, it) => {
          acc[it.product_id] =
            (acc[it.product_id] || 0) + Number(it.quantity || 0) * (Number(it.pack_per_unit) || 1)

          return acc
        }, {})

      const before = packsByProduct(existing.items || [])
      const _258 = packsByProduct(items)
      const productIds = new Set([...Object.keys(before), ...Object.keys(_258)])
      const deducted = []

      for (const productId of productIds) {
        const packPills = [...items, ...(existing.items || [])].find(
          (it) => it.product_id === productId && it.pack_pills,
        )?.pack_pills
        const diff = cleanPacks((_258[productId] || 0) - (before[productId] || 0), packPills)
        if (diff !== 0) {
          if (diff > 0) {
            const available = await this.sellableBatches(productId)
            let toDeduct = diff
            for (const batch of available) {
              if (toDeduct <= 0) {
                break
              }
              const take = Math.min(batch.quantity, toDeduct)
              await this.batches.update(batch.id, {
                quantity: cleanPacks(batch.quantity - take, packPills),
              })
              const entry = { product_id: productId, batch_id: batch.id, quantity: take }
              deducted.push(entry)
              taken = [...taken, entry]
              toDeduct = cleanPacks(toDeduct - take, packPills)
            }
            if (toDeduct > 0) {
              const item = items.find((it) => it.product_id === productId)
              throw await this.shortStockError(productId, item?.name || productId)
            }
          } else {
            taken = await this.restock(productId, -diff, packPills, {
              ...existing,
              deducted: taken,
            })
          }
        }
      }

      const finalTotal = Number(total || 0)

      const distributed = distributeDiscount(
        (items || []).map((it) => ({
          ...it,
          discount: 0,
        })),
        finalTotal,
      )

      const grossSubtotal = distributed.subtotal
      const finalItems = distributed.items
      const discount = Math.max(0, grossSubtotal - finalTotal)

      const updated = {
        ...existing,
        items: finalItems,
        subtotal: grossSubtotal,
        tax: tax || 0,
        discount,
        total: finalTotal,
        deducted: taken,
        updated_at: now,
        synced: false,
      }

      await this.sales.put(updated)

      await this.enqueue('sales', 'UPSERT', {
        ...updated,
        deducted,
      })

      return updated
    })
  }

  /**
   * Every table as one JSON-ready object, for the backup file.
   */
  async exportAllData() {
    const data = {
      app: 'pharmapro',
      version: 1,
      exported_at: new Date().toISOString(),
      tables: {},
    }

    for (const table of this.tables) {
      const tableName = table.name
      const isSettings = tableName === 'settings'
      const rows = (await table.toArray()).filter(
        (row) => !isSettings || !DEVICE_SETTINGS.includes(row.key),
      )
      data.tables[tableName] = rows.map((row) =>
        isSettings
          ? {
              ...row,
              __key: row.key,
            }
          : {
              ...row,
            },
      )
    }

    return data
  }

  /**
   * Refuses a file that isn't a complete backup.
   */
  checkBackup(data) {
    if (data?.app !== 'pharmapro' || !data.tables || typeof data.tables != 'object') {
      throw new Error('هذا الملف ليس نسخة صادرة من هذا البرنامج.')
    }

    if (REQUIRED_TABLES.some((name) => !Array.isArray(data.tables[name]))) {
      throw new Error('الملف ناقص، واستيراده يمسح بيانات موجودة. لم يتغير شيء على جهازك.')
    }
  }

  /**
   * Replaces everything on this device with the data in a backup.
   */
  async importAllData(data) {
    this.checkBackup(data)

    await this.transaction('rw', this.tables, async () => {
      for (const table of this.tables) {
        const rows = data.tables[table.name]
        if (!Array.isArray(rows)) {
          await table.clear()
          continue
        }
        if (table.name === 'settings') {
          const restored = rows.map(({ __key, ...row }) => ({
            ...row,
            key: row.key ?? __key,
          }))
          const kept = (await table.bulkGet(DEVICE_SETTINGS)).filter(Boolean)
          await table.clear()
          await table.bulkPut([
            ...restored.filter((row) => !DEVICE_SETTINGS.includes(row.key)),
            ...kept,
          ])
          continue
        }
        await table.clear()
        if (rows.length > 0) {
          await table.bulkPut(rows.map(({ __key, ...row }) => row))
        }
      }
    })
  }
}

export const db = new PharmaProDB()
