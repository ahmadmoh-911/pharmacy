import { db } from '../db'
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
