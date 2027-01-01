export async function api<T = any>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
    signal,
    headers: { 'Content-Type': 'application/json', 'X-PortfolioIQ': '1' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    if (
      (!path.startsWith('session') || path === 'session/touch') &&
      [401, 403, 404].includes(response.status)
    ) {
      window.dispatchEvent(new Event('portfolio-session-check'))
    }
    const error = await response.json().catch(() => ({}))
    throw Error(error.message || error.error || 'Request failed')
  }
  return response.json()
}

// A reconnect can precede both a working route and tab focus. Keep this
// bounded transport retry independent of the query manager's focus gate.
export async function verifySession<T>(signal: AbortSignal, onInterrupted: () => void): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted()
    try {
      return await api<T>('session', 'GET', undefined, signal)
    } catch (error) {
      if (signal.aborted || !(error instanceof TypeError) || attempt >= 2) throw error
      onInterrupted()
      await new Promise<void>((resolve) => setTimeout(resolve, 500 * 2 ** attempt))
    }
  }
}
