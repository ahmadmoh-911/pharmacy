/**
 * Number without a currency sign; up to two decimals.
 */
export function formatNumber(value, { compact = false } = {}) {
  const n = Number(value || 0)

  if (compact) {
    if (n >= 1000) {
      return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
    }
    return String(Math.round(n))
  }

  return n.toLocaleString('en-US', {
    maximumFractionDigits: n % 1 === 0 ? 0 : 2,
  })
}

export function formatLongDate(value) {
  if (!value) {
    return '—'
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return date.toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })
}

export function formatShortDate(value) {
  if (!value) {
    return '—'
  }

  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return '—'
  }

  return date.toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'numeric',
  })
}

/**
 * Batches saved without an expiry date get this one.
 */
export const NO_EXPIRY = '2099-12-31'

/**
 * Expiry date with its year.
 */
export function formatExpiry(value) {
  const day = String(value || '').slice(0, 10)

  if (!day || day === NO_EXPIRY) {
    return 'بدون تاريخ'
  }

  const [year, month, date] = day.split('-').map(Number)

  return new Date(year, month - 1, date).toLocaleDateString('ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
  })
}

/**
 * Local date as YYYY-MM-DD, or null for an invalid date.
 */
export const toDayKey = (value) => {
  const date = new Date(value)

  if (Number.isNaN(date.getTime())) {
    return null
  }

  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

/**
 * True once the expiry day has passed in local time; the expiry day itself still counts as
 * valid. A batch without a date never expires.
 */
export function isExpired(expiryDate) {
  if (!expiryDate) {
    return false
  }

  return String(expiryDate).slice(0, 10) < toDayKey(new Date())
}

export function daysUntil(expiryDate) {
  if (!expiryDate) {
    return null
  }

  const days = (new Date(expiryDate) - new Date()) / 86400000
  return Math.ceil(days)
}

/**
 * Label and tone for an expiry date: expired, within 30 days, within 90 days, or fine.
 */
export function expiryStatus(expiryDate) {
  const days = daysUntil(expiryDate)

  if (days === null) {
    return {
      label: 'بدون تاريخ',
      tone: 'neutral',
    }
  }

  if (isExpired(expiryDate)) {
    return {
      label: 'منتهي الصلاحية',
      tone: 'error',
    }
  }

  if (days <= 30) {
    return {
      label: `ينتهي خلال ${days} يوم`,
      tone: 'error',
    }
  }

  if (days <= 90) {
    return {
      label: `ينتهي خلال ${days} يوم`,
      tone: 'warning',
    }
  }

  return {
    label: formatExpiry(expiryDate),
    tone: 'success',
  }
}

export const CURRENCY = '₪'

/**
 * Number with the currency sign.
 */
export function formatMoney(value) {
  return `${formatNumber(value)} ${CURRENCY}`
}
