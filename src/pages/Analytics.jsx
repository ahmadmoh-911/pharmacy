import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { useToast } from '../components/ui/Toast'
import { db } from '../db'
import { useCurrentUser } from '../hooks/useCurrentUser'
import { buildReport, exportReport, kpi, table } from '../lib/exportReport'
import { formatLongDate, formatMoney, formatNumber } from '../lib/format'
import { categoryIcon, computeProfit } from '../lib/stock'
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

const _125 = ['#00685f', '#006194', '#008378', '#6cf8bb', '#d3e4fe', '#93ccff']

const PERIODS = [
  {
    key: 'today',
    label: 'اليوم',
  },
  {
    key: 'week',
    label: 'هذا الأسبوع',
  },
  {
    key: 'month',
    label: 'هذا الشهر',
  },
  {
    key: 'year',
    label: 'هذا العام',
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
  const navigate = useNavigate()
  const { fullName } = useCurrentUser()
  const sales = useLiveQuery(() => db.sales.filter((s) => !isReturned(s)).toArray(), [], []) || []
  const products = useLiveQuery(() => db.products.toArray(), [], []) || []
  const batches = useLiveQuery(() => db.batches.toArray(), [], []) || []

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

  const previousRevenue = previousSales.reduce(
    (sum, s) => sum + Number(s.total || s.subtotal || 0),
    0,
  )

  const profitGrowth =
    previousProfit > 0 ? ((profit - previousProfit) / previousProfit) * 100 : profit > 0 ? 100 : 0

  const revenueGrowth =
    previousRevenue > 0
      ? ((revenue - previousRevenue) / previousRevenue) * 100
      : revenue > 0
        ? 100
        : 0

  const averageInvoice = periodSales.length ? revenue / periodSales.length : 0
  const stockUnits = batches.reduce((sum, b) => sum + Number(b.quantity || 0), 0)

  const unitsSold = periodSales.reduce(
    (sum, s) =>
      sum + (s.items || []).reduce((itemSum, item) => itemSum + Number(item.quantity || 0), 0),
    0,
  )

  const packsSold = periodSales.reduce(
    (sum, s) => sum + (s.items || []).reduce((itemSum, item) => itemSum + itemPacks(item), 0),
    0,
  )

  const turnover = stockUnits > 0 ? packsSold / stockUnits : 0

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
  const CHART_HEIGHT = 90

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

  const circumference = 2 * Math.PI * 14
  let offset = 0

  const donutSegments = categoryShares.map((share) => {
    const dash = (share.pct / 100) * circumference

    const segment = {
      dash,
      offset: -offset,
    }

    offset += dash

    return segment
  })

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
    const subtitle = `${fullName} • فترة: ${periodLabel} • ${formatLongDate(new Date().toISOString())}`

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
      <section className="flex items-center justify-between gap-space-sm">
        <div className="flex items-center gap-space-sm min-w-0">
          <button
            onClick={() => navigate(-1)}
            aria-label="رجوع"
            className="w-10 h-10 rounded-xl bg-surface-container-lowest text-on-surface-variant flex items-center justify-center shadow-sm hover:bg-surface-container active:scale-95 transition-all shrink-0"
          >
            <span className="material-symbols-outlined text-[22px]">arrow_forward</span>
          </button>
          <div className="flex items-center gap-space-xs min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[22px]">monitoring</span>
            </div>
            <div className="flex flex-col min-w-0">
              <span className="font-headline-sm text-headline-sm text-on-surface font-bold truncate">
                التقارير والتحليلات
              </span>
              <span className="font-label-sm text-label-sm text-on-surface-variant truncate">
                Analytics & Reports · صافي الأرباح المحققة
              </span>
            </div>
          </div>
        </div>
        <button
          onClick={handleExport}
          className="flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-surface-container-lowest text-primary font-label-md text-label-md font-semibold shadow-sm active:scale-95 transition-transform shrink-0"
        >
          <span className="material-symbols-outlined text-[18px]">download</span>
          <span className="hidden sm:inline">تصدير</span>
        </button>
      </section>
      <div className="flex items-center justify-between bg-surface-container-low p-2 rounded-xl">
        {PERIODS.map((p) => (
          <button
            onClick={() => setPeriod(p.key)}
            className={`flex-1 py-2 px-3 rounded-lg text-center font-label-md text-label-md transition-all ${period === p.key ? 'bg-primary text-on-primary shadow-sm' : 'text-on-surface-variant hover:text-on-surface'}`}
            key={p.key}
          >
            {p.label}
          </button>
        ))}
      </div>
      <div className="relative overflow-hidden bg-primary text-on-primary rounded-xl p-space-md shadow-md">
        <div className="absolute -left-6 -bottom-6 w-32 h-32 bg-primary-container rounded-full opacity-40 blur-xl pointer-events-none" />
        <div className="relative z-10 flex flex-col gap-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-on-primary/10 flex items-center justify-center">
                <span className="material-symbols-outlined text-[20px] text-on-primary">
                  account_balance_wallet
                </span>
              </div>
              <span className="font-label-lg text-label-lg text-on-primary/90">
                صافي الأرباح المحققة
              </span>
            </div>
            <span
              className={`inline-flex items-center gap-1 font-label-sm text-label-sm px-2.5 py-1 rounded-full font-medium ${profitGrowth >= 0 ? 'bg-secondary-container text-on-secondary-container' : 'bg-error-container text-on-error-container'}`}
            >
              <span className="material-symbols-outlined text-[14px]">
                {profitGrowth >= 0 ? 'trending_up' : 'trending_down'}
              </span>
              {profitGrowth >= 0 ? '+' : ''}
              {profitGrowth.toFixed(1)}% نمو
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="font-headline-lg-mobile text-headline-lg-mobile tracking-tight">
              {formatMoney(profit)}
            </span>
            <span className="font-body-md text-body-md text-on-primary opacity-90">₪</span>
          </div>
          <div className="flex items-center justify-between pt-1 border-none font-body-sm text-body-sm text-on-primary/80">
            <span>مقارنة بالفترة السابقة ({formatMoney(previousProfit)})</span>
            <span
              className={`font-label-sm text-label-sm px-2 py-0.5 rounded ${profitGrowth >= 0 ? 'bg-on-primary/20 text-on-primary' : 'bg-error-container/60 text-on-error-container'}`}
            >
              {profitGrowth >= 0 ? 'أداء استثنائي' : 'أداء متراجع'}
            </span>
          </div>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="w-7 h-7 rounded-lg bg-surface-container flex items-center justify-center text-primary">
              <span className="material-symbols-outlined text-[16px]">payments</span>
            </span>
            <span
              title={
                previousRevenue > 0
                  ? `مبيعات الفترة السابقة: ${formatMoney(previousRevenue)}`
                  : 'لا توجد مبيعات بالفترة السابقة للقياس'
              }
              className={`font-label-sm text-label-sm flex items-center ${revenue > 0 ? 'text-secondary' : 'text-outline'}`}
            >
              <span className="material-symbols-outlined text-[12px]">
                {revenueGrowth >= 0 ? 'arrow_upward' : 'arrow_downward'}
              </span>
              {revenueGrowth >= 0 ? '+' : ''}
              {Math.round(revenueGrowth)}%
            </span>
          </div>
          <div>
            <span className="font-label-sm text-label-sm text-on-surface-variant block truncate">
              إجمالي الإيراد
            </span>
            <span className="font-headline-sm text-headline-sm text-on-surface block mt-0.5">
              {formatMoney(revenue)}
            </span>
            <span className="font-label-sm text-label-sm text-outline block">₪</span>
          </div>
        </div>
        <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="w-7 h-7 rounded-lg bg-surface-container flex items-center justify-center text-tertiary">
              <span className="material-symbols-outlined text-[16px]">receipt_long</span>
            </span>
            <span className="font-label-sm text-label-sm text-secondary flex items-center">
              <span className="material-symbols-outlined text-[12px]">receipt</span>
              {periodSales.length}
            </span>
          </div>
          <div>
            <span className="font-label-sm text-label-sm text-on-surface-variant block truncate">
              متوسط الفاتورة
            </span>
            <span className="font-headline-sm text-headline-sm text-on-surface block mt-0.5">
              {formatMoney(averageInvoice)}
            </span>
            <span className="font-label-sm text-label-sm text-outline block">₪ / طلب</span>
          </div>
        </div>
        <div className="bg-surface-container-lowest p-3 rounded-xl shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-2">
            <span className="w-7 h-7 rounded-lg bg-surface-container flex items-center justify-center text-secondary">
              <span className="material-symbols-outlined text-[16px]">sync_alt</span>
            </span>
            <span
              className={`font-label-sm text-label-sm px-1.5 py-0.2 rounded text-[10px] ${unitsSold > 0 ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container text-on-surface-variant'}`}
            >
              {unitsSold > 0 ? 'نشط' : 'منخفض'}
            </span>
          </div>
          <div>
            <span className="font-label-sm text-label-sm text-on-surface-variant block truncate">
              دوران المخزون
            </span>
            <span className="font-headline-sm text-headline-sm text-on-surface block mt-0.5">
              {turnover.toFixed(1)}x
            </span>
            <span className="font-label-sm text-label-sm text-outline block">لهذه الفترة</span>
          </div>
        </div>
      </div>
      <div className="bg-surface-container-lowest p-4 rounded-xl shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
              المبيعات مقابل الأرباح الصافية
            </h2>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              تحليل تدفق الإيرادات والأرباح لآخر 6 أشهر
            </span>
          </div>
          <div className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-on-surface-variant">
            <span className="material-symbols-outlined text-[18px]">bar_chart</span>
          </div>
        </div>
        <div className="flex items-center justify-start gap-4 pt-1 pb-2">
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-surface-container-highest" />
            <span className="font-label-sm text-label-sm text-on-surface-variant">
              إجمالي المبيعات
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-3 h-3 rounded-full bg-primary" />
            <span className="font-label-sm text-label-sm text-on-surface">صافي الربح</span>
          </div>
        </div>
        <div className="relative w-full h-44 pt-2">
          <svg className="w-full h-full overflow-visible" fill="none" viewBox="0 0 320 140">
            <line
              stroke="#dce9ff"
              strokeDasharray="3 3"
              strokeWidth="1"
              x1="0"
              x2="320"
              y1="20"
              y2="20"
            />
            <line
              stroke="#dce9ff"
              strokeDasharray="3 3"
              strokeWidth="1"
              x1="0"
              x2="320"
              y1="65"
              y2="65"
            />
            <line stroke="#dce9ff" strokeWidth="1" x1="0" x2="320" y1="110" y2="110" />
            {monthly.map((month, i) => {
              const x = [20, 75, 130, 185, 240, 295][i] ?? 20
              const salesHeight = Math.max(0, (month.subtotal / maxSubtotal) * CHART_HEIGHT)
              const profitHeight = Math.max(0, (month.profit / maxSubtotal) * CHART_HEIGHT)

              return (
                <g key={month.label}>
                  <rect
                    fill="#d3e4fe"
                    height={Math.max(2, salesHeight)}
                    rx="3"
                    width="14"
                    x={x}
                    y={110 - salesHeight}
                  >
                    <title>{`${month.label} — مبيعات: ${formatNumber(month.subtotal)} ₪`}</title>
                  </rect>
                  <rect
                    fill="#00685f"
                    height={Math.max(0, profitHeight)}
                    rx="2"
                    width="8"
                    x={x + 3}
                    y={110 - profitHeight}
                  >
                    <title>{`${month.label} — الربح: ${formatNumber(month.profit)} ₪`}</title>
                  </rect>
                </g>
              )
            })}
            <path
              d={monthly
                .map((month, i) => {
                  const x = [20, 75, 130, 185, 240, 295][i] ?? 20
                  const height = Math.max(0, (month.profit / maxSubtotal) * CHART_HEIGHT)
                  return `${i === 0 ? 'M' : 'L'} ${x + 7} ${110 - height}`
                })
                .join(' ')}
              fill="none"
              stroke="#6bd8cb"
              strokeLinecap="round"
              strokeWidth="2"
            />
            {(() => {
              const last = monthly[monthly.length - 1]

              if (!last) {
                return null
              }

              const height = Math.max(0, (last.profit / maxSubtotal) * CHART_HEIGHT)

              return (
                <circle
                  cx={307}
                  cy={110 - height}
                  fill="#00685f"
                  r="3.5"
                  stroke="#ffffff"
                  strokeWidth="1.5"
                />
              )
            })()}
          </svg>
          <div className="flex justify-between items-center text-outline font-label-sm text-label-sm px-1.5 pt-1">
            {monthly.map((month) => (
              <span className={month.current ? 'text-primary font-semibold' : ''} key={month.label}>
                {month.label}
              </span>
            ))}
          </div>
        </div>
      </div>
      <div className="bg-surface-container-lowest p-4 rounded-xl shadow-sm flex flex-col gap-space-sm">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
              توزيع المبيعات حسب الفئات
            </h2>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              الوزن النسبي لمبيعات الأقسام الطبية
            </span>
          </div>
          <span className="font-label-sm text-label-sm bg-surface-container text-on-surface-variant px-2 py-1 rounded">
            {categoryShares.length} فئات
          </span>
        </div>
        {categoryShares.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-6 text-center">
            <div className="w-14 h-14 rounded-full bg-surface-container flex items-center justify-center text-outline mb-2">
              <span className="material-symbols-outlined text-3xl">empty_bar_chart</span>
            </div>
            <p className="font-label-md text-label-md text-on-surface-variant">
              لا توجد مبيعات في هذه الفترة لتحليل الفئات.
            </p>
          </div>
        ) : (
          <div className="flex items-center gap-4">
            <div className="relative w-28 h-28 flex-shrink-0 flex items-center justify-center">
              <svg className="w-28 h-28 transform -rotate-90" viewBox="0 0 36 36">
                <circle cx="18" cy="18" fill="none" r="14" stroke="#eff4ff" strokeWidth="4.5" />
                {donutSegments.map((segment, i) => (
                  <circle
                    cx="18"
                    cy="18"
                    fill="none"
                    r="14"
                    stroke={_125[i % _125.length]}
                    strokeWidth="4.5"
                    strokeDasharray={`${segment.dash} ${circumference}`}
                    strokeDashoffset={segment.offset}
                    key={i}
                  />
                ))}
              </svg>
              <div className="absolute flex flex-col items-center justify-center text-center max-w-[72px]">
                <span className="font-headline-sm text-headline-sm font-bold text-on-surface">
                  {Math.round(categoryShares[0]?.pct || 0)}%
                </span>
                <span className="font-label-sm text-label-sm text-outline text-[10px] truncate w-full">
                  {categoryShares[0]?.name || 'أعلى فئة'}
                </span>
              </div>
            </div>
            <div className="flex-1 flex flex-col gap-2">
              {categoryShares.map((share, i) => (
                <div className="flex items-center justify-between" key={share.name}>
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{
                        background: _125[i % _125.length],
                      }}
                    />
                    <span className="font-body-sm text-body-sm text-on-surface truncate">
                      {share.name}
                    </span>
                  </div>
                  <span className="font-label-md text-label-md text-on-surface font-semibold">
                    {Math.round(share.pct)}%
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
      <div className="bg-surface-container-lowest p-4 rounded-xl shadow-sm flex flex-col gap-3">
        <div className="flex items-center justify-between mb-1">
          <div>
            <h2 className="font-headline-sm text-headline-sm text-on-surface font-semibold">
              الأدوية الأكثر مبيعاً وربحية
            </h2>
            <span className="font-body-sm text-body-sm text-on-surface-variant">
              المنتجات الـ 5 الأقوى تأثيراً على عوائد الصيدلية
            </span>
          </div>
          <button
            onClick={() =>
              showToast('تصفية التقرير', 'يمكن تقييد النتائج حسب الفئة أو فترة مخصصة.', 'info')
            }
            className="w-8 h-8 rounded-full bg-surface-container flex items-center justify-center text-primary active:scale-90 transition-transform"
          >
            <span className="material-symbols-outlined text-[18px]">tune</span>
          </button>
        </div>
        {topProducts.length === 0 ? (
          <p className="font-body-sm text-body-sm text-on-surface-variant bg-surface-container-low rounded-lg p-3 text-center">
            لا تتوفر بيانات مبيعات لهذه الفترة بعد.
          </p>
        ) : (
          <div className="flex flex-col gap-2">
            {topProducts.map((row, i) => {
              const product = row.prod
              const sharePct = profit > 0 ? Math.round((row.profit / profit) * 100) : 0

              return (
                <div
                  className="flex items-center justify-between p-2.5 bg-surface-container-low rounded-lg gap-2"
                  key={product?.id ?? i}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-10 h-10 rounded-lg flex items-center justify-center bg-surface-container text-primary shrink-0">
                      <span className="material-symbols-outlined text-[20px]">
                        {categoryIcon(product?.category)}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h3 className="font-label-lg text-label-lg text-on-surface font-semibold truncate">
                          {product?.name || 'منتج'}
                        </h3>
                        <span
                          className={`font-label-sm text-label-sm px-1.5 py-0.2 rounded text-[10px] shrink-0 ${product?.rx ? 'bg-surface-container text-on-surface-variant' : 'bg-tertiary-fixed text-on-tertiary-fixed-variant'}`}
                        >
                          {product?.rx ? 'وصفة' : 'OTC'}
                        </span>
                      </div>
                      <span className="font-body-sm text-body-sm text-outline truncate">
                        {product?.scientific || '—'} • {row.qty.toLocaleString('ar-EG')} وحدة مباعة
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end shrink-0">
                    <span className="font-label-lg text-label-lg text-primary font-bold">
                      {formatMoney(row.profit)}
                    </span>
                    <span className="font-label-sm text-label-sm text-secondary flex items-center font-medium">
                      <span className="material-symbols-outlined text-[14px]">trending_up</span>{' '}
                      {sharePct}%
                    </span>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between bg-surface-container p-3 rounded-xl">
        <div className="flex items-center gap-2 min-w-0">
          <span className="material-symbols-outlined text-primary text-[20px] shrink-0">
            file_download
          </span>
          <span className="font-label-md text-label-md text-on-surface font-medium truncate">
            تصدير التقرير التحليلي بصيغة PDF
          </span>
        </div>
        <button
          onClick={handleExport}
          className="bg-primary text-on-primary font-label-md text-label-md px-3 py-1.5 rounded-lg active:scale-95 transition-transform shrink-0"
        >
          تحميل
        </button>
      </div>
    </div>
  )
}
