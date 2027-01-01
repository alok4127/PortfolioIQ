import { afterEach, expect, it, vi } from 'vitest'
import { verifySession } from './api'

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('keeps verification pending until the transport recovers', async () => {
  vi.useFakeTimers()
  const interrupted = vi.fn()
  const request = vi.fn().mockRejectedValueOnce(new TypeError('offline'))
    .mockRejectedValueOnce(new TypeError('no route')).mockResolvedValue(Response.json({ signedIn: true }))
  vi.stubGlobal('fetch', request)
  const check = verifySession(new AbortController().signal, interrupted)
  await vi.advanceTimersByTimeAsync(1499)
  expect(interrupted).toHaveBeenCalledTimes(2)
  expect(request).toHaveBeenCalledTimes(2)
  await vi.advanceTimersByTimeAsync(1)
  await expect(check).resolves.toEqual({ signedIn: true })
})

it('does not retry a server rejection', async () => {
  const request = vi.fn().mockResolvedValue(Response.json({ message: 'Denied' }, { status: 403 }))
  vi.stubGlobal('fetch', request)
  await expect(verifySession(new AbortController().signal, vi.fn())).rejects.toThrow('Denied')
  expect(request).toHaveBeenCalledTimes(1)
})

it('does not replay a superseded session check', async () => {
  vi.useFakeTimers()
  const request = vi.fn().mockRejectedValue(new TypeError('offline'))
  vi.stubGlobal('fetch', request)
  const controller = new AbortController()
  const check = verifySession(controller.signal, () => controller.abort())
  const rejected = expect(check).rejects.toMatchObject({ name: 'AbortError' })
  await vi.advanceTimersByTimeAsync(500)
  await rejected
  expect(request).toHaveBeenCalledTimes(1)
})
