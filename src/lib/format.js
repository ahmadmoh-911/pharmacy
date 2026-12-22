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

  if (days < 0) {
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
    label: formatShortDate(expiryDate),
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
