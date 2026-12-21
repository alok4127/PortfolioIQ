import { useState } from 'react'
import type { UseQueryResult } from '@tanstack/react-query'
import { ScrollTable } from '../components/Analytics'
type Instrument = {
  symbol: string
  source: string
  status: string | null
  as_of: string | null
  succeeded_at: string | null
}
export type CoverageData = { configured: boolean; instruments: Instrument[] }
export function Coverage({ market }: { market: UseQueryResult<CoverageData> }) {
  const [filter, setFilter] = useState('')
  const instruments = market.data?.instruments.filter((x) => x.symbol.includes(filter.trim().toUpperCase()))
  return (
    <section className="panel content coverage">
      <div className="panelHead">
        <div>
          <h2>Data coverage</h2>
          {market.data && (
            <p role="status">
              {instruments?.length} of {market.data.instruments.length} instruments · Alpha Vantage ·{' '}
              {market.data.configured ? 'Configured' : 'API key required'}
            </p>
          )}
        </div>
        {market.data && (
          <label>
            Find a symbol
            <input type="search" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </label>
        )}
      </div>
      {market.isError && <button onClick={() => market.refetch()}>Coverage unavailable. Retry</button>}
      {market.isPending && <p role="status">Checking coverage…</p>}
      {market.data && (
        <>
          <p className="formula">
            Raw end-of-day closes · Teaching prices and USDINR rates are historical. Conversions require the
            rate on the observation date.
          </p>
          {!instruments?.length ? (
            <p role="status">No matching instruments.</p>
          ) : (
            <ScrollTable label="Market coverage">
              <table>
                <thead>
                  <tr>
                    {['Symbol', 'Price date', 'Status', 'Source', 'Last successful refresh'].map((x) => (
                      <th scope="col" key={x}>
                        {x}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {instruments.map((x) => {
                    const provider = x.source === 'Alpha Vantage'
                    const stale =
                      provider &&
                      x.as_of &&
                      Date.parse(x.as_of) < Date.parse(new Date().toISOString().slice(0, 10)) - 4 * 86400000
                    return (
                      <tr key={x.symbol}>
                        <th scope="row">{x.symbol}</th>
                        <td>
                          {x.as_of || (provider ? 'No price' : '—')}
                          {stale && <small className="negative">Stale</small>}
                        </td>
                        <td>
                          {x.source === 'Teaching fixture'
                            ? 'Historical teaching data'
                            : x.status || x.source}
                        </td>
                        <td>{x.source}</td>
                        <td>{x.succeeded_at ? new Date(x.succeeded_at).toLocaleString() : '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </ScrollTable>
          )}
        </>
      )}
    </section>
  )
}
