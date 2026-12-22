import { db } from '../db'
import { expiryStatus, isExpired } from './format'
import { lineProfit } from './units'

const nameCollator = new Intl.Collator('ar', { numeric: true })
const sortByName = (products) =>
  products.sort((a, b) => nameCollator.compare(a.name || '', b.name || ''))

/**
 * All products with their total stock and nearest expiry date.
 */
export async function getProductsWithStock() {
  const [products, summary] = await Promise.all([db.products.toArray(), db.stockByProduct()])

  return sortByName(products).map((product) => ({
    ...product,
    stock: summary[product.id]?.stock || 0,
    expired_stock: summary[product.id]?.expired || 0,
    expiry: summary[product.id]?.expiry || null,
  }))
}

/**
 * All products for the sale screen. `stock` counts only batches that may be sold, and
 * `expired_stock` is what's left in expired batches.
 */
export async function getProductsForSale() {
  const products = await db.products.toArray()
  const sellable = {}
  const expired = {}

  for (const batch of await db.batches.toArray()) {
    const totals = isExpired(batch.expiry_date) ? expired : sellable
    totals[batch.product_id] = (totals[batch.product_id] || 0) + Number(batch.quantity || 0)
  }

  return sortByName(products).map((product) => ({
    ...product,
    stock: sellable[product.id] || 0,
    expired_stock: expired[product.id] || 0,
  }))
}

/**
 * Products that are low, expired or expire within 90 days, the soonest to expire first.
 */
export async function getStockAlerts() {
  const products = await getProductsWithStock()

  return products
    .map((product) => {
      const expiryInfo = expiryStatus(product.expiry)

      return {
        ...product,
        expiryInfo,
        isLow: product.stock <= (product.low_stock_threshold ?? 2),
        isExpiring: expiryInfo.tone === 'error' || expiryInfo.tone === 'warning',
      }
    })
    .filter((product) => product.isLow || product.isExpiring)
    .sort((a, b) =>
      (a.isExpiring ? a.expiry : '9999').localeCompare(b.isExpiring ? b.expiry : '9999'),
    )
}

const CATEGORY_ICONS = {
  مسكنات: 'healing',
  'مضادات حيوية': 'medication',
  'ضغط الدم': 'monitor_heart',
  سكري: 'vaccines',
  'مكملات وفيتامينات': 'spa',
  شرابات: 'medical_services',
  'الأمراض الهضمية': 'local_dining',
}

export function categoryIcon(category) {
  return CATEGORY_ICONS[category] || 'medication'
}

/**
 * Total profit of a list of sales.
 */
export function computeProfit(sales, productsById) {
  return sales.reduce((sum, sale) => {
    for (const item of sale.items || []) {
      sum += lineProfit(item, productsById[item.product_id])
    }

    return sum
  }, 0)
}
