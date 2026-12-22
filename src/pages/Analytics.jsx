import { useMemo, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { buildReport, exportReport, kpi, table } from '../lib/exportReport'
import { formatLongDate, formatMoney, formatNumber } from '../lib/format'
import { computeProfit } from '../lib/stock'
import { isReturned, itemPacks, lineProfit, lineTotal } from '../lib/units'

const MONTHS = [
  'يناير',
  'فبراير',
  'مارس',
  'أبريل',
  'مايو',
  'يونيو',
  'يوليو',
  'أغسطس',
  'سبتمبر',
  'أكتوبر',
  'نوفمبر',
  'ديسمبر',
]

const PERIODS = [
  {
    key: 'today',
    label: 'اليوم',
  },
  {
    key: 'week',
    label: 'الأسبوع',
  },
  {
    key: 'month',
    label: 'الشهر',
  },
  {
    key: 'year',
    label: 'السنة',
  },
]

function periodStart(period) {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())

  switch (period) {
    case 'today':
      return today
    case 'week':
      today.setDate(today.getDate() - 6)
      return today
    case 'month':
      return new Date(now.getFullYear(), now.getMonth(), 1)
    case 'year':
      return new Date(now.getFullYear(), 0, 1)
    default:
      return today
  }
}

export default function Analytics() {
  const [period, setPeriod] = useState('month')
  const { showToast } = useToast()
  const { fullName } = useCurrentUser()
  const sales = useLiveQuery(() => db.sales.filter((s) => !isReturned(s)).toArray(), [], []) || []
  const products = useLiveQuery(() => db.products.toArray(), [], []) || []

  const productsById = useMemo(() => {
    const byId = {}

    for (const p of products) {
      byId[p.id] = p
    }

    return byId
  }, [products])

  const periodSales = useMemo(() => {
    const start = periodStart(period).getTime()
    return sales.filter((s) => new Date(s.created_at).getTime() >= start)
  }, [sales, period])

  const previousSales = useMemo(() => {
    const start = periodStart(period).getTime()
    let duration = 24 * 3600 * 1000

    if (period === 'week') {
      duration = 7 * duration
    } else if (period === 'month') {
      const now = new Date()
      duration = now.getTime() - new Date(now.getFullYear(), now.getMonth(), 1).getTime()
    } else if (period === 'year') {
      const now = new Date()
      duration = now.getTime() - new Date(now.getFullYear(), 0, 1).getTime()
    }

    const previousStart = start - duration

    return sales.filter((s) => {
      const at = new Date(s.created_at).getTime()
      return at >= previousStart && at < start
    })
  }, [sales, period])

  const revenue = periodSales.reduce((sum, s) => sum + Number(s.total || s.subtotal || 0), 0)
  const profit = computeProfit(periodSales, productsById)
  const previousProfit = computeProfit(previousSales, productsById)

  const profitGrowth =
    previousProfit > 0 ? ((profit - previousProfit) / previousProfit) * 100 : profit > 0 ? 100 : 0

  const averageInvoice = periodSales.length ? revenue / periodSales.length : 0

  const unitsSold = periodSales.reduce(
    (sum, s) =>
      sum + (s.items || []).reduce((itemSum, item) => itemSum + Number(item.quantity || 0), 0),
    0,
  )

  const packsSold = periodSales.reduce(
    (sum, s) => sum + (s.items || []).reduce((itemSum, item) => itemSum + itemPacks(item), 0),
    0,
  )

  const monthly = useMemo(() => {
    const now = new Date()
    const months = []

    for (let i = 5; i >= 0; i--) {
      const start = new Date(now.getFullYear(), now.getMonth() - i, 1)
      const end = new Date(now.getFullYear(), now.getMonth() - i + 1, 1)
      const monthSales = sales.filter((s) => {
        const at = new Date(s.created_at).getTime()
        return at >= start.getTime() && at < end.getTime()
      })
      const subtotal = monthSales.reduce((sum, s) => sum + Number(s.total || s.subtotal || 0), 0)
      months.push({
        label: MONTHS[start.getMonth()],
        subtotal,
        profit: computeProfit(monthSales, productsById),
        current: i === 0,
      })
    }

    return months
  }, [sales, productsById])

  const maxSubtotal = Math.max(1, ...monthly.map((m) => m.subtotal))

  const categoryShares = useMemo(() => {
    const totals = {}

    for (const s of periodSales) {
      for (const item of s.items || []) {
        const product = productsById[item.product_id]
        const category = product?.category || 'أخرى'
        totals[category] = (totals[category] || 0) + lineTotal(item)
      }
    }

    const total = Object.values(totals).reduce((sum, value) => sum + value, 0) || 1

    return Object.entries(totals)
      .map(([name, value]) => ({
        name,
        value,
        pct: (value / total) * 100,
      }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 5)
  }, [periodSales, productsById])

  const topProducts = useMemo(() => {
    const grouped = {}

    for (const s of periodSales) {
      for (const item of s.items || []) {
        const product = productsById[item.product_id]
        const qty = Number(item.quantity || 0)
        if (!grouped[item.product_id]) {
          grouped[item.product_id] = {
            prod: product,
            qty: 0,
            revenue: 0,
            profit: 0,
          }
        }
        grouped[item.product_id].qty += qty
        grouped[item.product_id].revenue += lineTotal(item)
        grouped[item.product_id].profit += lineProfit(item, product)
      }
    }

    return Object.values(grouped)
      .sort((a, b) => b.profit - a.profit)
      .slice(0, 5)
  }, [periodSales, productsById])

  const handleExport = async () => {
    const periodLabel = PERIODS.find((p) => p.key === period)?.label || 'الفترة المحددة'
    const title = 'التقرير التحليلي — الأرباح والمبيعات'
    const subtitle = `${fullName ? `${fullName} • ` : ''}فترة: ${periodLabel} • ${formatLongDate(new Date().toISOString())}`

    const blocks = [
      `<div class="grid">
        ${kpi('إجمالي الإيرادات', formatMoney(revenue))}
        ${kpi('صافي الربح', formatMoney(profit))}
        ${kpi('نمو الربح', `${profitGrowth >= 0 ? '+' : ''}${profitGrowth.toFixed(1)}%`)}
        ${kpi('متوسط الفاتورة', formatMoney(averageInvoice))}
        ${kpi('عدد الفواتير', String(periodSales.length))}
        ${kpi('الوحدات المباعة', String(unitsSold))}
      </div>`,
      '<div class="sec">أبرز المنتجات (حسب صافي الربح)</div>',
      table(
        ['المنتج', 'الكمية', 'الإيرادات ₪', 'الربح ₪'],
        topProducts.map((row) => {
          return [
            row.prod?.name || 'غير معروف',
            row.qty,
            formatNumber(row.revenue),
            formatNumber(row.profit),
          ]
        }),
      ),
      '<div class="sec">توزيع المبيعات حسب التصنيف</div>',
      table(
        ['التصنيف', 'المبيعات ₪', 'النسبة'],
        categoryShares.map((c) => [c.name, formatNumber(c.value), `${c.pct.toFixed(1)}%`]),
      ),
      '<div class="sec">اتجاه المبيعات آخر 6 أشهر</div>',
      table(
        ['الشهر', 'المبيعات ₪', 'الربح ₪'],
        monthly.map((m) => [m.label, formatNumber(m.subtotal), formatNumber(m.profit)]),
      ),
    ]

    showToast('تصدير التقرير', 'جاري تجهيز الملف الفعلي بالأرقام...', 'info')

    try {
      await exportReport(
        `analytics-report-${Date.now()}.html`,
        buildReport({
          title,
          subtitle,
          blocks,
        }),
      )

      showToast('تم التصدير', 'تم فتح شاشة المشاركة — اختر التطبيق لحفظ التقرير أو فتحه.')
    } catch (err) {
      showToast('تعذر التصدير', err.message, 'error')
    }
  }

  return (
    <div className="flex flex-col gap-space-md p-space-md">
      <h1 className="hidden lg:block text-headline-md text-on-surface">التقارير</h1>
      <div className="grid grid-cols-4 gap-1 bg-surface-container p-1 rounded-xl">
        {PERIODS.map((p) => (
          <button
            onClick={() => setPeriod(p.key)}
            className={`min-h-[2.75rem] px-1 rounded-lg text-center text-label-lg transition-all ${period === p.key ? 'bg-primary text-on-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
            key={p.key}
          >
            {p.label}
          </button>
        ))}
      </div>
      <section className="bg-primary text-on-primary rounded-2xl p-space-md shadow-sm">
        <p className="text-body-md opacity-90">{profit >= 0 ? 'صافي الربح' : 'صافي الخسارة'}</p>
        <p className="text-[34px] leading-[48px] font-bold">{formatMoney(Math.abs(profit))}</p>
        <p className="text-body-md opacity-90">
          {previousProfit > 0
            ? `الفترة السابقة: ${formatMoney(previousProfit)} (${profitGrowth >= 0 ? 'زيادة' : 'نقص'} ${Math.abs(Math.round(profitGrowth))}%)`
            : 'لا يوجد ربح في الفترة السابقة للمقارنة'}
        </p>
      </section>
      <dl className="grid grid-cols-2 lg:grid-cols-4 gap-space-sm">
        {[
          { label: 'المبيعات', value: formatMoney(revenue) },
          { label: 'عدد الفواتير', value: periodSales.length },
          { label: 'متوسط الفاتورة', value: formatMoney(averageInvoice) },
          { label: 'العلب المباعة', value: formatNumber(packsSold) },
        ].map((item) => (
          <div
            className="bg-surface-container-lowest p-space-sm rounded-xl shadow-sm min-w-0"
            key={item.label}
          >
            <dt className="text-body-sm text-on-surface-variant">{item.label}</dt>
            <dd className="text-headline-sm font-bold text-on-surface break-words">{item.value}</dd>
          </div>
        ))}
      </dl>
      <section className="bg-surface-container-lowest p-space-md rounded-2xl shadow-sm flex flex-col gap-space-sm">
        <h2 className="text-headline-sm font-bold text-on-surface">آخر 6 أشهر</h2>
        <div className="flex items-center gap-space-md text-label-md text-on-surface-variant">
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-tertiary-fixed-dim" />
            المبيعات
          </span>
          <span className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-sm bg-primary" />
            الربح
          </span>
        </div>
        <div className="grid grid-cols-6 gap-1">
          {monthly.map((month) => (
            <div
              className="flex flex-col items-center min-w-0"
              title={`${month.label}: مبيعات ${formatMoney(month.subtotal)}، ربح ${formatMoney(month.profit)}`}
              key={month.label}
            >
              <span className="h-5 text-[11px] leading-5 text-on-surface-variant whitespace-nowrap">
                {month.subtotal > 0 ? formatNumber(month.subtotal, { compact: true }) : ''}
              </span>
              <div className="w-full h-32 flex items-end justify-center gap-0.5 border-b border-outline-variant">
                {[
                  { value: month.subtotal, cls: 'bg-tertiary-fixed-dim' },
                  { value: month.profit, cls: 'bg-primary' },
                ].map((bar) => (
                  <span
                    className={`w-1/3 max-w-[1.5rem] rounded-t ${bar.cls}`}
                    style={{ height: `${Math.max(0, (bar.value / maxSubtotal) * 100)}%` }}
                    key={bar.cls}
                  />
                ))}
              </div>
              <span
                className={`mt-1 text-[11px] leading-4 text-center ${month.current ? 'text-primary font-bold' : 'text-on-surface-variant'}`}
              >
                {month.label}
              </span>
            </div>
          ))}
        </div>
      </section>
      <div className="bg-surface-container-lowest p-4 rounded-xl shadow-sm flex flex-col gap-space-sm">
        <h2 className="text-headline-sm font-bold text-on-surface">المبيعات حسب التصنيف</h2>
        {categoryShares.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-center">
            <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
              <span className="material-symbols-outlined text-3xl">bar_chart</span>
            </div>
            <p className="font-label-md text-label-md text-on-surface-variant">
              لا توجد مبيعات في هذه الفترة.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-space-sm">
            {categoryShares.map((share) => (
              <div className="flex flex-col gap-1" key={share.name}>
                <div className="flex items-start justify-between gap-space-sm">
                  <span className="text-body-md text-on-surface min-w-0 break-words">
                    {share.name}
                  </span>
                  <span className="text-label-lg text-on-surface shrink-0">
                    {Math.round(share.pct)}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-surface-container overflow-hidden">
                  <div
                    className="h-full rounded-full bg-primary"
                    style={{ width: `${share.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="bg-surface-container-lowest p-4 rounded-xl shadow-sm flex flex-col gap-3">
        <h2 className="text-headline-sm font-bold text-on-surface">الأصناف الأكثر ربحاً</h2>
        {topProducts.length === 0 ? (
          <p className="font-body-sm text-body-sm text-on-surface-variant bg-surface-container-low rounded-lg p-3 text-center">
            لا توجد مبيعات في هذه الفترة.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {topProducts.map((row, i) => {
              const product = row.prod

              return (
                <div
                  className="flex items-start justify-between gap-space-sm p-space-sm bg-surface-container-low rounded-xl"
                  key={product?.id ?? i}
                >
                  <div className="flex flex-col min-w-0">
                    <h3 className="text-label-lg text-on-surface break-words">
                      {product?.name || 'صنف محذوف'}
                    </h3>
                    <span className="text-body-sm text-on-surface-variant">
                      بيع منه {formatNumber(row.qty)} · مبيعات {formatMoney(row.revenue)}
                    </span>
                  </div>
                  <span className="text-label-lg text-secondary font-bold shrink-0">
                    ربح {formatMoney(row.profit)}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </div>
      <button
        onClick={handleExport}
        className="h-12 rounded-xl bg-primary/10 text-primary text-label-lg flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
      >
        <span className="material-symbols-outlined text-[20px]">download</span>
        تصدير التقرير
      </button>
    </div>
  )
}
