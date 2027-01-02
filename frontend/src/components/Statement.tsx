import { useState, type CSSProperties } from 'react'
import { Link } from 'react-router-dom'
import { money, pct, points, periodLabel, periodReturns, dailyExtremes, type Portfolio, type View } from '../types/model'

function tone(n: number | null) {
  return n == null || n === 0 ? '' : n > 0 ? 'positive' : 'negative'
}

function ReturnTrace({ series }: { series: View['series'] }) {
  if (series.length < 2 || series.some(point => !Number.isFinite(point.portfolio))) return null
  let low = 0, high = 0
  for (const { portfolio } of series) {
    low = Math.min(low, portfolio)
    high = Math.max(high, portfolio)
  }
  const y = (value: number) => high === low ? 19 : 35 - 32 * (value - low) / (high - low)
  const points = series.map((point, i) => (i * 200 / (series.length - 1)).toFixed(2) + ',' + y(point.portfolio).toFixed(2))
  return <svg aria-hidden="true" viewBox="0 0 200 38" preserveAspectRatio="none">
    <path d={'M0 ' + y(0) + ' H200'} stroke="currentColor" strokeDasharray="3 4" opacity=".45" />
    <polyline points={points.join(' ')} fill="none" stroke="currentColor" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    <circle cx="200" cy={y(series[series.length - 1].portfolio)} r="3" fill="currentColor" />
  </svg>
}

function ValueBreakdown({ daily, currency }: { daily: View; currency: string }) {
  const [id, choose] = useState<number>()
  const positions = daily.holdings.filter(h => h.value != null && h.weight != null)
    .sort((a, b) => (b.value ?? 0) - (a.value ?? 0))
  const current = positions.find(h => h.id === id) ?? positions[0]
  if (!current || !daily.total || current.value == null || current.weight == null) return null
  const index = positions.indexOf(current)
  return <div className="value-breakdown">
    <label>Inside this value
      <select value={current.id} onChange={e => choose(Number(e.target.value))} aria-label="Inspect a holding">
        {positions.map(h => <option key={h.id} value={h.id}>{h.symbol}</option>)}
      </select>
    </label>
    <div aria-live="polite" aria-atomic="true">
      <div className="holding-share" aria-hidden="true">
        <i style={{width: Math.max(0, Math.min(100, current.weight * 100)) + '%'}} />
      </div>
      <div className="holding-value" key={current.id}>
        <b>{money(current.value,currency)}</b>
        <span>{pct(current.weight)} of total</span>
      </div>
    </div>
    {positions.length > 1 && <div className="holding-nav">
      <button type="button" aria-label="Previous holding" disabled={index === 0} onClick={()=>choose(positions[index-1].id)}>←</button>
      <span role="status">{current.symbol} · {index+1} of {positions.length}</span>
      <button type="button" aria-label="Next holding" disabled={index === positions.length-1} onClick={()=>choose(positions[index+1].id)}>→</button>
    </div>}
  </div>
}

export function Ledger({
  p,
  v,
  daily,
  range,
  pin,
  onPin,
}: {
  p: Portfolio
  v: View
  daily: View
  range: string
  pin: string
  onPin: (s: string) => void
}) {
  const valuation = money(daily.total, p.currency)
  return (
    <section className="ledger" aria-label="Portfolio valuation">
      <div className="leadValue">
        <h2 className="rubric">Portfolio value ({p.currency})</h2>
        <strong className={valuation.length > 12 ? 'largeAmount' : ''}>{valuation}</strong>
        <ValueBreakdown daily={daily} currency={p.currency}/>

      <button type="button" className="toPerformance" onClick={e=>{
        const target=e.currentTarget.closest('.statement')?.querySelector<HTMLElement>('.performance')
        target?.focus({preventScroll:true})
        target?.scrollIntoView({block:'start',behavior:document.documentElement.dataset.motion==='off'||matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
      }}>
        <ReturnTrace series={v.series} />
        <span>Explore returns</span>
      </button>
      </div>
      <dl className="balance">
        <div>
          <dt>Unrealized P&amp;L</dt>
          <dd className={tone(daily.pnl)}>{money(daily.pnl, p.currency)}</dd>
        </div>
        <div>
          <dt>Daily price change</dt>
          <dd className={tone(daily.dailyChange)}>{pct(daily.dailyChange, true)}</dd>
        </div>
      </dl>
      <div className="periodFigure" aria-live="polite">
        <div className="rubric">{periodLabel(range)} price return</div>
        <strong className={tone(v.metrics.periodReturn)}>{pct(v.metrics.periodReturn, true)}</strong>
      </div>
      <dl className="balance riskBalance">
        <div>
          <dt>Max drawdown</dt>
          <dd>{pct(v.metrics.drawdown)}</dd>
        </div>
        <div>
          <dt>Annualized volatility</dt>
          <dd>{pct(v.metrics.volatility)}</dd>
        </div>
      </dl>
        <details className="risk-glossary"><summary>What do these figures mean?</summary>
          <p>Drawdown is the largest fall from a previous peak. Annualized volatility describes how widely returns varied, scaled to a year.</p>
        </details>
        <Turns v={v} pin={pin} onPin={onPin} />
      <Link to="/analytics/risk">
        Review risk
      </Link>
    </section>
  )
}

export function Turns({ v, pin, onPin }: { v: View; pin: string; onPin: (day: string) => void }) {
  const extremes = dailyExtremes(v.series)
  const selected = extremes.find(point => point.day === pin)
  const marked = selected && periodReturns(selected)
  return (
    <>
      {' '}
      {extremes.length > 0 && (
        <div className="turns">
          <div className="rubric">Mark a day on the chart</div>
          {extremes.map((point, i) => (
            <button
              key={point.day}
              aria-pressed={pin === point.day}
              title={pin === point.day ? 'Clear date marker' : 'Mark this date on the chart'}
              onClick={() => onPin(pin === point.day ? '' : point.day)}
            >
              <span>{i === 0 ? 'Best day' : 'Worst day'}</span>
              <time dateTime={point.day}>{point.day}</time>
              <b className={tone(point.daily)}>{pct(point.daily, true)}</b>
            </button>
          ))}
          {marked && <div className="date-reading" role="status">
            <span>Since period start</span>
            <div>Portfolio {pct(marked.portfolio,true)}</div>
            <div>Benchmark {pct(marked.benchmark,true)}</div>
            <div>Difference {points(marked.excess)}</div>
            <button type="button" onClick={()=>onPin('')}>Clear date marker</button>
          </div>}
        </div>
      )}
    </>
  )
}

const categories = {
  symbol: 'Holding',
  sector: 'Sector',
  kind: 'Asset class',
  geography: 'Geography',
  currency: 'Currency',
}
export type Group = keyof typeof categories
type Selection = {
  group: Group
  selected: string
  regroup: (field: Group) => void
  choose: (name: string) => void
}
export function Capital({ v, p, selection }: { v: View; p: Portfolio; selection?: Selection }) {
  const [local, setLocal] = useState<Group>('symbol')
  const group = selection?.group ?? local
  const regroup = selection?.regroup ?? setLocal
  const [active, highlight] = useState('')
  const amounts = new Map<string, { weight: number; value: number }>()
  for (const h of v.holdings) {
    if (h.weight == null || h.value == null) continue
    const name = h[group]
    const prior = amounts.get(name)
    amounts.set(name, { weight: (prior?.weight ?? 0) + h.weight, value: (prior?.value ?? 0) + h.value })
  }
  const parts = [...amounts].sort((a, b) => b[1].weight - a[1].weight)
  return (
    <section className="capital allocation" aria-label="Current allocation">
      <div className="capitalHead">
        <h2>{selection ? 'Allocation breakdown' : 'Capital allocation'}</h2>
        <label>
          {selection ? 'Group allocation by' : 'Group by'}
          <select
            value={group}
            onChange={(e) => {
              highlight('')
              regroup(e.target.value as Group)
            }}
          >
            {Object.entries(categories)
              .slice(0, selection ? 5 : 3)
              .map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
          </select>
        </label>
      </div>
      {v.total == null ? (
        <p>Weights require complete pricing and same-day FX.</p>
      ) : (
        <>
          <div key={'labels-' + group} className={selection ? 'parts weights' : 'parts'}>
            {parts.map(([name, data], i) => {
              const selected = selection?.selected === name
              const props = {
                style: { '--share': Math.max(0,Math.min(100,data.weight*100))+'%', '--order': Math.min(i, 6) } as CSSProperties,
                className: active === name || selected ? 'lit' : '',
                onMouseEnter: () => highlight(name),
                onMouseLeave: () => highlight(''),
                onFocus: () => highlight(name),
                onBlur: () => highlight(''),
              }
              const body = (
                <>
                  <span>{name}</span>
                  <b>{pct(data.weight)}</b>
                  <small>{money(data.value, p.currency)}</small>
                  {selection ? (
                    <span aria-hidden className="choiceMark">
                      {selected ? '−' : '+'}
                    </span>
                  ) : null}
                </>
              )
              return selection ? (
                <button key={name} {...props} aria-pressed={selected} onClick={() => selection.choose(selected ? '' : name)}>
                  {body}
                </button>
              ) : (
                <Link
                  key={name}
                  {...props}
                  to="/allocation"
                  state={{ position: v.holdings.findIndex((h) => h[group] === name), group }}
                >
                  {body}
                </Link>
              )
            })}
          </div>
        </>
      )}
    </section>
  )
}
