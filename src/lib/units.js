export const UNITS = {
  pack: {
    key: 'pack',
    label: 'علبة',
  },
  strip: {
    key: 'strip',
    label: 'شريط',
  },
  pill: {
    key: 'pill',
    label: 'حبة',
  },
}

/**
 * Arabic name of a selling unit; anything unknown counts as a full pack.
 */
export const unitLabel = (unit) => (UNITS[unit] ? UNITS[unit].label : 'علبة')

export const itemUnitLabel = (item) => unitLabel(item?.unit_type)

/**
 * A product can be sold by strip or pill only when its pack data divides evenly.
 */
export function hasSubUnits(product) {
  const strips = Math.floor(Number(product?.pack_strips) || 0)
  const pills = Math.floor(Number(product?.pack_pills) || 0)
  return strips > 0 && pills > 0 && pills % strips === 0
}

export function availableUnits(product) {
  if (hasSubUnits(product)) {
    return ['pack', 'strip', 'pill']
  }

  return ['pack']
}

/**
 * Pills in one strip, or 1 when the product is not split into strips.
 */
export function pillsPerStrip(product) {
  if (hasSubUnits(product)) {
    return Math.floor(Number(product.pack_pills)) / Math.floor(Number(product.pack_strips))
  }

  return 1
}

/**
 * Pills in one selling unit (pack, strip or pill).
 */
export function pillsPerUnit(product, unit) {
  if (unit === 'strip') {
    return pillsPerStrip(product)
  }

  if (unit === 'pill') {
    return 1
  }

  return Math.max(1, Math.floor(Number(product?.pack_pills)) || 1)
}

/**
 * Fraction of a pack that one selling unit takes out of stock.
 */
export function packPerUnit(product, unit) {
  const packPills = Math.max(1, Math.floor(Number(product?.pack_pills)) || 1)
  return pillsPerUnit(product, unit) / packPills
}

/**
 * Sale price of one unit, derived from the pack price.
 */
export function getUnitPrice(product, unit) {
  const price = Number(product?.price) || 0
  const packPills = Math.max(1, Math.floor(Number(product?.pack_pills)) || 1)

  if (unit === 'pill') {
    return price / packPills
  }

  if (unit === 'strip') {
    return (price / packPills) * pillsPerStrip(product)
  }

  return price
}

/**
 * Purchase cost of one unit, or null when the product has no cost recorded.
 */
export function getUnitCost(product, unit) {
  const cost = Number(product?.cost)

  if (!Number.isFinite(cost) || cost <= 0) {
    return null
  }

  if (unit === 'pack') {
    return cost
  }

  const packPills = Math.max(1, Math.floor(Number(product?.pack_pills)) || 1)

  if (unit === 'pill') {
    return cost / packPills
  }

  return (cost / packPills) * pillsPerStrip(product)
}

/**
 * Removes floating-point drift from a pack quantity, so three thirds of a pack leave zero.
 * A quantity that isn't within rounding error of a whole pill is returned as is.
 */
export function cleanPacks(packs, packPills) {
  const perPack = Math.max(1, Math.floor(Number(packPills)) || 1)
  const pills = Number(packs || 0) * perPack
  const whole = Math.round(pills)
  return Math.abs(pills - whole) < 1e-6 ? whole / perPack : Number(packs || 0)
}

/**
 * Whole units of the given kind that a quantity of packs holds.
 */
function wholeUnits(packs, product, unit) {
  const perPack =
    unit === 'pill'
      ? Math.floor(Number(product?.pack_pills)) || 1
      : unit === 'strip'
        ? Math.floor(Number(product?.pack_strips)) || 1
        : 1

  return Math.max(0, Math.floor(Number(packs || 0) * perPack + 1e-6))
}

/**
 * Product stock (kept in packs) as whole units of the given kind.
 */
export function stockInUnits(product, unit) {
  return wholeUnits(product?.stock ?? product?.quantity ?? 0, product, unit)
}

/**
 * Unit cost from the batch's own pack cost, or null when the batch has none.
 */
export function getBatchUnitCost(batch, product, unit) {
  const cost = Number(batch?.cost_per_unit)

  if (!Number.isFinite(cost) || cost <= 0) {
    return null
  }

  return getUnitCost(
    {
      ...product,
      cost,
    },
    unit,
  )
}

/**
 * Unit price from the batch's own pack price, or null when the batch has none.
 */
export function getBatchUnitPrice(batch, product, unit) {
  const price = Number(batch?.price_per_unit)

  if (!Number.isFinite(price) || price <= 0) {
    return null
  }

  return getUnitPrice(
    {
      ...product,
      price,
    },
    unit,
  )
}

/**
 * True for an invoice the customer gave back; it stays in the history but counts nowhere.
 */
export const isReturned = (sale) => !!sale?.returned_at

/**
 * What the invoice is called on screen. Older invoices have no number, only an id.
 */
export const invoiceLabel = (sale) =>
  `#${
    sale?.number ??
    String(sale?.id || '')
      .slice(0, 4)
      .toUpperCase()
  }`

/**
 * How many packs a sold line took out of stock.
 */
export function itemPacks(item) {
  return Number(item?.quantity || 0) * Number(item?.pack_per_unit ?? 1)
}

/**
 * Net amount of an invoice line after its discount.
 */
export function lineTotal(item) {
  const discount = Number(item?.discount) || 0

  if (item.manual_price != null && Number.isFinite(Number(item.manual_price))) {
    return Math.max(0, Number(item.manual_price) - discount)
  }

  const quantity = Number(item?.quantity || 0)
  const price = Number(item?.unit_price ?? item?.price ?? 0)

  return Math.max(0, quantity * price - discount)
}

/**
 * Cost of an invoice line. Uses the cost saved on the line, then the product's cost,
 * and falls back to 60% of the price when neither is known.
 */
export function lineCost(item, product) {
  const quantity = Number(item?.quantity || 0)
  const unitCost = Number(item?.unit_cost)

  if (Number.isFinite(unitCost) && unitCost > 0) {
    return unitCost * quantity
  }

  if (product) {
    const productCost = getUnitCost(product, item?.unit_type || 'pack')
    if (productCost != null && productCost > 0) {
      return productCost * quantity
    }
  }

  const price = Number(item?.unit_price ?? item?.price ?? 0)

  return Math.max(0, price * quantity * 0.6)
}

/**
 * Profit of an invoice line after discount.
 */
export function lineProfit(item, product) {
  return lineTotal(item) - lineCost(item, product)
}

/**
 * Spreads the difference between the items' subtotal and the requested final total
 * over the items, in proportion to each line's value. A final total above the
 * subtotal (rounding up) gives a negative discount.
 */
export function distributeDiscount(items, finalTotal) {
  const rows = (items || []).map((item) => ({
    ...item,
    discount: Math.max(0, Number(item?.discount) || 0),
  }))

  const subtotal = rows.reduce((sum, item) => sum + lineTotal(item), 0)

  if (!(subtotal > 0)) {
    return {
      items: rows,
      subtotal,
      discount: 0,
      total: subtotal,
    }
  }

  const requested = Number(finalTotal)
  const total = Number.isFinite(requested) && requested > 0 ? requested : subtotal
  const discount = Math.round((subtotal - total) * 100) / 100

  if (Math.abs(discount) < 0.005) {
    return {
      items: rows,
      subtotal,
      discount: 0,
      total: subtotal,
    }
  }

  return {
    items: rows.map((item) => {
      const gross = lineTotal(item)
      const _63 = discount * (gross / subtotal)

      return {
        ...item,
        discount: Math.round(_63 * 100) / 100,
      }
    }),
    subtotal,
    discount,
    total: Math.round(total * 100) / 100,
  }
}
