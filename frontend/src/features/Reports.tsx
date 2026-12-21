import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '../services/api'
import { Valuation } from '../components/Book'
import { type Portfolio, type View } from '../types/model'
import { Method, Table } from '../components/Analytics'

type Snapshot = { id: number; as_of: string; version: string; created_at: string }
export function Reports({
  p,
  v,
  confirmExport,
  create,
}: {
  p: Portfolio
  v: View
  confirmExport: (path: string) => void
  create: () => void
}) {
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const root = 'portfolios/' + p.id + '/'
  const snaps = useQuery({
    queryKey: ['snapshots', p.id],
    queryFn: () => api<Snapshot[]>(root + 'snapshots'),
  })
  async function save() {
    setBusy(true)
    try {
      await api(root + 'snapshots', 'POST')
      await snaps.refetch()
      setNotice('Snapshot saved. Identical valuations are stored once.')
    } catch (e) {
      setNotice((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="folio reports">
        <section className="marginNote">
          <h2 className="rubric">Current valuation · CSV</h2>
          <Valuation v={v} p={p} />
          <p>
            The CSV includes position prices and dates, values in {p.currency} and unrealized P&amp;L. Missing
            amounts are blank.
          </p>
        </section>
        <section className="panel content">
          <div className="rubric">Archive · JSON</div>
          <h2>Valuation snapshots</h2>
          <p>
            Snapshots preserve the positions, valuation and calculation version in JSON. Private downloads
            require identity confirmation.
          </p>
          {p.owner_id ? (
            <>
              <button disabled={busy || v.total == null} onClick={save}>
                {busy ? 'Saving…' : 'Save snapshot'}
              </button>
              {v.total == null && <p>A complete valuation is required to save.</p>}
            </>
          ) : (
            <button onClick={create}>Create a private portfolio to save snapshots</button>
          )}
          {notice && <p role="status">{notice}</p>}
          {snaps.isPending && <p role="status">Loading snapshots…</p>}
          {snaps.isError && <button onClick={() => snaps.refetch()}>Retry snapshots</button>}
          {snaps.isSuccess && !snaps.data.length && <p>No snapshots saved yet.</p>}
          {snaps.data?.map((s) => (
            <p className="archiveLine" key={s.id}>
              <button onClick={() => confirmExport(root + 'snapshots/' + s.id)}>
                Download snapshot #{s.id}
              </button>{' '}
              · {s.as_of} · Method v{s.version} · saved {new Date(s.created_at).toLocaleString()}
            </p>
          ))}
        </section>
      </div>
      <div className="exportPreview">
        <details>
          <summary>Inspect positions before export</summary>
          <Table rows={v.holdings} currency={p.currency} />
        </details>
      </div>
      <Method />
    </>
  )
}

export async function downloadReport(path: string) {
  const response = await fetch('/api/' + path, { cache: 'no-store' })
  const snapshot = path.includes('snapshots/')
  if (
    !response.ok ||
    !response.headers.get('Content-Type')?.includes(snapshot ? 'application/json' : 'text/csv')
  )
    throw Error('Export unavailable. Check your session and try again.')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(await response.blob())
  a.download = snapshot
    ? 'portfolioiq-snapshot-' + path.split('/').at(-1) + '.json'
    : 'portfolioiq-report.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 30000)
}
