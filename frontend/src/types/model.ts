export type Portfolio = {
  id: number
  name: string
  currency: string
  benchmark: string
  owner_id: number | null
  updated_at: string
}
export type Position = {
  id: number
  symbol: string
  name: string
  kind: string
  sector: string
  geography: string
  currency: string
  source: string
  quantity: number
  cost: number | null
  tradeDate: string | null
  asOf: string | null
  price: number | null
  value: number | null
  pnl: number | null
  weight: number | null
  change: number | null
}
export type Point = { day: string; portfolio: number; benchmark: number; drawdown: number; daily: number }
export type Metrics = {
  periodReturn: number | null
  benchmarkReturn: number | null
  excess: number | null
  volatility: number | null
  drawdown: number | null
  beta: number | null
  correlation: number | null
  observations: number
}
export type View = {
  holdings: Position[]
  total: number | null
  pricedSubtotal: number
  pnl: number | null
  dailyChange: number | null
  topFive: number | null
  asOf: string | null
  source: string
  freshness: string
  series: Point[]
  metrics: Metrics
}
export const pct = (v: number | null | undefined, signed = false) =>
  v == null || !Number.isFinite(v) ? '—' : (signed && v > 0 ? '+' : '') + (v * 100).toFixed(2) + '%'
export const money = (v: number | null | undefined, c = 'USD') =>
  v == null || !Number.isFinite(v)
    ? '—'
    : new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 2 }).format(v)

export function periodStart(last: string, range: string) {
  if (!last || range === 'ALL') return ''
  const date = new Date(last + 'T00:00Z')
  const day = date.getUTCDate()
  date.setUTCMonth(date.getUTCMonth() - Number(range.slice(0, -1)) + 1, 0)
  date.setUTCDate(Math.min(day, date.getUTCDate()))
  return date.toISOString().slice(0, 10)
}

export const quantity = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 6 })
export const unitMoney = (n: number | null, c: string) =>
  n == null ? '—' : n.toLocaleString('en-US', { style: 'currency', currency: c, maximumFractionDigits: 6 })
export const periodLabel = (range: string) => (range === 'ALL' ? 'Full history' : range)
export const points = (n: number | null) => (n == null ? '—' : pct(n, true).replaceAll('%', ' pp'))

// Use round percentage intervals with a zero reference, even for a flat cash series.
export function returnAxis(series: { value: number; benchmark: number }[], compare: boolean) {
  let low = 0,
    high = 0
  for (const d of series) {
    low = Math.min(low, d.value, compare ? d.benchmark : 0)
    high = Math.max(high, d.value, compare ? d.benchmark : 0)
  }
  const target = (high - low) / 5 || 0.005
  const magnitude = 10 ** Math.floor(Math.log10(target))
  const step = ([1, 2, 2.5, 5, 10].find((x) => x * magnitude >= target) ?? 10) * magnitude
  const start = low === high ? -1 : Math.floor(low / step)
  const end = low === high ? 1 : Math.ceil(high / step)
  const ticks = Array.from({ length: end - start + 1 }, (_, i) => (start + i) * step)
  return {
    ticks,
    format: (n: number) =>
      Number((n * 100).toFixed(Math.max(2, Math.min(10, 1 - Math.floor(Math.log10(step * 100)))))) + '%',
  }
}

// The first point is the rebasing date. It has no preceding return in this window.
export function dailyExtremes(series: Point[]) {
  if (series.length < 3) return []
  let highest = series[1],
    lowest = series[1]
  for (const d of series.slice(2)) {
    if (d.daily > highest.daily) highest = d
    if (d.daily < lowest.daily) lowest = d
  }
  return highest.daily === lowest.daily ? [] : [highest, lowest]
}

// Use the last peak before the first deepest trough and the first subsequent recovery.
export function drawdownDates(series: Point[]) {
  let trough = 0
  for (let i = 1; i < series.length; i++) if (series[i].drawdown < series[trough].drawdown) trough = i
  if (!trough || series[trough].drawdown >= 0) return []
  let peak = trough - 1
  while (peak > 0 && series[peak].drawdown < 0) peak--
  const dates = [
    { label: 'Peak', day: series[peak].day },
    { label: 'Trough', day: series[trough].day },
  ]
  const recovery = series.find((point, index) => index > trough && point.drawdown === 0)
  if (recovery) dates.push({ label: 'Recovery', day: recovery.day })
  return dates
}
// The series starts at 100. Formatting helpers expect fractional returns.
export function periodReturns(point: Pick<Point, 'portfolio' | 'benchmark'>) {
  return {
    portfolio: point.portfolio / 100 - 1,
    benchmark: point.benchmark / 100 - 1,
    excess: (point.portfolio - point.benchmark) / 100,
  }
}
