import {useEffect,useRef,useState,type FormEvent} from 'react'
import {useQuery} from '@tanstack/react-query'
import {Upload,FileSpreadsheet,X} from 'lucide-react'
import {verifyPasskey} from '../services/passkeys'
import {api} from '../services/api'
import type {Portfolio,Position} from '../types/model'
export function Dialog({title, close, children}: {
  title: string
  close: () => void
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog ref={ref} aria-labelledby="dialog-title" onCancel={event => {
      event.preventDefault()
      close()
    }}>
      <div className="dialogHead">
        <h2 id="dialog-title">{title}</h2>
        <button aria-label="Close" onClick={close}><X size={18}/></button>
      </div>
      {children}
    </dialog>
  )
}
export function SubmitForm({children,submit,label}:{children:React.ReactNode,submit:(data:FormData)=>Promise<void>,label:string}){const [error,setError]=useState(''),[busy,setBusy]=useState(false);async function send(e:FormEvent<HTMLFormElement>){e.preventDefault();setBusy(true);setError('');try{await submit(new FormData(e.currentTarget))}catch(e){setError((e as Error).message)}finally{setBusy(false)}}return <form onSubmit={send}>{children}{error&&<p className="error" role="alert">{error}</p>}<button className="primary" disabled={busy}>{busy?'Working…':label}</button></form>}
export function Login({done}:{done:(enrollmentRequired:boolean)=>void}){const [mode,set]=useState('register');return <><div className="seg tabs">{['register','login'].map(m=><button className={m===mode?'selected':''} key={m} onClick={()=>set(m)}>{m==='register'?'Create account':'Sign in'}</button>)}</div>
 {mode==='login'&&<SubmitForm label="Sign in with a passkey" submit={async()=>{const result=await verifyPasskey('login');done(result.enrollmentRequired)}}><small>Use your device screen lock or security key</small></SubmitForm>}
 <SubmitForm label={mode==='register'?'Create private workspace':'Sign in'} submit={async f=>{const result=await api<{enrollmentRequired:boolean}>('session/'+mode,'POST',Object.fromEntries(f));done(result.enrollmentRequired)}}><label>Username<input name="username" autoComplete="username" pattern="[a-zA-Z0-9_.\-]{3,40}" required minLength={3} maxLength={40}/></label><label>Password<input type="password" name="password" minLength={12} maxLength={128} required autoComplete={mode==='register'?'new-password':'current-password'}/><small>At least 12 characters</small></label>{mode==='login'&&<label>Authenticator or recovery code (if enabled)<input name="code" autoComplete="one-time-code" maxLength={32}/></label>}</SubmitForm></>}
export function PortfolioForm({p,done}:{p?:Portfolio,done:(id:number)=>void}){const [bench,setBench]=useState(p?.benchmark||'IQ100');return <SubmitForm label={p?'Save settings':'Create portfolio'} submit={async f=>{const body={name:f.get('name'),currency:f.get('currency'),benchmark:bench,sample:f.has('sample')};const res=await api(p?'portfolios/'+p.id:'portfolios',p?'PATCH':'POST',body);done(res.id)}}><label>Portfolio name<input autoFocus name="name" defaultValue={p?.name} placeholder="My research portfolio" maxLength={80} required/></label><label>Benchmark and data source<select value={bench} onChange={e=>setBench(e.target.value)}><option value="IQ100">IQ Composite · teaching fixture</option><option value="SPY">SPY · Alpha Vantage</option></select></label><label>Base currency<select key={bench} name="currency" defaultValue={bench==='SPY'?'USD':p?.currency||'USD'}><option>USD</option>{bench==='IQ100'&&<option>INR</option>}</select></label>{!p&&bench==='IQ100'&&<label className="check"><input type="checkbox" name="sample"/>Start with the demo holdings</label>}</SubmitForm>}
export function HoldingForm({p,h,done}:{p:Portfolio,h?:Position,done:()=>void}){const cat=useQuery({queryKey:['catalog'],queryFn:()=>api<any[]>('instruments/search')})
 const [confirm,setConfirm]=useState(false),[error,setError]=useState('')
 return <><SubmitForm label={h?'Save changes':'Add holding'} submit={async f=>{await api(h?'holdings/'+h.id:'portfolios/'+p.id+'/holdings',h?'PATCH':'POST',Object.fromEntries(f));done()}}><label>Instrument<select name="symbol" defaultValue={h?.symbol} required>{cat.data?.filter(x=>x.kind==='Cash'?(p.benchmark==='IQ100'||x.currency==='USD'):!['FX','Index'].includes(x.kind)&&((p.benchmark==='IQ100')===(x.source==='Teaching fixture'))).map(x=><option key={x.symbol} value={x.symbol}>{x.symbol} · {x.name}</option>)}</select></label><label>Quantity<input name="quantity" required type="number" min="0.000001" step="0.000001" defaultValue={h?.quantity}/></label><label>Average cost per unit (local currency)<input name="average_cost" type="number" step="0.000001" min="0" defaultValue={h?.cost??''}/></label><label>Acquisition date<input type="date" name="trade_date" defaultValue={h?.tradeDate||''}/></label></SubmitForm>{h&&<button className="danger" onClick={async()=>{if(!confirm){setConfirm(true);return}try{await api('holdings/'+h.id,'DELETE');done()}catch(e){setError((e as Error).message)}}}>{confirm?'Confirm removal':'Remove holding'}</button>}{error&&<p className="error">{error}</p>}</>}
export function Imports({p,edit,updated}:{p:Portfolio,edit:()=>void,updated:()=>void}){
 const [csv,setCsv]=useState(''),[file,setFile]=useState(''),[headers,setHeaders]=useState<string[]>([]),[mapping,setMapping]=useState<Record<string,string>>({}),[result,setResult]=useState<any>(),[msg,setMsg]=useState(''),[busy,setBusy]=useState(false)
 const history=useQuery({queryKey:['imports',p.id],queryFn:()=>api<any[]>('portfolios/'+p.id+'/imports')})
 async function run(commit:boolean){setBusy(true);setMsg('');try{const r=await api('portfolios/'+p.id+'/imports','POST',{csv,mapping,commit});setResult(r);if(r.committed){setMsg('Import complete. All rows were saved.');updated()}if(r.duplicate)setMsg('This file and mapping have already been imported.')}catch(e){setMsg((e as Error).message)}finally{setBusy(false)}}
 return <><section className="panel content"><h2>Import holdings</h2><p>Upload a UTF-8 CSV, map the columns, and review every row before saving.</p><a href="/sample-holdings.csv" download>Download sample CSV</a>{p.owner_id===null?<div className="empty"><button className="primary" onClick={edit}>Open a private portfolio</button></div>:<><label className="upload"><Upload/>{file||'Choose CSV file'}<small>Up to 256 KiB · 1,000 rows</small><input type="file" accept=".csv,text/csv" onChange={async e=>{const f=e.target.files?.[0];if(!f)return;setResult(null);setMsg('');setCsv('');setFile(f.name);try{if(f.size>262144)throw Error('File exceeds 256 KiB');const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());const head=(text.match(/^(?:"[^"]*(?:""[^"]*)*"|[^,\r\n]*)(?:,(?:"[^"]*(?:""[^"]*)*"|[^,\r\n]*))*/)||[''])[0];const labels=(head.match(/("(?:[^"]|"")*"|[^,]+|(?<=,)(?=,))/g)||[]).map(x=>x.trim().replace(/^"|"$/g,'').replaceAll('""','"'));setHeaders(labels);setMapping(Object.fromEntries(['symbol','quantity','average_cost','trade_date'].map(k=>[k,labels.find(x=>x.toLowerCase()===k)||''])));setCsv(text)}catch(err){setMsg((err as Error).message)}}}/></label>{csv&&<><div className="fields">{Object.keys(mapping).map(k=><label key={k}>{k.replace('_',' ')}<select value={mapping[k]} onChange={e=>{setMapping({...mapping,[k]:e.target.value});setResult(null)}}><option value="">Choose column</option>{headers.map((c,i)=><option key={i}>{c}</option>)}</select></label>)}</div><button disabled={busy} onClick={()=>run(false)}>Preview rows</button></>}{result&&<div className="preview">{result.preview.map((h:any)=><p key={h.symbol}>{h.symbol} · {h.quantity} units · cost {h.cost??'unavailable'}</p>)}{result.errors.map((e:any)=><p className="error" key={e.row}>Row {e.row} · {e.message}</p>)}{!result.duplicate&&!result.committed&&!result.errors.length&&<button className="primary" disabled={busy} onClick={()=>run(true)}>Commit {result.preview.length} holdings</button>}</div>}</>}{msg&&<p role="status">{msg}</p>}</section><section className="panel content"><h2>Import history</h2>{history.data?.length?history.data.map(j=><p key={j.id}><FileSpreadsheet size={15}/> Import #{j.id} · {j.row_count} rows · {new Date(j.created_at).toLocaleString()}</p>):<p>No committed imports.</p>}</section></>
}