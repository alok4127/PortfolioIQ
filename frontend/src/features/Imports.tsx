import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Upload, FileSpreadsheet } from 'lucide-react'
import { api } from '../services/api'
import type { Portfolio } from '../types/model'
import { csvHeaders } from '../services/csv'
export function Imports({ p, edit, updated }: { p: Portfolio; edit: () => void; updated: () => void }) {
  const [csv, setCsv] = useState(''),
    [file, setFile] = useState(''),
    [headers, setHeaders] = useState<string[]>([]),
    [mapping, setMapping] = useState<Record<string, string>>({}),
    [result, setResult] = useState<any>(),
    [msg, setMsg] = useState(''),
    [busy, setBusy] = useState(false)
  const history = useQuery({
    queryKey: ['imports', p.id],
    queryFn: () => api<any[]>('portfolios/' + p.id + '/imports'),
  })
  const columns = Object.values(mapping).filter(Boolean)
  const problem =
    !mapping.symbol || !mapping.quantity
      ? 'Choose both symbol and quantity.'
      : new Set(columns).size !== columns.length
        ? 'Use a different column for each field.'
        : ''
  async function run(commit: boolean) {
    setBusy(true)
    setMsg('')
    if (!commit) setResult(null)
    try {
      const r = await api('portfolios/' + p.id + '/imports', 'POST', { csv, mapping, commit })
      setResult(r)
      if (r.committed) {
        setMsg('Import complete. All rows were saved.')
        updated()
      }
      if (r.duplicate) setMsg('This file and mapping have already been imported.')
    } catch (e) {
      setMsg((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const stage =
    result?.committed || result?.duplicate
      ? 4
      : result && !result.errors.length
        ? 3
        : result
          ? 2
          : csv
            ? 1
            : 0
  return (
    <div className="folio intake">
      <section className="marginNote">
        <h2>Import progress</h2>
        <ol className="stages">
          {['Choose file', 'Map columns', 'Review rows', 'Commit holdings'].map((label, i) => (
            <li
              key={label}
              aria-current={stage === i ? 'step' : undefined}
              className={i < stage ? 'passed' : ''}
            >
              {i === stage && <span className="stage-now">Current</span>}
              {label}
            </li>
          ))}
        </ol>
        <p>Use a UTF-8 CSV with up to 1,000 rows and a maximum size of 256 KiB.</p>
        <a href="/sample-holdings.csv" download>
          Download teaching portfolio CSV
        </a>
      </section>
      <section className="panel content">
        <h2>Import holdings</h2>
        <p>
          Map symbol and quantity, then review every row before saving. Cost per unit and acquisition date
          (YYYY-MM-DD) are optional.
        </p>
        {p.owner_id === null ? (
          <div className="empty">
            <button className="primary" onClick={edit}>
              Open a private portfolio
            </button>
          </div>
        ) : (
          <>
            <label className="upload">
              <Upload />
              {file || 'Holdings file'}

              <input
                disabled={busy}
                type="file"
                accept=".csv,text/csv"
                onChange={async (e) => {
                  const f = e.target.files?.[0]
                  if (!f) return
                  setResult(null)
                  setMsg('')
                  setCsv('')
                  setFile(f.name)
                  setBusy(true)
                  try {
                    if (f.size > 262144) throw Error('File exceeds 256 KiB')
                    const text = new TextDecoder('utf-8', { fatal: true }).decode(await f.arrayBuffer())
                    const labels = csvHeaders(text)
                    setHeaders(labels)
                    setMapping(
                      Object.fromEntries(
                        ['symbol', 'quantity', 'average_cost', 'trade_date'].map((k) => [
                          k,
                          labels.find((x) => x.toLowerCase() === k) || '',
                        ]),
                      ),
                    )
                    setCsv(text)
                  } catch (err) {
                    setMsg((err as Error).message)
                  } finally {
                    setBusy(false)
                  }
                }}
              />
            </label>
            {csv && (
              <>
                <div className="fields">
                  {Object.keys(mapping).map((k) => (
                    <label key={k}>
                      {k.replace('_', ' ')}
                      <select
                        disabled={busy}
                        value={mapping[k]}
                        onChange={(e) => {
                          setMsg('')
                          setMapping({ ...mapping, [k]: e.target.value })
                          setResult(null)
                        }}
                      >
                        <option value="">Choose column</option>
                        {headers.map((c, i) => (
                          <option key={i}>{c}</option>
                        ))}
                      </select>
                    </label>
                  ))}
                </div>
                {problem && <p role="status">{problem}</p>}
                <button disabled={busy || !!problem} onClick={() => run(false)}>
                  Preview rows
                </button>
              </>
            )}
            {result && (
              <div className="preview" tabIndex={0} role="region" aria-label="Import preview">
                <p role="status">
                  {result.preview.length} valid, {result.errors.length} errors
                </p>
                {result.preview.map((h: any) => (
                  <p key={h.symbol}>
                    {h.symbol}, {h.quantity} units, cost {h.cost ?? 'unavailable'}, acquired{' '}
                    {h.date || 'not supplied'}
                  </p>
                ))}
                {result.errors.map((e: any) => (
                  <p className="error" key={e.row}>
                    Row {e.row}, {e.message}
                  </p>
                ))}
                {!result.duplicate && !result.committed && !result.errors.length && (
                  <button className="primary" disabled={busy} onClick={() => run(true)}>
                    Commit {result.preview.length} holdings
                  </button>
                )}
              </div>
            )}
          </>
        )}
        {msg && <p role="status">{msg}</p>}
      </section>
      <section className="panel content importLog">
        <h2>Import history</h2>
        {history.isError ? (
          <button onClick={() => history.refetch()}>Retry import history</button>
        ) : history.isPending ? (
          <p>Loading history…</p>
        ) : history.data?.length ? (
          history.data.map((j) => (
            <p key={j.id}>
              <FileSpreadsheet size={15} /> Import #{j.id}, {j.row_count} rows {' '}
              {new Date(j.created_at).toLocaleString()}
            </p>
          ))
        ) : (
          <p>No committed imports.</p>
        )}
      </section>
    </div>
  )
}
