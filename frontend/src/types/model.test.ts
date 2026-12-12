import {it,expect} from 'vitest'
import {money,pct,periodStart} from './model'
it('distinguishes zero, unavailable and signed movement',()=>{expect(pct(0)).toBe('0.00%');expect(pct(null)).toBe('—');expect(pct(.025,true)).toBe('+2.50%');expect(money(null)).toBe('—');expect(money(1234.5)).toBe('$1,234.50')})
it('clamps month ends and handles leap years and year boundaries',()=>{
 expect(periodStart('2026-03-31','1M')).toBe('2026-02-28')
 expect(periodStart('2024-03-31','1M')).toBe('2024-02-29')
 expect(periodStart('2026-01-15','3M')).toBe('2025-10-15')
 expect(periodStart('2026-01-15','ALL')).toBe('')
})
