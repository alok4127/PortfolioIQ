import { lazy, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { ArrowUpRight } from 'lucide-react'
import { Ledger, Capital, Turns, type Group } from '../components/Statement'
import { Table, Movers, Method } from '../components/Analytics'
import { MarketWatch } from '../components/MarketWatch'
import { money, pct, periodLabel, points, drawdownDates, type Portfolio, type View } from '../types/model'
const Performance = lazy(() => import('../components/Charts').then((m) => ({ default: m.Performance })))
export function Research({
  page,
  p,
  v,
  daily,
  range,
  setRange,
}: {
  page: string
  p: Portfolio
  v: View
  daily: View
  range: string
  setRange: (range: string) => void
}) {
  const [marked, mark] = useState({ range: '', day: '' })
  const pin = marked.range === range && v.series.some((t) => t.day === marked.day) ? marked.day : ''
  const onPin = (day: string) => mark({ range, day })
  const [mode, setMode] = useState('performance')
  const [shock, setShock] = useState(-10)
  const overview = page === 'Overview',
    risk = page === 'Risk analysis'
  const stats = v.metrics
  const holdings = [...v.holdings].sort((a, b) => (b.value ?? -1) - (a.value ?? -1))
  const dates = risk ? drawdownDates(v.series) : []
  const shockValue =
    v.total == null
      ? null
      : (v.holdings.reduce((n, h) => n + (h.kind === 'Cash' ? 0 : (h.value ?? 0)), 0) * shock) / 100
  const chart = (
    <Performance
      v={v}
      bench={p.benchmark}
      range={range}
      setRange={(r) => {
        onPin('')
        setRange(r)
      }}
      pin={pin}
      clearPin={() => onPin('')}
      paired={!risk && mode === 'performance'}
      mode={risk ? 'drawdown' : mode}
    />
  )
  return (
    <>
      {overview ? (
        <>
          <div className="statement">
            <Ledger pin={pin} onPin={onPin} p={p} v={v} daily={daily} range={range} />
            {chart}
          </div>
          <Capital v={v} p={p} />
          <Method />
          <section className="panel">
            <div className="panelHead">
              <div>
                <h2>Portfolio holdings</h2>
                <p>Current positions by market value · {p.currency}</p>
              </div>
              <Link to="/holdings">
                View holdings <ArrowUpRight size={14} />
              </Link>
            </div>
            <Table rows={holdings} currency={p.currency} />
          </section>
          <Movers v={v} />
          <MarketWatch holdings={v.holdings} />
        </>
      ) : (
        <>
          <div className="statement analysis">
            {risk ? (
              <section className="ledger" aria-label="Risk measures">
                <div className="leadValue">
                  <h2 className="rubric">{periodLabel(range)} max drawdown</h2>
                  <strong>{pct(stats.drawdown)}</strong>
                </div>
                <dl className="balance">
                  <div>
                    <dt>Annualized volatility</dt>
                    <dd>{pct(stats.volatility)}</dd>
                  </div>
                  <div>
                    <dt>Top-five share</dt>
                    <dd>{pct(v.topFive)}</dd>
                  </div>
                  <div>
                    <dt>Beta</dt>
                    <dd>{stats.beta?.toFixed(2) ?? '—'}</dd>
                  </div>
                  <div>
                    <dt>Correlation</dt>
                    <dd>{stats.correlation?.toFixed(2) ?? '—'}</dd>
                  </div>
                </dl>
                <small>
                  {stats.observations} aligned returns · {p.benchmark}
                </small>
                {dates.length > 0 && (
                  <div className="turns">
                    <div className="rubric">Deepest decline</div>
                    {dates.map(({ label, day }) => (
                      <button
                        key={day}
                        aria-pressed={pin === day}
                        onClick={() => onPin(pin === day ? '' : day)}
                      >
                        <span>{label}</span>
                        <time dateTime={day}>{day}</time>
                        <ArrowUpRight size={14} aria-hidden />
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : (
              <section className="ledger" aria-label="Performance summary">
                <div className="leadValue">
                  <h2 className="rubric">{periodLabel(range)} price return</h2>
                  <strong>{pct(stats.periodReturn, true)}</strong>
                </div>
                <dl className="balance">
                  <div>
                    <dt>{p.benchmark}</dt>
                    <dd>{pct(stats.benchmarkReturn, true)}</dd>
                  </div>
                  <div>
                    <dt>Excess return</dt>
                    <dd>{points(stats.excess)}</dd>
                  </div>
                </dl>
                <div className="periodFigure">
                  <div className="rubric">Portfolio value · {p.currency}</div>
                  <strong className="accountValue">{money(daily.total, p.currency)}</strong>
                </div>
                <dl className="balance">
                  <div>
                    <dt>Unrealized P&amp;L</dt>
                    <dd>{money(daily.pnl, p.currency)}</dd>
                  </div>
                  <div>
                    <dt>Daily price change</dt>
                    <dd>{pct(daily.dailyChange, true)}</dd>
                  </div>
                </dl>
                <Turns v={v} pin={pin} onPin={onPin} />
                <label className="inlineField">
                  Return series
                  <select value={mode} onChange={(e) => setMode(e.target.value)}>
                    <option value="performance">Cumulative price return</option>
                    <option value="daily">Daily return</option>
                  </select>
                </label>
              </section>
            )}
            {chart}
          </div>
          {risk && (
            <>
              <section className="scenario">
                <div>
                  <h2>Hypothetical price shock</h2>
                  <p>All non-cash positions at constant FX</p>
                </div>
                <label>
                  <span>
                    Price change{' '}
                    <b>
                      {shock > 0 ? '+' : ''}
                      {shock}%
                    </b>
                  </span>
                  <input
                    type="range"
                    min="-50"
                    max="50"
                    value={shock}
                    aria-valuetext={shock + '%'}
                    onChange={(e) => setShock(+e.target.value)}
                  />
                  <small aria-hidden="true">
                    <span>−50%</span>
                    <span>0%</span>
                    <span>+50%</span>
                  </small>
                </label>
                <div>
                  <div className="rubric">Estimated change</div>
                  <output className={shockValue ? (shockValue < 0 ? 'negative' : 'positive') : ''}>
                    {money(shockValue, p.currency)}
                  </output>
                </div>
              </section>
              <p className="formula">
                Volatility uses 252 sessions per year. Beta and correlation need 20 aligned returns and a
                varying benchmark. Correlation also needs portfolio variation.
              </p>
            </>
          )}
          <Method />
        </>
      )}
    </>
  )
}

export function Breakdown({ p, v }: { p: Portfolio; v: View }) {
  const { state } = useLocation()
  const group: Group = state?.group === 'sector' || state?.group === 'kind' ? state.group : 'symbol'
  const chosen = Number.isInteger(state?.position) ? v.holdings[state.position] : undefined
  const [field, setField] = useState<Group>(chosen ? group : 'sector')
  const [drill, setDrill] = useState(chosen?.[group] ?? '')
  const selected = v.holdings.some((h) => h[field] === drill) ? drill : ''
  const rows = v.holdings.filter((h) => !selected || h[field] === selected)
  return (
    <>
      <Capital
        v={v}
        p={p}
        selection={{
          group: field,
          selected,
          choose: setDrill,
          regroup: (key) => {
            setField(key)
            setDrill('')
          },
        }}
      />
      <section className="positionBook">
        <div className="panelHead">
          <div>
            <h2 aria-live="polite">{selected || 'All positions'}</h2>
            <p>
              {rows.length} of {v.holdings.length} positions · weights across the whole portfolio
            </p>
          </div>
          {selected && <button onClick={() => setDrill('')}>Clear</button>}
        </div>
        <Table rows={rows} currency={p.currency} />
      </section>
    </>
  )
}
