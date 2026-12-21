export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const response = await fetch('/api/' + path, {
    method,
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
