import { db } from '../db'
import { isExpired } from './format'
import { lineProfit } from './units'

/**
 * All products with their total stock and nearest expiry date.
 */
export async function getProductsWithStock() {
  const products = await db.products.toArray()
  const rows = []

  for (const product of products) {
    const stock = await db.computeTotalStock(product.id)
    const expiry = await db.computeNearestExpiry(product.id)
    rows.push({
      ...product,
      stock,
      expiry,
    })
  }

  return rows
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

  return products.map((product) => ({
    ...product,
    stock: sellable[product.id] || 0,
    expired_stock: expired[product.id] || 0,
  }))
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
