import { it, expect } from 'vitest'
import { money, pct, periodStart, drawdownDates, periodReturns } from './model'
it('distinguishes zero, unavailable and signed movement', () => {
  expect(pct(0)).toBe('0.00%')
  expect(pct(null)).toBe('—')
  expect(pct(0.025, true)).toBe('+2.50%')
  expect(money(null)).toBe('—')
  expect(money(1234.5)).toBe('$1,234.50')
})
it('clamps month ends and handles leap years and year boundaries', () => {
  expect(periodStart('2026-03-31', '1M')).toBe('2026-02-28')
  expect(periodStart('2024-03-31', '1M')).toBe('2024-02-29')
  expect(periodStart('2026-01-15', '3M')).toBe('2025-10-15')
  expect(periodStart('2026-01-15', 'ALL')).toBe('')
})

import { csvHeaders } from '../services/csv'
import { periodLabel, points, quantity, unitMoney } from './model'
it('parses quoted headers and rejects ambiguous mappings', () => {
  expect(csvHeaders('"stock, name","cost ""USD""",quantity\nABC,1,2')).toEqual([
    'stock, name',
    'cost "USD"',
    'quantity',
  ])
  for (const invalid of [
    '',
    'symbol,',
    'symbol,symbol',
    '"open',
    'a,"b"z',
    Array.from({ length: 33 }, (_, i) => String(i)).join(','),
  ])
    expect(() => csvHeaders(invalid)).toThrow()
})
it('preserves fractional units and distinguishes unavailable returns from zero', () => {
  expect(quantity(0.000001)).toBe('0.000001')
  expect(unitMoney(0.000001, 'USD')).toBe('$0.000001')
  expect(points(-0.0102)).toBe('-1.02 pp')
  expect(points(null)).toBe('—')
  expect(money(Infinity)).toBe('—')
  expect(periodLabel('3M')).toBe('3M')
  expect(periodLabel('ALL')).toBe('Full history')
})

import { returnAxis } from './model'
it('keeps a zero tick, covers the benchmark, and handles constant prices', () => {
  const rows = [
    { value: -0.00005, benchmark: 0.272 },
    { value: 0.04, benchmark: 0.1 },
  ]
  const comparison = returnAxis(rows, true)
  expect(comparison.ticks).toContain(0)
  expect(comparison.ticks.at(-1)).toBeGreaterThanOrEqual(0.272)
  expect(returnAxis(rows, false).ticks.at(-1)).toBeLessThan(0.1)
  expect(returnAxis([], true).ticks.length).toBe(3)
})

import { dailyExtremes } from './model'
it('ranks aligned daily returns without treating the first date as a trading day', () => {
  const series = [0, -0.02, -0.01, -0.03].map((daily, i) => ({
    day: '2026-01-0' + (i + 1),
    daily,
    drawdown: 0,
    portfolio: 100,
    benchmark: 100,
  }))
  expect(dailyExtremes(series).map((d) => d.day)).toEqual(['2026-01-03', '2026-01-04'])
  expect(dailyExtremes(series.slice(0, 2))).toEqual([])
  expect(dailyExtremes(series.map((d) => ({ ...d, daily: 0 })))).toEqual([])
})

it('marks the most recent peak, first deepest loss and first recovery within the window', () => {
  const points = [0, 0, -0.03, -0.05, -0.05, -0.02, 0, 0].map((drawdown, i) => ({
    day: String(i),
    daily: 0,
    benchmark: 100,
    portfolio: 100 * (1 + drawdown),
    drawdown,
  }))
  expect(drawdownDates(points).map((p) => p.day)).toEqual(['1', '3', '6'])
  expect(drawdownDates(points.slice(0, 6)).map((p) => p.day)).toEqual(['1', '3'])
  expect(drawdownDates(points.slice(0, 2))).toEqual([])
  expect(drawdownDates([])).toEqual([])
})
it('converts both marked indices to returns from the same base as the chart', () => {
  const marked = periodReturns({portfolio: 123.7, benchmark: 127.09})
  expect(pct(marked.portfolio, true)).toBe('+23.70%')
  expect(pct(marked.benchmark, true)).toBe('+27.09%')
  expect(marked.excess).toBeCloseTo(-0.0339)
  expect(periodReturns({portfolio: 100, benchmark: 100})).toEqual({portfolio: 0, benchmark: 0, excess: 0})
})
