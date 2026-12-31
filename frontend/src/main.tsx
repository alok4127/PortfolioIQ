import './navigationMotion'
import {ChevronLeft as RailChevron, UserRound as RailAccount} from 'lucide-react'
import { History } from './features/History'
import { MarketWatch } from './components/MarketWatch'
import { Transactions } from './features/Trades'
import React, { Suspense, useState, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Link, useLocation, useNavigate } from 'react-router-dom'
import { QueryClient, QueryClientProvider, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  LayoutDashboard,
  BriefcaseBusiness,
  Layers3,
  LineChart,
  Activity,
  PieChart,
  Upload,
  Database,
  FileText,
  Settings,
  Menu,
  Sun,
  Moon,
  Download,
  Plus,
} from 'lucide-react'
import { api } from './services/api'
import { Portfolio, Position, View, money, periodStart } from './types/model'
import { Directory, Holdings } from './components/Book'
import { Dialog, Login, PortfolioForm, HoldingForm } from './features/Forms'
import { SecuritySettings, ProofFields, type Account } from './features/Security'
import { SubmitForm } from './features/Forms'
import { Imports } from './features/Imports'
import './styles.css'
import './edition.css'
import './pages.css'

import { Research, Breakdown } from './features/Research'
import { Reports, downloadReport } from './features/Reports'
import { Coverage, type CoverageData } from './features/Coverage'
import { Method } from './components/Analytics'
import { useDrawer, useActivity } from './services/workspace'
const nav = [
  ['Overview', '/overview', LayoutDashboard],
  ['Portfolios', '/portfolios', BriefcaseBusiness],
  ['Holdings', '/holdings', Layers3],
  ['Performance', '/analytics/performance', LineChart],
  ['Risk analysis', '/analytics/risk', Activity],
  ['Allocation', '/allocation', PieChart],
  ['Imports', '/imports', Upload],
  ['Market data', '/market-data', Database],
  ['Reports', '/reports', FileText],
  ['Settings', '/settings', Settings],
] as const
function App() {
  const path = useLocation().pathname,
    go = useNavigate(),
    qc = useQueryClient()
  const [selection, select] = useState(0),
    [modal, setModal] = useState(''),
    [editing, setEditing] = useState<Position>(),
    [range, setRange] = useState('ALL'),
    [theme, setTheme] = useState(localStorage.getItem('theme') || 'light'),
    [motion, setMotion] = useState(localStorage.getItem('motion') === 'off'),
    [notice, setNotice] = useState('')
  useEffect(() => {
    const mq = matchMedia('(prefers-color-scheme: dark)')
    function apply() {
      const active = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme
      document.documentElement.dataset.theme = active
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', active === 'dark' ? '#1A2C3A' : '#102640')
    }
    apply()
    mq.addEventListener('change', apply)
    localStorage.setItem('theme', theme)
    return () => mq.removeEventListener('change', apply)
  }, [theme])
  useEffect(() => {
    document.documentElement.dataset.motion = motion ? 'off' : 'on'
    localStorage.setItem('motion', motion ? 'off' : 'on')
  }, [motion])
  const account = useQuery({
    queryKey: ['session'],
    queryFn: () => api<Account>('session'),
    refetchInterval: 30000,
    refetchOnWindowFocus: 'always',
    // The online event can precede a working connection. Retry only fetch transport
    // failures, never a server rejection. The network handler owns revalidation.
    refetchOnReconnect: false,
    retry: (attempt, error) => attempt < 2 && error instanceof TypeError,
    retryDelay: (attempt) => 500 * 2 ** attempt,
  })
  const [verifyAfter, setVerifyAfter] = useState(0)
  const identity = account.data?.username
  useEffect(() => {
    function recheck() {
      if (!account.data?.signedIn) return
      setVerifyAfter(Date.now())
      void account.refetch()
    }
    window.addEventListener('portfolio-session-check', recheck)
    return () => window.removeEventListener('portfolio-session-check', recheck)
  }, [account.data?.signedIn, account.refetch])
  const [owner, setOwner] = useState<string>()
  const [exportPath, setExportPath] = useState('')
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    function handleNetworkChange() {
      setOffline(!navigator.onLine)
      if (navigator.onLine) {
        setVerifyAfter(Date.now())
        void account.refetch().then((result) => {
          if (result.isSuccess) void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
        })
      }
    }
    window.addEventListener('online', handleNetworkChange)
    window.addEventListener('offline', handleNetworkChange)
    return () => {
      window.removeEventListener('online', handleNetworkChange)
      window.removeEventListener('offline', handleNetworkChange)
    }
  }, [qc, account.refetch])
  const [reviewed, setReviewed] = useState(Number(sessionStorage.getItem('reviewedAlert') || 0))
  const alert = account.data?.securityAlert || 0
  const locked = Boolean(
    (account.data?.signedIn || account.data?.enrollmentRequired) &&
    (offline || account.isError || account.failureCount > 0 || account.dataUpdatedAt < verifyAfter),
  )
  const list = useQuery({
    queryKey: ['portfolios', identity, account.data?.signedIn],
    queryFn: () => api<Portfolio[]>('portfolios'),
    enabled: !!identity && !locked,
  })
  const visiblePortfolios =
    locked || owner !== identity
      ? []
      : list.data?.filter((x) => account.data?.signedIn || x.owner_id === null)
  const deep = path.match(/^\/portfolios\/(\d+)$/),
    p =
      visiblePortfolios?.find((x) => x.id === (deep ? Number(deep[1]) : selection)) ||
      (deep ? undefined : visiblePortfolios?.[0])
  const id = p?.id,
    root = 'portfolios/' + id + '/',
    full = useQuery({
      queryKey: ['valuation', id],
      queryFn: () => api<View>(root + 'valuation'),
      enabled: !!id,
      refetchInterval: 60000,
    })
  const last = full.data?.series.at(-1)?.day || '',
    since = periodStart(last, range)
  const showPerformance =
    Boolean(deep) || ['/', '/overview', '/analytics/performance', '/analytics/risk'].includes(path)
  const ranged = useQuery({
    queryKey: ['range', id, last, range],
    queryFn: () => api<View>(root + 'performance?from=' + since),
    enabled: Boolean(id && since && showPerformance),
    refetchInterval: 60000,
  })
  // Keep current holdings and daily movement separate from the historical window.
  const v = locked ? undefined : full.data
  const comparison =
    v && showPerformance && since && ranged.data && !ranged.isError
      ? {
          ...v,
          series: ranged.data.series,
          metrics: ranged.data.metrics,
          dailyChange: ranged.data.dailyChange,
        }
      : v
  useEffect(() => {
    window.scrollTo(0, 0)
    setNotice('')
  }, [path, id])
  const [railCompact, setRailCompact] = useState(() => {
    try { return localStorage.getItem('portfolioiq.rail') === 'compact' } catch { return false }
  })
  const railName = railCompact ? 'Expand sidebar' : 'Collapse sidebar'
  function changeRail() {
    setRailCompact(!railCompact)
    try { localStorage.setItem('portfolioiq.rail', railCompact ? 'expanded' : 'compact') } catch { /* Session only */ }
  }
  const { mobile, setMobile } = useDrawer()
  useActivity(!!account.data?.signedIn && !locked)
  useEffect(() => {
    if (!identity || owner === identity) return
    setOwner(identity)
    setEditing(undefined)
    setExportPath('')
    setNotice('')
    select(0)
    setRange('ALL')
    setMobile(false)
    setModal(account.data?.enrollmentRequired ? 'security' : '')
    if (owner) {
      qc.removeQueries({
        predicate: (q) =>
          q.queryKey[0] !== 'session' && !(q.queryKey[0] === 'portfolios' && q.queryKey[1] === identity),
      })
      go(account.data?.signedIn ? '/portfolios' : '/overview', { replace: true })
    }
  }, [identity, owner, qc, account.data, go])
  const activeRange = since && ranged.data && !ranged.isError ? range : 'ALL'
  useEffect(() => {
    if (deep && p && p.id === Number(deep[1])) select(p.id)
  }, [path, id])
  const detail = !!deep,
    page = detail ? 'Overview' : nav.find((n) => n[1] === path)?.[0] || 'Overview'
  const market = useQuery({
    queryKey: ['market'],
    queryFn: () => api<CoverageData>('market-data'),
    enabled: page === 'Market data' || page === 'Settings',
    refetchInterval: 60000,
  })
  function confirmExport(path: string) {
    setExportPath(path)
    setModal('export')
  }
  async function exportCurrent() {
    if (p?.owner_id) {
      confirmExport(root + 'report')
      return
    }
    try {
      await downloadReport(root + 'report')
    } catch (e) {
      setNotice((e as Error).message)
    }
  }
  async function signOut() {
    setMobile(false)
    try {
      await api('session/logout', 'POST')
      await qc.cancelQueries()
      setVerifyAfter(Date.now())
      await account.refetch()
    } catch {
      setNotice('Could not sign out. Check the connection and try again.')
    }
  }
  function refresh() {
    qc.invalidateQueries()
  }
  function create() {
    setModal(account.data?.enrollmentRequired ? 'security' : account.data?.signedIn ? 'portfolio' : 'auth')
  }
  function change(h?: Position) {
    if (!p?.owner_id) {
      create()
      return
    }
    setEditing(h)
    setModal('holding')
  }
  function selectPortfolio(id: number) {
    select(id)
    setModal('')
    setRange('ALL')
    refresh()
    go('/portfolios/' + id)
  }
  const previousPath = React.useRef(path)
  useEffect(() => {
    document.title = page + ' | PortfolioIQ'
    if (previousPath.current === path) return
    previousPath.current = path
    const main = document.getElementById('workspace-content')
    if (main && !document.querySelector('dialog[open]')) {
      const target = main.querySelector('h1') ?? main
      target.focus({ preventScroll: true })
    }
  }, [path, page])
  const title = page === 'Overview' ? p?.name || 'Portfolio overview' : page
  return (
    <div className="workspace" data-compact={railCompact}>
      <a className="skipLink" href="#workspace-content">
        Skip to content
      </a>
      <aside
        id="workspace-navigation"
        role={mobile ? 'dialog' : undefined}
        aria-modal={mobile || undefined}
        aria-label="Workspace navigation"
        className={mobile ? 'open' : ''}
      >
        <div className="brand">PortfolioIQ</div>
        <button type="button" className="railToggle" onClick={changeRail} aria-expanded={!railCompact}
          aria-label={railName} title={railName}><RailChevron size={18} aria-hidden="true"/></button>
        <nav className="navList" aria-label="Workspace">
          {nav.map(([label, url, Icon], i) => (
            <React.Fragment key={url}>
              {[0, 3, 6].includes(i) && (
                <div className="navGroup">
                  {i === 0 ? 'Workspace' : i === 3 ? 'Analytics' : 'Data & tools'}
                </div>
              )}
              <Link
                title={label} aria-label={label} to={url}
                onClick={() => {
                  setMobile(false)
                  setNotice('')
                }}
                aria-current={label === page ? 'page' : undefined}
                className={label === page ? 'active' : ''}
              >
                <Icon size={17} />
                {label}
              </Link>
            </React.Fragment>
          ))}
        </nav>
        <div className="account">
          <div className="avatar">
            {(locked ? '•' : account.data?.username || 'D').slice(0, 1).toUpperCase()}
          </div>
          <div>
            <b>{locked ? 'Locked' : account.data?.username || 'Demo visitor'}</b>
            <button
              aria-label={account.data?.signedIn ? 'Sign out' : 'Sign in / register'}
              title={account.data?.signedIn ? 'Sign out' : 'Sign in / register'}
              onClick={async () => {
                if (account.data?.signedIn) {
                  await signOut()
                } else {
                  setMobile(false)
                  setModal(account.data?.enrollmentRequired ? 'security' : 'auth')
                }
              }}
            >
              <RailAccount className="rail-account-icon" size={18} aria-hidden="true" />
              {account.data?.signedIn ? 'Sign out' : 'Sign in / register'}
            </button>
          </div>
        </div>
      </aside>
      {mobile && <button className="scrim" aria-label="Close navigation" onClick={() => setMobile(false)} />}
      <main id="workspace-content" tabIndex={-1}>
        <header>
          <button
            className="menu"
            aria-controls="workspace-navigation"
            aria-expanded={mobile}
            aria-label="Toggle navigation"
            onClick={() => setMobile(!mobile)}
          >
            <Menu size={20} />
          </button>
          <span className="mobileName">PortfolioIQ</span>
          <select
            aria-label="Active portfolio"
            value={id || ''}
            onChange={(e) => {
              select(Number(e.target.value))
              setRange('ALL')
              if (detail) go('/portfolios/' + e.target.value)
              else if (page === 'Allocation') go('/allocation')
            }}
          >
            {!p && (
              <option value="" disabled>
                Select portfolio
              </option>
            )}
            {visiblePortfolios?.map((x) => (
              <option key={x.id} value={x.id}>
                {x.name} ({x.currency})
              </option>
            ))}
          </select>
          <button
            className="themeSwitch"
            aria-label="Toggle light and dark theme"
            onClick={() => setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark')}
          >
            <Sun size={17} />
            <Moon size={17} />
          </button>
        </header>
        <article
          className={page === 'Overview' ? 'overview' : 'chapter'}
          data-page={page}
          key={path + identity}
        >
          {offline && (
            <div className="panel content" role="status">
              {locked
                ? 'Offline. Reconnect to verify your session and view private portfolios.'
                : 'Offline. Market updates are paused. Previously loaded values may be out of date.'}
            </div>
          )}
          {locked && !offline && !account.isError && <p role="status">Verifying session…</p>}
          {!offline && (account.isError || list.isError || full.isError) && (
            <div className="panel content" role="alert">
              {locked
                ? 'Session verification failed. Private data is hidden.'
                : 'Workspace refresh failed. Previously loaded values may be out of date.'}{' '}
              <button onClick={refresh}>Retry connection</button>
            </div>
          )}
          {notice && !locked && (
            <p className="panel content" role="status">
              {notice}
            </p>
          )}
          {!locked && alert > 0 && alert !== reviewed && (
            <div role="status" className="panel content">
              A verification attempt failed or a recovery code was used.{' '}
              <Link to="/settings">Review account activity</Link>{' '}
              <button
                onClick={() => {
                  sessionStorage.setItem('reviewedAlert', String(alert))
                  setReviewed(alert)
                }}
              >
                Dismiss
              </button>
            </div>
          )}
          <Suspense
            fallback={
              <div className="panel content" role="status">
                Loading charts…
              </div>
            }
          >
            <div className="pageHead">
              <div>
                <h1 tabIndex={-1}>{title}</h1>
                {page === 'Overview' && v && (
                  <div className="dateline">
                    <span>
                      {v.source === 'Teaching fixture' ? 'Historical teaching data' : v.source}
                    </span>
                    <span>{v.asOf ? 'Oldest price ' + v.asOf : 'No prices'}</span>
                    <span>
                      {v.holdings.length} positions in {p?.currency}
                    </span>
                    {v.freshness !== 'Historical fixture' && v.holdings.length > 0 && (
                      <span>{v.freshness}</span>
                    )}
                  </div>
                )}
                {page !== 'Overview' && p && v && (
                  <div className="dateline">
                    {page === 'Market data' ? (
                      <>
                        <span>Exchange trades</span>
                        <span>End-of-day price coverage</span>
                      </>
                    ) : page === 'Settings' ? (
                      <>
                        <span>{account.data?.signedIn ? 'Private workspace' : 'Demo visitor'}</span>
                        <span>Appearance and security</span>
                      </>
                    ) : page === 'Portfolios' ? (
                      <>
                        <span>{visiblePortfolios?.length} available</span>
                        <span>{visiblePortfolios?.filter((item) => item.owner_id).length} private</span>
                      </>
                    ) : (
                      <>
                        <span>
                          {v.source === 'Teaching fixture' ? 'Historical teaching data' : v.source}
                        </span>
                        <span>
                          {p.name} ({p.currency})
                        </span>
                        <span>{v.asOf ? 'Oldest price ' + v.asOf : 'No prices'}</span>
                        {v.freshness !== 'Historical fixture' && !!v.holdings.length && (
                          <span>{v.freshness}</span>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
              {p && !['Settings', 'Imports', 'Market data'].includes(page) && (
                <button
                  className="primary"
                  aria-label={
                    page === 'Holdings'
                      ? 'Add holding'
                      : page === 'Portfolios'
                        ? 'New portfolio'
                        : 'Export report'
                  }
                  onClick={() =>
                    page === 'Holdings' ? change() : page === 'Portfolios' ? create() : exportCurrent()
                  }
                >
                  {page === 'Holdings' || page === 'Portfolios' ? <Plus size={16} /> : <Download size={16} />}{' '}
                  {page === 'Holdings'
                    ? 'Add holding'
                    : page === 'Portfolios'
                      ? 'New portfolio'
                      : 'Export report'}
                </button>
              )}
            </div>
            {page === 'Market data' && !locked && <MarketWatch holdings={v?.holdings || []} />}
            {!offline && !locked && !account.isError && !list.isError && !full.isError && (!p || !v) && (
              <div className="panel content" role="status">
                {deep && list.isSuccess && !list.isFetching && !p ? (
                  <>
                    This portfolio is unavailable. <Link to="/portfolios">Choose a portfolio</Link>
                  </>
                ) : list.isSuccess && !list.data.length ? (
                  <button onClick={create}>Create a portfolio</button>
                ) : (
                  'Loading portfolio…'
                )}
              </div>
            )}
            {p && v && (
              <>
                {showPerformance && since && ranged.isPending && (
                  <span role="status" className="periodStatus">
                    Loading {range} comparison…
                  </span>
                )}
                {showPerformance && since && ranged.isError && (
                  <div role="alert">
                    Showing full history.{' '}
                    <button onClick={() => ranged.refetch()}>Retry selected period</button>
                  </div>
                )}
                {v.freshness === 'Stale' && (
                  <p className="panel content" role="status">
                    Stale valuation. At least one price is over four calendar days old.{' '}
                    <Link to="/market-data">Review coverage</Link>
                  </p>
                )}
                {v.total == null && v.holdings.length > 0 && (
                  <p className="panel content" role="status">
                    Missing prices or same-day FX. Priced subtotal {money(v.pricedSubtotal, p.currency)}{' '}
                    excludes unpriced positions. <Link to="/market-data">Review coverage</Link>
                  </p>
                )}
                {!v.holdings.length &&
                  ['Overview', 'Holdings', 'Performance', 'Risk analysis', 'Allocation'].includes(page) && (
                    <section className="panel content">
                      <h2>No positions yet</h2>
                      <p>
                        Add a holding or import a CSV to calculate market value. Performance needs two aligned
                        dates.
                      </p>
                      <button onClick={() => change()}>Add first holding</button>{' '}
                      <Link to="/imports">Import CSV</Link>
                    </section>
                  )}
                {showPerformance && !!v.holdings.length && comparison && (
                  <Research
                    key={id}
                    page={page}
                    p={p}
                    v={comparison}
                    daily={v}
                    range={activeRange}
                    setRange={setRange}
                  />
                )}
                {detail && (
                  <>
                    <div className="folio activity">
                      <Transactions p={p} />
                      <section className="panel content">
                        <h2>Portfolio activity</h2>
                        <History scope={account.data?.username || 'demo'} path={root + 'audit'} />
                      </section>
                    </div>
                  </>
                )}
                {page === 'Portfolios' && (
                  <Directory p={p} v={v} list={visiblePortfolios ?? []} open={selectPortfolio} />
                )}
                {page === 'Holdings' && !!v.holdings.length && (
                  <Holdings key={id} p={p} v={v} edit={p.owner_id ? change : undefined} />
                )}
                {page === 'Allocation' && !!v.holdings.length && <Breakdown key={id} p={p} v={v} />}
                {page === 'Imports' && <Imports key={id} p={p} edit={create} updated={refresh} />}
                {page === 'Market data' && <Coverage market={market} />}
                {page === 'Reports' && (
                  <Reports key={id} p={p} v={v} create={create} confirmExport={confirmExport} />
                )}
                {page === 'Settings' && (
                  <div className="folio settings">
                    <section className="panel content preferences">
                      <h2>Appearance and data</h2>
                      <div className="swatches" aria-hidden="true" key={theme}>
                        <i />
                        <i />
                        <i />
                        <i />
                        <i />
                      </div>
                      <label>
                        Appearance
                        <select value={theme} onChange={(e) => setTheme(e.target.value)}>
                          <option value="light">Light (Oxford &amp; Parchment)</option>
                          <option value="dark">Dark (French Blue &amp; Porcelain)</option>
                          <option value="system">Match system</option>
                        </select>
                      </label>
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={motion}
                          onChange={(e) => setMotion(e.target.checked)}
                        />
                        Reduce motion
                      </label>
                      <h3>Portfolio configuration</h3>
                      <p>
                        {p.name} ({p.currency}), benchmark {p.benchmark}
                      </p>
                      <button onClick={() => (p.owner_id ? setModal('settings') : create())}>
                        Manage portfolio
                      </button>
                      <h3>Market refresh</h3>
                      <p>
                        End-of-day observations refresh automatically when the server has a provider key.
                        Provider key{' '}
                        {market.data
                          ? market.data.configured
                            ? 'configured'
                            : 'unconfigured'
                          : 'status unavailable'}
                        .
                      </p>
                      <button
                        onClick={() => {
                          refresh()
                          setNotice('Workspace refresh requested.')
                        }}
                      >
                        Reload workspace data
                      </button>
                    </section>
                    {!account.data?.signedIn && (
                      <section className="panel content guestSecurity">
                        <h2>Account security</h2>
                        <p>Sign in to manage authenticators, passkeys and active sessions.</p>
                        <button onClick={create}>Sign in or register</button>
                      </section>
                    )}
                    {account.data?.signedIn && (
                      <SecuritySettings key={identity} account={account.data} updated={refresh} />
                    )}
                  </div>
                )}{' '}
              </>
            )}
          </Suspense>
        </article>
      </main>
      {modal && !locked && owner === identity && (
        <Dialog
          title={
            modal === 'security'
              ? 'Secure your workspace'
              : modal === 'export'
                ? 'Confirm private export'
                : modal === 'auth'
                  ? 'Your workspace'
                  : modal === 'portfolio'
                    ? 'New portfolio'
                    : modal === 'settings'
                      ? 'Portfolio settings'
                      : editing
                        ? 'Edit holding'
                        : 'Add holding'
          }
          close={() => setModal('')}
        >
          {modal === 'auth' ? (
            <Login
              done={() => {
                setModal('')
                void account.refetch()
              }}
            />
          ) : modal === 'security' && account.data ? (
            <SecuritySettings
              account={account.data}
              updated={() => {
                refresh()
                setModal('')
                go('/portfolios')
              }}
            />
          ) : modal === 'export' ? (
            <SubmitForm
              label="Confirm and export"
              submit={async (f) => {
                await api('session/reauth', 'POST', Object.fromEntries(f))
                await downloadReport(exportPath)
                setModal('')
              }}
            >
              <p>
                {exportPath.includes('snapshots/')
                  ? 'Download saved snapshot (JSON)'
                  : 'Download current valuation (CSV)'}{' '}
                for {p?.name}
              </p>
              <ProofFields mfa={!!account.data?.mfaEnabled} />
            </SubmitForm>
          ) : modal === 'portfolio' || modal === 'settings' ? (
            <PortfolioForm p={modal === 'settings' ? p : undefined} done={selectPortfolio} />
          ) : (
            p && (
              <HoldingForm
                p={p}
                h={editing}
                done={() => {
                  setModal('')
                  refresh()
                }}
              />
            )
          )}
        </Dialog>
      )}
    </div>
  )
}
const client = new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 15000 } } })
createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
)
