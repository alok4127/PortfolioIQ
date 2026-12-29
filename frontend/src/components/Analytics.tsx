import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRightLeft } from 'lucide-react'
import { money, pct, unitMoney, quantity, type View, type Position } from '../types/model'

function tone(value: number | null) {
  return value == null || value === 0 ? '' : value < 0 ? 'negative' : 'positive'
}
export function ScrollTable({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [overflow, setOverflow] = useState(false)
  useEffect(() => {
    const el = ref.current!
    const observer = new ResizeObserver(() => setOverflow(el.scrollWidth > el.clientWidth + 1))
    observer.observe(el)
    observer.observe(el.querySelector('table')!)
    return () => observer.disconnect()
  }, [])
  return (
    <>
      {overflow && (
        <small className="scrollHint">
          <ArrowRightLeft aria-hidden size={15} /> Swipe or focus here and use ← → for more columns
        </small>
      )}
      <div className="tableScroll" ref={ref} role="region" aria-label={label} tabIndex={0}>
        {children}
      </div>
    </>
  )
}
export function Table({
  rows,
  currency,
  edit,
}: {
  rows: Position[]
  currency: string
  edit?: (h: Position) => void
}) {
  const [expanded, setExpanded] = useState(false)
  if (!rows.length)
    return (
      <p className="empty" role="status">
        No matching positions.
      </p>
    )
  return (
    <div className={'tableFrame ' + (expanded ? 'expanded' : '')}>
      <button
        type="button"
        className="columnToggle"
        aria-expanded={expanded}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? 'Show summary' : 'Show all columns'}
      </button>
      <ScrollTable label={'Holdings in ' + currency}>
        <table className={edit ? 'positions editable' : 'positions'}>
          <thead>
            <tr>
              {[
                'Instrument',
                'Value in ' + currency,
                'Weight',
                'Unrealized P&L',
                'Quantity',
                'Local price',
                'Local cost / unit',
                'Acquired',
                'Price date',
                ...(edit ? ['Action'] : []),
              ].map((x) => (
                <th scope="col" key={x}>
                  {x}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((h) => (
              <tr key={h.id}>
                <th scope="row">
                  <div className="instrument">
                    <div>
                      <b>{h.symbol}</b>
                      <small>{h.name}</small>
                    </div>
                  </div>
                </th>
                <td>
                  {h.price == null
                    ? 'No price'
                    : h.value == null
                      ? 'FX unavailable'
                      : money(h.value, currency)}
                </td>
                <td>
                  {pct(h.weight)}
                  {h.weight != null && (
                    <span aria-hidden className="weightTrack">
                      <i style={{ width: 100 * h.weight + '%' }} />
                    </span>
                  )}
                </td>
                <td className={tone(h.pnl)}>{money(h.pnl, currency)}</td>
                <td>{quantity(h.quantity)}</td>
                <td>{unitMoney(h.price, h.currency)}</td>
                <td>{unitMoney(h.cost, h.currency)}</td>
                <td>{h.tradeDate || 'Not recorded'}</td>
                <td>
                  {h.asOf || 'Unavailable'}
                  <small>{h.source === 'Teaching fixture' ? 'Teaching data' : h.source}</small>
                </td>
                {edit && (
                  <td>
                    <button aria-label={'Edit ' + h.symbol} onClick={() => edit(h)}>
                      Edit
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollTable>
    </div>
  )
}

export function Movers({ v }: { v: View }) {
  const rows = v.holdings
    .filter((h) => h.change != null && h.kind !== 'Cash')
    .sort((a, b) => Math.abs(b.change!) - Math.abs(a.change!))
    .slice(0, 5)
  return (
    <section className="panel">
      <div className="panelHead">
        <div>
          <h2>Top movers</h2>
          <p>Ranked by absolute change between the last two local closes</p>
        </div>
        <Link to="/market-data">Price coverage</Link>
      </div>
      <div className="weights">
        {rows.map((h) => (
          <div className="movement" key={h.id}>
            <span>
              {h.symbol}{' '}
              <small>
                {h.name}, {h.asOf}
              </small>
            </span>
            <strong className={tone(h.change)}>{pct(h.change, true)}</strong>
          </div>
        ))}
        {!rows.length && <p>No comparable closes available.</p>}
      </div>
    </section>
  )
}

export function Method() {
  return (
    <details className="method">
      <summary>How these figures are calculated</summary>
      <p>
        Price return tracks today’s quantities from the latest recorded acquisition or the start of the
        selected period, whichever is later. Only dates with all closes, benchmark and required FX are
        included. Dividends, fees and cash flows are excluded. This is a price comparison, not total return.
      </p>
      <p>
        Daily change uses the last two aligned closes. Excess is portfolio return minus benchmark return in
        percentage points. Market value uses each position’s latest close and same-day FX. Unrealized P&amp;L
        subtracts recorded cost using acquisition-date FX where needed.
      </p>
      <p>
        An em dash means unavailable. Missing prices or same-day rates prevent a complete valuation. A
        historical date is not a live quote.
      </p>
    </details>
  )
}
