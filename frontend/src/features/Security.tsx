import {useState} from 'react'
import {History} from './History'
import {verifyPasskey} from '../services/passkeys'
import {useQueryClient,useQuery} from '@tanstack/react-query'
import {api} from '../services/api'
import {SubmitForm} from './Forms'

export type Account = {
  signedIn: boolean
  username: string
  mfaEnabled: boolean
  mfaConfigured: boolean
  enrollmentRequired: boolean
  recoverySignIn: boolean
  securityAlert: number
}


export function SecuritySettings({account, updated}: {account: Account, updated: () => void}) {
  const [secret, setSecret] = useState('')
  const [codes, setCodes] = useState<string[]>([])
  const [notice, setNotice] = useState('')
  const [target, setTarget] = useState('')
  const devices = useQuery({
    queryKey: ['devices', account.username],
    queryFn: () => api<{id:string,label:string,last:number,current:boolean}[]>('session/devices'),
    enabled: account.signedIn,
    refetchInterval: 30000,
  })
  const client=useQueryClient()
  const keys=useQuery({
    queryKey:['passkeys',account.username],
    queryFn:()=>api<{id:string,created_at:string}[]>('session/passkeys'),
    enabled:account.signedIn
  })
  const [remove,setRemove]=useState('')
  function changed(){
    client.invalidateQueries({queryKey:['history']})
    if(account.signedIn){keys.refetch();devices.refetch()}
  }
  const canEnroll = account.mfaConfigured && (!account.mfaEnabled || account.recoverySignIn)
  return <section className="panel content securitySettings">
    <h2>Account security</h2><p>Account · <strong>{account.username}</strong></p>
    <p>{account.enrollmentRequired ? 'An authenticator is required to access this workspace.' :
      account.mfaEnabled ? 'Authenticator verification is enabled.' : 'Protect your workspace with an authenticator app.'}</p>
    {!account.mfaConfigured && <p>Authenticator setup is unavailable until the server encryption key is configured.</p>}
    {!!codes.length ? <div className="recoveryCodes">
      <h3>Save your recovery codes now</h3>
      <p>Each code can be used once to sign in if you lose your authenticator. Store them privately.</p>
      <ul>{codes.map(code => <li key={code}><code>{code}</code></li>)}</ul>
      <button onClick={() => {setCodes([]); updated()}}>I saved my codes</button>
    </div> : canEnroll && (
      secret ? <>
        <p>In your authenticator app, add a time-based account named PortfolioIQ and enter this setup key:</p>
        <code className="setupKey">{secret}</code>
        <SubmitForm label="Verify and enable" submit={async form => {
          const result = await api<{recoveryCodes:string[]}>('session/mfa/confirm','POST',Object.fromEntries(form))
          setSecret('')
          setCodes(result.recoveryCodes)
          changed()
        }}>
          <label>Six-digit authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>
        </SubmitForm>
      </> : <SubmitForm label={account.recoverySignIn ? 'Replace authenticator' : 'Set up authenticator'} submit={async form => {
        const result = await api<{secret:string}>('session/mfa/setup','POST',Object.fromEntries(form))
        setSecret(result.secret)
      }}>
        <label>Confirm password<input name="password" type="password" autoComplete="current-password" required minLength={12} maxLength={128}/></label>
      </SubmitForm>
    )}
    {account.signedIn && <>
      <h3>Passkeys</h3>
      <p>Sign in with your device lock. Keep your password and authenticator for sensitive actions.</p>
      {keys.isError&&<button onClick={()=>keys.refetch()}>Retry passkeys</button>}
      <label>Action<select value={remove} onChange={e=>setRemove(e.target.value)}>
        <option value="">Add a passkey</option>
        {keys.data?.map((key,i)=><option key={key.id} value={key.id}>Remove passkey {i+1} - {new Date(key.created_at).toLocaleString()}</option>)}
      </select></label>
      <SubmitForm label={remove?'Remove passkey and revoke other sessions':'Add passkey'} submit={async form=>{
        await api('session/reauth','POST',Object.fromEntries(form))
        if(remove)await api('session/passkeys/remove','POST',{id:remove})
        else await verifyPasskey('register')
        setNotice(remove?'Passkey removed and other sessions revoked.':'Passkey added.')
        setRemove('')
        changed()
      }}><ProofFields mfa={account.mfaEnabled}/></SubmitForm>
      <h3>Sessions</h3>
      <p>Sessions expire after 15 minutes of inactivity or eight hours. Confirm your identity to revoke other sessions.</p>
      {devices.isError && <button onClick={()=>devices.refetch()}>Retry device list</button>}
      <ul className="securityEvents">{devices.data?.map(device =>
        <li key={device.id}><span>{device.label}{device.current ? ' (this session)' : ''}</span>
          <small>{new Date(device.last).toLocaleString()}</small></li>)}</ul>
      <label>Sign out<select value={target} onChange={e=>setTarget(e.target.value)}>
        <option value="">All other sessions</option>
        {devices.data?.filter(d=>!d.current).map(d=><option key={d.id} value={d.id}>{d.label} · {new Date(d.last).toLocaleString()}</option>)}
      </select></label>
      <SubmitForm label={target ? 'Sign out selected device' : 'Revoke other sessions'} submit={async form => {
        await api('session/reauth','POST',Object.fromEntries(form))
        await api(target ? 'session/devices/'+target+'/revoke' : 'session/revoke','POST')
        setNotice(target ? 'Device signed out.' : 'Other sessions revoked.')
        setTarget('')
        changed()
      }}><ProofFields mfa={account.mfaEnabled}/></SubmitForm>
      {notice && <p role="status">{notice}</p>}
      <h3>Recent account activity</h3>
      <History scope={account.username} path="session/activity"/>
    </>}
  </section>
}

export function ProofFields({mfa}: {mfa: boolean}) {
  return <>
    <label>Password<input name="password" type="password" autoComplete="current-password" minLength={12} maxLength={128} required/></label>
    {mfa && <label>Authenticator code<input name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" required/></label>}
  </>
}
