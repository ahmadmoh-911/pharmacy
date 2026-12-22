import { isExpired } from '../lib/format'

/**
 * Says what happens to a batch whose expiry date is empty or already past.
 */
export default function ExpiryHint({ date }) {
  if (date && !isExpired(date)) {
    return null
  }

  return (
    <span
      className={`font-label-sm text-label-sm ${date ? 'text-error font-semibold' : 'text-on-surface-variant'}`}
    >
      {date
        ? 'هذا التاريخ منتهٍ: ستُسجَّل الدفعة لكن لا يمكن بيعها.'
        : 'بدون تاريخ لن ينبّهك البرنامج قبل انتهاء الدفعة.'}
    </span>
  )
}
