import {api} from './api'

export async function verifyPasskey(operation:'register'|'login') {
  if (!window.isSecureContext || !window.PublicKeyCredential ||
      !PublicKeyCredential.parseCreationOptionsFromJSON || !PublicKeyCredential.parseRequestOptionsFromJSON)
    throw Error('Use a current passkey-capable browser on the HTTPS site or localhost.')
  const path = 'session/passkeys/'+operation
  const options = await api(path+'/options','POST')
  let credential: Credential | null
  try {
    credential = operation === 'register'
      ? await navigator.credentials.create({publicKey:PublicKeyCredential.parseCreationOptionsFromJSON(options)})
      : await navigator.credentials.get({publicKey:PublicKeyCredential.parseRequestOptionsFromJSON(options)})
  } catch {
    throw Error('Passkey request cancelled or unavailable. You can still use your password.')
  }
  if (!(credential instanceof PublicKeyCredential)) throw Error('No passkey selected.')
  return api(path+'/finish','POST',credential.toJSON())
}
