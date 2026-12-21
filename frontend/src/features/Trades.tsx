import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { SubmitForm } from './Forms'
import { api } from '../services/api'
import type { Portfolio } from '../types/model'
export function Transactions({ p }: { p: Portfolio }) {
  const [open, setOpen] = useState(false),
    [request, setRequest] = useState(''),
    qc = useQueryClient(),
    route = 'portfolios/' + p.id + '/trades'
  const trades = useQuery({ queryKey: ['trades', p.id], queryFn: () => api<any[]>(route) })
  return (
    <section className="panel content">
      <h2>Transactions</h2>
      <p>Buys use available cash. Sales credit the cash balance after fees.</p>
      {!!p.owner_id && (
        <button
          onClick={() => {
            setRequest(crypto.randomUUID())
            setOpen(!open)
          }}
        >
          {open ? 'Close form' : 'Record a trade'}
        </button>
      )}
      {open && (
        <SubmitForm
          label="Record trade"
          submit={async (f) => {
            await api(route, 'POST', { ...Object.fromEntries(f), requestId: request })
            setOpen(false)
            qc.invalidateQueries()
          }}
        >
          <div className="fields">
            <label>
              Side
              <select name="side">
                <option>BUY</option>
                <option>SELL</option>
              </select>
            </label>
            <label>
              Symbol
              <select name="symbol">
                {(p.benchmark === 'SPY' ? ['AAPL', 'MSFT', 'IBM', 'SPY'] : ['ARC', 'HLX', 'VRD', 'NTH']).map(
                  (x) => (
                    <option key={x}>{x}</option>
                  ),
                )}
              </select>
            </label>
            {['quantity', 'price', 'fee'].map((k) => (
              <label key={k}>
                {k}
                <input
                  name={k}
                  type="number"
                  step=".000001"
                  min={k === 'fee' ? 0 : 0.000001}
                  defaultValue={k === 'fee' ? 0 : undefined}
                  required
                />
              </label>
            ))}
            <label>
              Trade date
              <input type="date" name="date" required />
            </label>
          </div>
        </SubmitForm>
      )}
      {trades.isError ? (
        <button onClick={() => trades.refetch()}>Retry transactions</button>
      ) : trades.isPending ? (
        <small>Loading transactions…</small>
      ) : trades.data?.length ? (
        trades.data.map((t) => (
          <p key={t.id}>
            {t.trade_date} · {t.side} {t.quantity} {t.symbol} @ {t.unit_price} · Fee {t.fee}
          </p>
        ))
      ) : (
        <small>No recorded trades.</small>
      )}
    </section>
  )
}
