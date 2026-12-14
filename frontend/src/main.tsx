import {History} from './features/History'
import {MarketWatch} from './components/MarketWatch'
import {Transactions} from './features/Trades'
import React,{lazy,Suspense,useState,useEffect} from 'react'
import {createRoot} from 'react-dom/client'
import {BrowserRouter,Link,useLocation,useNavigate} from 'react-router-dom'
import {QueryClient,QueryClientProvider,useQuery,useQueryClient} from '@tanstack/react-query'
import {LayoutDashboard,BriefcaseBusiness,Layers3,LineChart,Activity,PieChart,Upload,Database,FileText,Settings,PanelLeft,Sun,Moon,Download,ChevronRight,Plus,ArrowUpRight,Landmark} from 'lucide-react'
import {api} from './services/api'
import {Portfolio,Position,View,money,pct,periodStart} from './types/model'
import {Metrics,Table,Movers} from './components/Analytics'
import {Dialog,Login,PortfolioForm,HoldingForm,Imports} from './features/Forms'
import {SecuritySettings,ProofFields,type Account} from './features/Security'
import {SubmitForm} from './features/Forms'
import './styles.css'

const Performance = lazy(() => import('./components/Charts').then(module => ({default: module.Performance})))
const Allocation = lazy(() => import('./components/Charts').then(module => ({default: module.Allocation})))
const nav=[['Overview','/overview',LayoutDashboard],['Portfolios','/portfolios',BriefcaseBusiness],['Holdings','/holdings',Layers3],['Performance','/analytics/performance',LineChart],['Risk analysis','/analytics/risk',Activity],['Allocation','/allocation',PieChart],['Imports','/imports',Upload],['Market data','/market-data',Database],['Reports','/reports',FileText],['Settings','/settings',Settings]] as const
function App(){const path=useLocation().pathname,go=useNavigate(),qc=useQueryClient()
 const [selection,select]=useState(0),[modal,setModal]=useState(''),[editing,setEditing]=useState<Position>(),[range,setRange]=useState('ALL'),[filter,setFilter]=useState(''),[field,setField]=useState<'sector'|'symbol'|'kind'|'currency'|'geography'>('sector'),[drill,setDrill]=useState(''),[mobile,setMobile]=useState(false),[theme,setTheme]=useState(localStorage.getItem('theme')||'light'),[motion,setMotion]=useState(localStorage.getItem('motion')==='off'),[shock,setShock]=useState(-10),[period,setPeriod]=useState('performance'),[notice,setNotice]=useState('')
 useEffect(()=>{const mq=matchMedia('(prefers-color-scheme: dark)');function apply(){document.documentElement.dataset.theme=theme==='system'?(mq.matches?'dark':'light'):theme}apply();mq.addEventListener('change',apply);localStorage.setItem('theme',theme);return()=>mq.removeEventListener('change',apply)},[theme])
 useEffect(()=>{document.documentElement.dataset.motion=motion?'off':'on';localStorage.setItem('motion',motion?'off':'on')},[motion])
 const account=useQuery({queryKey:['session'],queryFn:()=>api<Account>('session'),refetchInterval:30000}),list=useQuery({queryKey:['portfolios'],queryFn:()=>api<Portfolio[]>('portfolios')})
 const [verifyAfter,setVerifyAfter]=useState(0)
 const [offline,setOffline]=useState(!navigator.onLine)
 useEffect(()=>{
   function handleNetworkChange(){
     setOffline(!navigator.onLine)
     if(navigator.onLine) {
       setVerifyAfter(Date.now())
       void qc.invalidateQueries()
     }
   }
   window.addEventListener('online',handleNetworkChange)
   window.addEventListener('offline',handleNetworkChange)
   return ()=>{
     window.removeEventListener('online',handleNetworkChange)
     window.removeEventListener('offline',handleNetworkChange)
   }
 },[qc])
 const [reviewed,setReviewed]=useState(Number(sessionStorage.getItem('reviewedAlert')||0))
 const alert=account.data?.securityAlert||0
 const locked=Boolean((account.data?.signedIn || account.data?.enrollmentRequired) && (offline || account.isError || account.dataUpdatedAt < verifyAfter))
 const visiblePortfolios=locked ? [] : list.data?.filter(x=>account.data?.signedIn||x.owner_id===null)
 const deep=path.match(/^\/portfolios\/(\d+)$/),p=visiblePortfolios?.find(x=>x.id===(deep?Number(deep[1]):selection))||visiblePortfolios?.[0]
 const id=p?.id,root='portfolios/'+id+'/',full=useQuery({queryKey:['valuation',id],queryFn:()=>api<View>(root+'valuation'),enabled:!!id, refetchInterval:60000})
 const last=full.data?.series.at(-1)?.day||'',since=periodStart(last,range)
 const showPerformance = Boolean(deep) || ['/', '/overview', '/analytics/performance', '/analytics/risk'].includes(path)
 const ranged=useQuery({queryKey:['range',id,last,range],queryFn:()=>api<View>(root+'performance?from='+since),enabled:Boolean(id&&since&&showPerformance),refetchInterval:60000})
 const v=locked ? undefined : showPerformance&&since?ranged.data??full.data:full.data
 useEffect(()=>{window.scrollTo(0,0);setDrill('');setFilter('')},[path,id])
 useEffect(()=>{
   if (!mobile) return
   const drawer=document.getElementById('workspace-navigation')
   const main=document.getElementById('workspace-content')
   const menu=document.querySelector<HTMLElement>('.menu')
   if (!drawer||!main) return
   const focusable=()=>Array.from(drawer.querySelectorAll<HTMLElement>('a[href],button:not([disabled])'))
   const active=drawer.querySelector<HTMLElement>('[aria-current=page]')
   main.inert=true
   ;(active??focusable()[0])?.focus()
   function dismiss(event:KeyboardEvent){
     if(event.key==='Escape'){event.preventDefault();setMobile(false)}
     if(event.key==='Tab'){
       const items=focusable(),first=items[0],last=items.at(-1)
       if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus()}
       if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus()}
     }
   }
   const desktop=matchMedia('(min-width: 801px)')
   const closeOnDesktop=()=>{if(desktop.matches)setMobile(false)}
   desktop.addEventListener('change',closeOnDesktop)
   window.addEventListener('keydown',dismiss)
   return ()=>{main.inert=false;window.removeEventListener('keydown',dismiss);desktop.removeEventListener('change',closeOnDesktop);if(!desktop.matches)menu?.focus()}
 },[mobile])
 useEffect(()=>{
   if (!account.data?.signedIn) return
   let last = 0
   function active() {
     if (Date.now()-last<60000) return
     last=Date.now()
     void api('session/touch','POST').catch(()=>qc.invalidateQueries({queryKey:['session']}))
   }
   window.addEventListener('pointerdown',active)
   window.addEventListener('keydown',active)
   return ()=>{window.removeEventListener('pointerdown',active);window.removeEventListener('keydown',active)}
 },[account.data?.signedIn,qc])
 useEffect(()=>{
   if (account.data?.signedIn===false) {
     setEditing(undefined)
     setExportPath('')
     if (!account.data.enrollmentRequired) setModal(current=>current==='auth'?current:'')
     qc.removeQueries({predicate:q=>['audit','snapshots','trades','imports','history','passkeys','devices'].includes(String(q.queryKey[0])) || (['valuation','range'].includes(String(q.queryKey[0])) && list.data?.some(p=>p.id===q.queryKey[1]&&p.owner_id!==null)===true)})
     void qc.invalidateQueries({queryKey:['portfolios']})
   }
 },[account.data?.signedIn,account.data?.enrollmentRequired,qc])
 const detail=!!deep,page=detail?'Overview':nav.find(n=>n[1]===path)?.[0]||'Overview'
 const market=useQuery({queryKey:['market'],queryFn:()=>api('market-data'),enabled:page==='Market data'||page==='Settings',refetchInterval:60000})
 const [exportPath,setExportPath]=useState('')
 function confirmExport(path:string){setExportPath(path);setModal('export')}
 const snaps=useQuery({queryKey:['snapshots',id],queryFn:()=>api<any[]>(root+'snapshots'),enabled:page==='Reports'&&!!id})
 function refresh(){qc.invalidateQueries()}
 function create(){setModal(account.data?.enrollmentRequired?'security':account.data?.signedIn?'portfolio':'auth')}
 function change(h?:Position){if(!p?.owner_id){create();return}setEditing(h);setModal('holding')}
 function selectPortfolio(id:number){select(id);setModal('');setRange('ALL');refresh();go('/portfolios/'+id)}
 const title=page==='Overview'?(p?.name||'Portfolio overview'):page
 const titles:Record<string,string>={'Holdings':'Review positions, valuations and cost basis.','Performance':'Compare your holdings with the selected benchmark.','Risk analysis':'Explore drawdowns, concentration and hypothetical shocks.','Allocation':'Explore how capital is distributed across your portfolio.','Portfolios':'Manage your investment research portfolios.','Reports':'Export valuations and preserve portfolio snapshots.','Imports':'Add positions from a mapped CSV file.','Market data':'Inspect source coverage and observation dates.','Settings':'Manage your workspace preferences.'}
 return <div className="workspace"><a className="skipLink" href="#workspace-content">Skip to content</a><aside id="workspace-navigation" role={mobile?'dialog':undefined} aria-modal={mobile||undefined} aria-label="Workspace navigation" className={mobile?'open':''}><div className="brand">PortfolioIQ</div><nav className="navList" aria-label="Workspace">{nav.map(([label,url,Icon],i)=><React.Fragment key={url}>{[0,3,6].includes(i)&&<h5>{i===0?'Workspace':i===3?'Analytics':'Data & tools'}</h5>}<Link to={url} onClick={()=>{setMobile(false);setNotice('')}} aria-current={label===page?'page':undefined} className={label===page?'active':''}><Icon size={17}/>{label}</Link></React.Fragment>)}</nav><div className="account"><div className="avatar">{(account.data?.username||'D').slice(0,1).toUpperCase()}</div><div><b>{account.data?.username||'Demo visitor'}</b><button onClick={async()=>{if(account.data?.signedIn){await api('session/logout','POST');setMobile(false);qc.clear();select(0);go('/overview')}else {setMobile(false);setModal(account.data?.enrollmentRequired?'security':'auth')}}}>{account.data?.signedIn?'Sign out':'Sign in / register'}</button></div></div></aside>
  {mobile&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMobile(false)}/>}
 <main id="workspace-content" tabIndex={-1}><header><button className="menu" aria-controls="workspace-navigation" aria-expanded={mobile} aria-label="Toggle navigation" onClick={()=>setMobile(!mobile)}><PanelLeft size={18}/></button><span>Workspace</span><ChevronRight size={13}/><b>{page}</b><select aria-label="Active portfolio" value={id||''} onChange={e=>{select(Number(e.target.value));setRange('ALL');if(detail)go('/portfolios/'+e.target.value)}}>{visiblePortfolios?.map(x=><option key={x.id} value={x.id}>{x.name} · {x.currency}</option>)}</select><button className="themeSwitch" aria-label="Toggle light and dark theme" onClick={()=>setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark')}><Sun size={17}/><Moon size={17}/></button></header><article key={path}>
 {offline && <div className="panel content" role="status">
   {locked ? 'Offline. Reconnect to verify your session and view private portfolios.' : 'Offline. Market updates are paused. Previously loaded values may be out of date.'}
 </div>}
 {locked&&!offline&&!account.isError&&<p role="status">Verifying session…</p>}
 {!offline && (account.isError||list.isError||full.isError) && <div className="panel content" role="alert">
   {locked ? 'Session verification failed. Private data is hidden.' : 'Workspace refresh failed. Previously loaded values may be out of date.'}
   {' '}<button onClick={refresh}>Retry connection</button>
 </div>}
 {alert>0&&alert!==reviewed&&<div role="status" className="panel content">
   A verification attempt failed or a recovery code was used. <Link to="/settings">Review account activity</Link>{' '}
   <button onClick={()=>{sessionStorage.setItem('reviewedAlert',String(alert));setReviewed(alert)}}>Dismiss</button>
 </div>}<Suspense fallback={<div className="panel content" role="status">Loading charts…</div>}><div className="pageHead"><div><h1>{title}</h1>{page!=='Overview'&&<p>{titles[page]}</p>}</div>{p&&<button className="primary" onClick={()=>page==='Holdings'?change():page==='Portfolios'?create():p.owner_id?confirmExport(root+'report'):window.location.assign('/api/'+root+'report')}>{page==='Holdings'||page==='Portfolios'?<Plus size={16}/>:<Download size={16}/>} {page==='Holdings'?'Add holding':page==='Portfolios'?'New portfolio':'Export report'}</button>}</div>
 {page==='Market data'&&<MarketWatch holdings={v?.holdings||[]}/>}
 {!offline&&!locked&&!account.isError&&!list.isError&&!full.isError&&(!p||!v)&&
   <div className="panel content" role="status">{list.isSuccess && !list.data.length ? 'No portfolios available.' : 'Loading portfolio…'}</div>}
 {p&&v&&<><div className="source"><span className="sourceTag">{v.freshness==='Historical fixture'?'Historical demo':v.freshness}</span><span>{v.source==='Teaching fixture'?'Sample prices':v.source} · As of {v.asOf||'unavailable'} · {p.currency}</span>{showPerformance&&since&&ranged.isPending&&<span role="status">Updating period…</span>}</div>
 {showPerformance&&since&&ranged.isError&&<div role="alert">Showing full history. <button onClick={()=>ranged.refetch()}>Retry selected period</button></div>}
 {page==='Overview'&&<><Metrics v={v} p={p}/><div className="split"><Performance v={v} bench={p.benchmark} range={ranged.data||!since?range:'ALL'} setRange={setRange}/><Allocation v={v} field="symbol"/></div><MarketWatch holdings={v.holdings}/><section className="panel"><div className="panelHead"><div><h2>Portfolio holdings</h2><p>{v.holdings.length} positions in {p.name}</p></div><Link to="/holdings">View holdings <ArrowUpRight size={14}/></Link></div><Table rows={v.holdings} currency={p.currency}/></section><Movers v={v}/>{detail&&<Transactions p={p}/>}{detail&&<section className="panel content"><h2>Portfolio activity</h2><History scope={account.data?.username||'demo'} path={root+'audit'}/></section>}</>}
 {page==='Portfolios'&&<section className="panel content"><h2>Your portfolios</h2>{visiblePortfolios?.map(x=><button className="portfolioRow" onClick={()=>selectPortfolio(x.id)} key={x.id}><Landmark/><b>{x.name}</b><span>{x.owner_id?'Private':'Read-only demo'} · {x.currency} · {x.benchmark} · {new Date(x.updated_at).toLocaleDateString()}</span><ChevronRight size={16}/></button>)}</section>}
 {page==='Holdings'&&<section className="panel"><div className="panelHead"><h2>Positions</h2><input placeholder="Search symbol or name" aria-label="Search holdings" value={filter} onChange={e=>setFilter(e.target.value)}/></div><Table rows={v.holdings.filter(h=>(h.symbol+h.name).toLowerCase().includes(filter.toLowerCase()))} currency={p.currency} edit={p.owner_id?h=>change(h):undefined}/></section>}
 {page==='Performance'&&<><Metrics v={v} p={p}/><select aria-label="Return series" value={period} onChange={e=>setPeriod(e.target.value)}><option value="performance">Cumulative price return</option><option value="daily">Daily return</option></select><Performance v={v} bench={p.benchmark} range={ranged.data||!since?range:'ALL'} setRange={setRange} mode={period}/><section className="panel content"><h2>Benchmark comparison</h2><p>Benchmark {pct(v.metrics.benchmarkReturn,true)} · Excess return {pct(v.metrics.excess,true)}</p><p>Applies today’s quantities to aligned historical closes, starting at the latest recorded acquisition date. Price returns exclude dividends, fees and external cash flows.</p></section></>}
 {page==='Risk analysis'&&<><section className="panel content"><h2>Risk measures</h2><p>{v.metrics.observations} aligned return observations · {v.series[0]?.day} – {v.series.at(-1)?.day}</p><div className="riskGrid">{Object.entries({Volatility:pct(v.metrics.volatility),'Max drawdown':pct(v.metrics.drawdown),'Top-five share':pct(v.topFive),Beta:v.metrics.beta?.toFixed(2)??'—',Correlation:v.metrics.correlation?.toFixed(2)??'—'}).map(([k,n])=><div key={k}><small>{k}</small><strong>{n}</strong></div>)}</div><p>Sample daily volatility annualized using 252 sessions. Beta and correlation require 20 aligned returns and nonzero benchmark variance.</p></section><Performance v={v} bench={p.benchmark} range={ranged.data||!since?range:'ALL'} setRange={setRange} mode="drawdown"/><section className="panel content"><h2>Hypothetical price shock</h2><label>Shock to all non-cash positions · {shock}%<input type="range" min="-50" max="50" value={shock} onChange={e=>setShock(+e.target.value)}/></label><p>Scenario change assuming constant FX: {money(v.total==null?null:v.holdings.reduce((n,h)=>n+(h.kind==='Cash'?0:h.value||0),0)*shock/100,p.currency)}</p></section></>}
 {page==='Allocation'&&<><select value={field} aria-label="Group allocation by" onChange={e=>{setField(e.target.value as typeof field);setDrill('')}}>{['sector','kind','geography','currency','symbol'].map(x=><option key={x}>{x}</option>)}</select><div className="split reversed"><Allocation v={v} field={field} drill={setDrill}/><section className="panel"><div className="panelHead"><h2>{drill||'All positions'}</h2>{drill&&<button onClick={()=>setDrill('')}>Clear</button>}</div><Table rows={v.holdings.filter(h=>!drill||h[field]===drill)} currency={p.currency}/></section></div></>}
 {page==='Imports'&&<Imports key={id} p={p} edit={create} updated={refresh}/>}
 {page==='Market data'&&<section className="panel content"><h2>Data coverage</h2>
 {market.isError&&<button onClick={()=>market.refetch()}>Coverage unavailable. Retry</button>}
 {market.isPending&&<p role="status">Checking coverage…</p>}
 {market.data&&<><p>Alpha Vantage · {market.data?.configured?'Configured':'API key required'} · End-of-day raw close</p><div className="tableScroll"><table><thead><tr>{['Symbol','Source','Status','Price date','Last successful refresh'].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{market.data?.instruments.map((x:any)=><tr key={x.symbol}><td>{x.symbol}</td><td>{x.source}</td><td>{x.status||x.source}</td><td>{x.as_of||'—'}</td><td>{x.succeeded_at||'—'}</td></tr>)}</tbody></table></div></>}</section>}
 {page==='Reports'&&<section className="panel content"><h2>Valuation snapshots</h2><p>Daily snapshots retain the portfolio, positions and calculation version. Save a copy of the current valuation for comparison.</p><button onClick={async()=>{if(!p.owner_id){create();return}try{await api(root+'snapshots','POST');refresh();setNotice('Snapshot saved.')}catch(e){setNotice((e as Error).message)}}}>Save snapshot</button>{notice&&<p>{notice}</p>}{snaps.isPending&&<p role="status">Loading snapshots…</p>}
 {snaps.isError&&<button onClick={()=>snaps.refetch()}>Retry snapshots</button>}
 {snaps.isSuccess&&!snaps.data.length&&<p>No snapshots saved yet.</p>}
 {snaps.data?.map(s=><p key={s.id}><button onClick={()=>confirmExport(root+'snapshots/'+s.id)}>Snapshot #{s.id}</button> · {s.as_of} · Method v{s.version}</p>)}</section>}
 {page==='Settings'&&account.data?.signedIn&&<SecuritySettings account={account.data} updated={refresh}/>}
 {page==='Settings'&&<section className="panel content"><h2>Workspace settings</h2><label>Appearance<select value={theme} onChange={e=>setTheme(e.target.value)}><option value="light">Light · Parchment &amp; Oxblood</option><option value="dark">Dark</option><option value="system">Match system</option></select></label><label className="check"><input type="checkbox" checked={motion} onChange={e=>setMotion(e.target.checked)}/>Reduce motion</label><h3>Portfolio configuration</h3><p>{p.name} · {p.currency} · {p.benchmark}</p><button onClick={()=>p.owner_id?setModal('settings'):create()}>Manage portfolio</button><h3>Market refresh</h3><p>End-of-day observations refresh automatically when the server has a provider key. Provider key {market.data?.configured?'configured':'unconfigured'}.</p><button onClick={()=>{refresh();setNotice('Workspace data reloaded.')}}>Reload workspace data</button>{notice&&<p>{notice}</p>}</section>}
 </>}</Suspense></article></main>{modal&&!locked&&<Dialog title={modal==='security'?'Secure your workspace':modal==='export'?'Confirm private export':modal==='auth'?'Your workspace':modal==='portfolio'?'New portfolio':modal==='settings'?'Portfolio settings':editing?'Edit holding':'Add holding'} close={()=>setModal('')}>{modal==='auth'?<Login done={pending=>{refresh();setModal(pending?'security':'portfolio')}}/>:modal==='security'&&account.data?<SecuritySettings account={account.data} updated={()=>{refresh();setModal('portfolio')}}/>:modal==='export'?<SubmitForm label="Confirm and export" submit={async f=>{await api('session/reauth','POST',Object.fromEntries(f));setModal('');window.location.assign('/api/'+exportPath)}}><ProofFields mfa={!!account.data?.mfaEnabled}/></SubmitForm>:modal==='portfolio'||modal==='settings'?<PortfolioForm p={modal==='settings'?p:undefined} done={selectPortfolio}/>:p&&<HoldingForm p={p} h={editing} done={()=>{setModal('');refresh()}}/>}</Dialog>}</div>
}
const client=new QueryClient({defaultOptions:{queries:{retry:1,staleTime:15000}}})
createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}><BrowserRouter><App/></BrowserRouter></QueryClientProvider>)


