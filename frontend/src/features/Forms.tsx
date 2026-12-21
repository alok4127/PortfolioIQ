import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { verifyPasskey } from '../services/passkeys'
import { api } from '../services/api'
import type { Portfolio, Position } from '../types/model'
export function Dialog({
  title,
  close,
  children,
}: {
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
    <dialog
      ref={ref}
      aria-labelledby="dialog-title"
      onCancel={(event) => {
        event.preventDefault()
        close()
      }}
    >
      <div className="dialogHead">
        <h2 id="dialog-title">{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X size={18} />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function SubmitForm({
  children,
  submit,
  label,
}: {
  children: React.ReactNode
  submit: (data: FormData) => Promise<void>
  label: string
}) {
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      await submit(new FormData(e.currentTarget))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <form onSubmit={send}>
      {children}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button className="primary" disabled={busy}>
        {busy ? 'Working…' : label}
      </button>
    </form>
  )
}
export function Login({ done }: { done: (enrollmentRequired: boolean) => void }) {
  const [mode, set] = useState('login')
  return (
    <>
      <div className="seg tabs">
        {['register', 'login'].map((m) => (
          <button
            aria-pressed={m === mode}
            className={m === mode ? 'selected' : ''}
            key={m}
            onClick={() => set(m)}
          >
            {m === 'register' ? 'Create account' : 'Sign in'}
          </button>
        ))}
      </div>
      {mode === 'login' && (
        <SubmitForm
          label="Sign in with a passkey"
          submit={async () => {
            const result = await verifyPasskey('login')
            done(result.enrollmentRequired)
          }}
        >
          <small>Use your device screen lock or security key</small>
        </SubmitForm>
      )}
      <SubmitForm
        key={mode}
        label={mode === 'register' ? 'Create private workspace' : 'Sign in'}
        submit={async (f) => {
          const result = await api<{ enrollmentRequired: boolean }>(
            'session/' + mode,
            'POST',
            Object.fromEntries(f),
          )
          done(result.enrollmentRequired)
        }}
      >
        <label>
          Username
          <input
            name="username"
            autoComplete="username"
            pattern="[a-zA-Z0-9_.\-]{3,40}"
            required
            minLength={3}
            maxLength={40}
          />
          <small>3–40 letters, numbers, dots, underscores or hyphens</small>
        </label>
        <label>
          Password
          <input
            type="password"
            name="password"
            minLength={12}
            maxLength={128}
            required
            autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          />
          <small>At least 12 characters</small>
        </label>
        {mode === 'login' && (
          <label>
            Authenticator or recovery code (if enabled)
            <input name="code" autoComplete="one-time-code" maxLength={32} />
          </label>
        )}
      </SubmitForm>
    </>
  )
}
export function PortfolioForm({ p, done }: { p?: Portfolio; done: (id: number) => void }) {
  const [bench, setBench] = useState(p?.benchmark || 'IQ100')
  return (
    <SubmitForm
      label={p ? 'Save settings' : 'Create portfolio'}
      submit={async (f) => {
        const body = {
          name: f.get('name'),
          currency: f.get('currency'),
          benchmark: bench,
          sample: f.has('sample'),
        }
        const res = await api(p ? 'portfolios/' + p.id : 'portfolios', p ? 'PATCH' : 'POST', body)
        done(res.id)
      }}
    >
      <label>
        Portfolio name
        <input
          autoFocus
          name="name"
          defaultValue={p?.name}
          placeholder="My research portfolio"
          maxLength={80}
          required
        />
      </label>
      <label>
        Benchmark and data source
        <select value={bench} onChange={(e) => setBench(e.target.value)}>
          <option value="IQ100">IQ Composite · teaching fixture</option>
          <option value="SPY">SPY · Alpha Vantage</option>
        </select>
      </label>
      <label>
        Base currency
        <select key={bench} name="currency" defaultValue={bench === 'SPY' ? 'USD' : p?.currency || 'USD'}>
          <option>USD</option>
          {bench === 'IQ100' && <option>INR</option>}
        </select>
      </label>
      {!p && bench === 'IQ100' && (
        <label className="check">
          <input type="checkbox" name="sample" />
          Start with the demo holdings
        </label>
      )}
    </SubmitForm>
  )
}
export function HoldingForm({ p, h, done }: { p: Portfolio; h?: Position; done: () => void }) {
  const cat = useQuery({ queryKey: ['catalog'], queryFn: () => api<any[]>('instruments/search') })
  const [confirm, setConfirm] = useState(false),
    [error, setError] = useState('')
  if (cat.isError) return <button onClick={() => cat.refetch()}>Retry instrument list</button>
  if (!cat.data) return <p role="status">Loading instruments…</p>
  return (
    <>
      <SubmitForm
        label={h ? 'Save changes' : 'Add holding'}
        submit={async (f) => {
          await api(
            h ? 'holdings/' + h.id : 'portfolios/' + p.id + '/holdings',
            h ? 'PATCH' : 'POST',
            Object.fromEntries(f),
          )
          done()
        }}
      >
        <label>
          Instrument
          <select name="symbol" defaultValue={h?.symbol} required>
            {cat.data
              ?.filter((x) =>
                x.kind === 'Cash'
                  ? p.benchmark === 'IQ100' || x.currency === 'USD'
                  : !['FX', 'Index'].includes(x.kind) &&
                    (p.benchmark === 'IQ100') === (x.source === 'Teaching fixture'),
              )
              .map((x) => (
                <option key={x.symbol} value={x.symbol}>
                  {x.symbol} · {x.name}
                </option>
              ))}
          </select>
        </label>
        <label>
          Quantity
          <input
            name="quantity"
            required
            type="number"
            min="0.000001"
            step="0.000001"
            defaultValue={h?.quantity}
          />
        </label>
        <label>
          Average cost per unit (local currency)
          <input name="average_cost" type="number" step="0.000001" min="0" defaultValue={h?.cost ?? ''} />
        </label>
        <label>
          Acquisition date
          <input type="date" name="trade_date" defaultValue={h?.tradeDate || ''} />
        </label>
      </SubmitForm>
      {h && (
        <button
          className="danger"
          onClick={async () => {
            if (!confirm) {
              setConfirm(true)
              return
            }
            try {
              await api('holdings/' + h.id, 'DELETE')
              done()
            } catch (e) {
              setError((e as Error).message)
            }
          }}
        >
          {confirm ? 'Confirm removal' : 'Remove holding'}
        </button>
      )}
      {error && <p className="error">{error}</p>}
    </>
  )
}
