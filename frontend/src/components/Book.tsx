import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, ChevronRight, Landmark } from 'lucide-react'
import { money, pct, type Portfolio, type View, type Position } from '../types/model'
import { Table, Method } from './Analytics'

export function Valuation({ p, v, children }: { p: Portfolio; v: View; children?: ReactNode }) {
  const value = money(v.total, p.currency)
  return (
    <div className="bookValue">
      <div className="leadValue">
        <div className="rubric">Portfolio value · {p.currency}</div>
        <strong className={value.length > 12 ? 'largeAmount' : ''}>{value}</strong>
      </div>
      <dl className="balance">
        <div>
          <dt>Positions</dt>
          <dd>{v.holdings.length}</dd>
        </div>
        <div>
          <dt>Unrealized P&amp;L</dt>
          <dd>{money(v.pnl, p.currency)}</dd>
        </div>
        <div>
          <dt>Daily change</dt>
          <dd>{pct(v.dailyChange, true)}</dd>
        </div>
      </dl>
      {children}
    </div>
  )
}
export function Directory({
  p,
  v,
  list,
  open,
}: {
  p: Portfolio
  v: View
  list: Portfolio[]
  open: (id: number) => void
}) {
  return (
    <div className="folio">
      <section className="marginNote">
        <h2 className="rubric">Active portfolio</h2>
        <h3>{p.name}</h3>
        <Valuation p={p} v={v}>
          <Link to={'/portfolios/' + p.id}>
            Open portfolio <ArrowUpRight size={15} />
          </Link>
        </Valuation>
      </section>
      <section className="directory">
        <h2>Your portfolios</h2>
        {list.map((x) => (
          <button
            className="portfolioRow"
            aria-current={x.id === p.id ? true : undefined}
            onClick={() => open(x.id)}
            key={x.id}
          >
            <Landmark size={20} />
            <span>
              <b>{x.name}</b>
              <small>
                {x.owner_id ? 'Private' : 'Read-only demo'} · {x.currency} · {x.benchmark}
              </small>
            </span>
            <span>
              {x.id === p.id && <em>Active</em>}
              <small>Updated {new Date(x.updated_at).toLocaleDateString()}</small>
            </span>
            <ChevronRight size={16} />
          </button>
        ))}
      </section>
    </div>
  )
}

export function Holdings({ p, v, edit }: { p: Portfolio; v: View; edit?: (h: Position) => void }) {
  const [filter, setFilter] = useState('')
  const [sort, order] = useState('original')
  const rows = v.holdings.filter((h) =>
    (h.symbol + ' ' + h.name).toLowerCase().includes(filter.trim().toLowerCase()),
  )
  if (sort === 'symbol') rows.sort((a, b) => a.symbol.localeCompare(b.symbol))
  if (sort === 'value' || sort === 'pnl') rows.sort((a, b) => (b[sort] ?? -Infinity) - (a[sort] ?? -Infinity))
  return (
    <>
      <div className="bookStrip">
        <Valuation p={p} v={v} />
      </div>
      <section className="positionBook">
        <div className="panelHead">
          <div>
            <h2>Positions</h2>
            <p role="status">
              {rows.length} of {v.holdings.length} positions · {p.currency}
            </p>
          </div>
          <div className="bookTools">
            <label>
              Order by
              <select value={sort} onChange={(e) => order(e.target.value)}>
                <option value="original">Portfolio order</option>
                <option value="value">Highest value</option>
                <option value="pnl">Highest P&amp;L</option>
                <option value="symbol">Symbol A–Z</option>
              </select>
            </label>
            <input
              type="search"
              placeholder="Search symbol or name"
              aria-label="Search holdings"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          </div>
        </div>
        <Table rows={rows} currency={p.currency} edit={edit} />
      </section>
      <Method />
    </>
  )
}
