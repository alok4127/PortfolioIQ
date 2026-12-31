import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../services/api'
import { money, type Position } from '../types/model'

const products = ['BTC-USD', 'ETH-USD']
type Trade = { symbol: string; price: number; time: string; cached?: boolean }
type StockFeed = { status: string; trades: Trade[] }

function Sparkline({ trades }: { trades: Trade[] }) {
  if (trades.length < 2) return <small>Collecting trades for the chart</small>
  const values = trades.map((trade) => trade.price)
  const low = Math.min(...values)
  const spread = Math.max(...values) - low
  const coordinates = values
    .map((price, index) => {
      const x = (index * 118) / (values.length - 1) + 1
      const y = spread ? 27 - ((price - low) / spread) * 23 : 16
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return (
    <svg
      className="quoteSparkline"
      viewBox="0 0 120 32"
      preserveAspectRatio="none"
      role="img"
      aria-label={`Recent sampled trades, from ${money(values[0])} to ${money(values.at(-1))}`}
    >
      <path className="baseline" d="M1 28H119" fill="none" />
      <polyline className="trace" points={coordinates} fill="none" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function MarketWatch({ holdings }: { holdings: Position[] }) {
  const portfolioDemo = typeof document !== 'undefined' && document.documentElement.hasAttribute('data-portfolio-demo')
  const [quotes, setQuotes] = useState<Record<string, Trade[]>>({})
  const [connection, setConnection] = useState('Connecting')
  const [attempt, retryFeed] = useState(0)
  const [showStocks, setShowStocks] = useState(false)
  const [now, setNow] = useState(Date.now)
  const stocks = useQuery({
    queryKey: ['stock-trades'],
    queryFn: () => api<StockFeed>('market-data/trades'),
    enabled: showStocks,
    refetchInterval: 15000,
  })
  useEffect(() => {
    if (portfolioDemo) return
    let disposed = false
    let socket: WebSocket
    let retry: number
    let delay = 1000
    let lastMessage = Date.now()
    let lastTrade = lastMessage
    let pending: Record<string, Trade> = {}
    function connect() {
      lastTrade = lastMessage = Date.now()
      socket = new WebSocket('wss://ws-feed.exchange.coinbase.com')
      socket.onopen = () =>
        socket.send(
          JSON.stringify({ type: 'subscribe', product_ids: products, channels: ['ticker', 'heartbeat'] }),
        )
      socket.onmessage = ({ data }) => {
        let tick
        try {
          tick = JSON.parse(data)
        } catch {
          return
        }
        lastMessage = Date.now()
        if (!tick) return
        if (tick.type === 'error') {
          socket.close()
          return
        }
        if (tick.type !== 'ticker' || !products.includes(tick.product_id)) return
        const price = Number(tick.price)
        const time = Date.parse(tick.time)
        if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(time) || time > Date.now() + 5000)
          return
        const queued = pending[tick.product_id]
        if (queued && time <= Date.parse(queued.time)) return
        lastTrade = Date.now()
        delay = 1000
        pending[tick.product_id] = { symbol: tick.product_id, price, time: tick.time }
        setConnection('Connected')
      }
      socket.onerror = () => socket.close()
      socket.onclose = () => {
        if (disposed) return
        setConnection('Reconnecting')
        retry = window.setTimeout(connect, delay)
        delay = Math.min(delay * 2, 30000)
      }
    }
    connect()
    const timer = window.setInterval(() => {
      setNow(Date.now())
      if (Object.keys(pending).length) {
        const batch = pending
        pending = {}
        setQuotes((previous) => {
          const next = { ...previous }
          for (const trade of Object.values(batch)) {
            const history = previous[trade.symbol] ?? []
            if (history.length && Date.parse(trade.time) <= Date.parse(history.at(-1)!.time)) continue
            next[trade.symbol] = [...history.slice(-59), trade]
          }
          return next
        })
      }
      if (Date.now() - lastTrade > 60000 && socket.readyState === WebSocket.OPEN)
        setConnection('No recent trades')
      if (socket.readyState < WebSocket.CLOSING && Date.now() - lastMessage > 20000) socket.close()
    }, 1000)
    return () => {
      disposed = true
      clearTimeout(retry)
      clearInterval(timer)
      socket.onclose = null
      socket.onmessage = null
      socket.onerror = null
      // Do not subscribe after leaving the page. Closing a pending handshake
      // immediately makes browsers report an aborted connection.
      if (socket.readyState === WebSocket.CONNECTING) socket.onopen = () => socket.close()
      else if (socket.readyState === WebSocket.OPEN) socket.close()
    }
  }, [attempt])
  if (portfolioDemo) {
    const priced = holdings.filter(row => row.asOf && row.price != null && row.kind.toLowerCase() !== 'cash')
    return <section className="panel watch">
      <div className="panelHead"><div><h2>Closing prices</h2>
        <p>Historical teaching data from this portfolio. Live exchange feeds are off in the demo.</p>
      </div></div>
      {priced.length ? <div className="quoteGrid historical-closes">{priced.map(row =>
        <div key={row.id}><strong>{row.symbol}</strong><span>{money(row.price, row.currency)}</span>
          <small>{row.name} · {row.asOf}</small></div>)}</div>
        : <p>No dated positions. Add a priced holding to see its closing price.</p>}
    </section>
  }
  function tile(symbol: string, trade?: Trade, streaming = false) {
    const age = trade ? now - Date.parse(trade.time) : Infinity
    const fresh = age >= -5000 && age < 60000
    const live = fresh && streaming && connection === 'Connected' && navigator.onLine
    const cached = trade?.cached || stocks.isError || !navigator.onLine
    let label = fresh ? 'Recent IEX trade' : 'Stale IEX trade'
    if (cached) label = fresh ? 'Cached IEX trade' : 'Cached IEX trade, stale'
    if (streaming) label = live ? 'Live' : fresh ? 'Last received trade' : 'Stale trade'
    const quantity = holdings.reduce(
      (total, holding) =>
        holding.symbol === symbol && holding.currency === 'USD' ? total + holding.quantity : total,
      0,
    )
    return (
      <div className="quoteTile" key={symbol}>
        <b>{symbol}</b>
        <strong>{trade ? money(trade.price) : '—'}</strong>
        <small>
          {trade ? (
            <>
              <span className={live ? 'liveDot' : ''} />
              {label} {' '}
              <time dateTime={trade.time} title={new Date(trade.time).toLocaleString()}>
                {new Date(trade.time).toLocaleString(undefined, {
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                  second: '2-digit',
                })}
              </time>
            </>
          ) : streaming && ['Reconnecting', 'No recent trades'].includes(connection) ? (
            connection === 'Reconnecting' ? (
              'Feed unavailable, retrying'
            ) : (
              'No current price'
            )
          ) : (
            connection === 'Connected' ? 'Waiting for a trade' : 'No quote available'
          )}
        </small>
        {streaming && trade && <Sparkline trades={quotes[symbol] ?? []} />}
        {trade && quantity > 0 && <small>Position at last trade, {money(quantity * trade.price)}</small>}
      </div>
    )
  }
  return (
    <section className="panel watch">
      <div className="panelHead">
        <div>
          <h2>Market watch</h2>
          <p>USD spot trades from Coinbase Exchange. Separate from portfolio valuation.</p>
        </div>
        <span className="feedStatus" role="status">
          {navigator.onLine ? connection : 'Offline'}
        </span>
        {navigator.onLine && ['No recent trades', 'Reconnecting'].includes(connection) && (
          <button
            onClick={() => {
              setConnection('Connecting')
              retryFeed((n) => n + 1)
            }}
          >
            Retry stream
          </button>
        )}
      </div>
      <div className="quoteGrid">{products.map((symbol) => tile(symbol, quotes[symbol]?.at(-1), true))}</div>
      <details onToggle={(event) => setShowStocks(event.currentTarget.open)}>
        <summary>US equities from Alpaca IEX</summary>
        <p>
          {stocks.isError ? 'Stock feed unavailable' : stocks.data?.status || 'Checking feed'}, checks every
          15 seconds
        </p>
        {(stocks.isError || stocks.data?.status === 'Refresh unavailable') && (
          <button onClick={() => stocks.refetch()}>Retry equity feed</button>
        )}
        {!!stocks.data?.trades.length && (
          <div className="quoteGrid">{stocks.data.trades.map((trade) => tile(trade.symbol, trade))}</div>
        )}
      </details>
    </section>
  )
}
