import { describe, expect, it, vi } from 'vitest'
import { createHash } from 'node:crypto'
import {
  REQUEST_TIMEOUT_MS,
  SubsonicApiError,
  SubsonicClient,
  authParams,
  normalizeServerUrl
} from './client'

const creds = { serverUrl: 'music.example.com/', username: 'alice', password: 'sesame' }

function mockFetch(body: unknown, status = 200) {
  return vi.fn(
    async () => new Response(JSON.stringify(body), { status })
  ) as unknown as typeof fetch
}

describe('authParams', () => {
  it('builds a salted md5 token', () => {
    const p = authParams('alice', 'sesame', 'abc')
    expect(p.get('t')).toBe(createHash('md5').update('sesameabc').digest('hex'))
    expect(p.get('s')).toBe('abc')
    expect(p.get('u')).toBe('alice')
    expect(p.get('f')).toBe('json')
    expect(p.has('p')).toBe(false)
  })
})

describe('normalizeServerUrl', () => {
  it('adds https and strips trailing slashes', () =>
    expect(normalizeServerUrl('music.example.com//')).toBe('https://music.example.com'))
  it('keeps http', () =>
    expect(normalizeServerUrl('http://10.0.0.2:4533')).toBe('http://10.0.0.2:4533'))
})

describe('SubsonicClient', () => {
  it('fails with a clear message when the server never answers', async () => {
    vi.useFakeTimers()
    try {
      // A fetch that only settles when its signal aborts, like a stalled server.
      const f = vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise<Response>((_, reject) =>
            init?.signal?.addEventListener('abort', () => reject(init.signal?.reason as Error))
          )
      )
      const c = new SubsonicClient(creds, f as unknown as typeof fetch)
      const p = c.getPlaylists()
      const check = expect(p).rejects.toThrow(/Couldn't reach Navidrome/)
      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 10)
      await check
    } finally {
      vi.useRealTimers()
    }
  })

  it('unwraps successful responses', async () => {
    const f = mockFetch({
      'subsonic-response': {
        status: 'ok',
        version: '1.16.1',
        genres: { genre: [{ value: 'Rock' }] }
      }
    })
    const c = new SubsonicClient(creds, f)
    expect(await c.getGenres()).toEqual([{ value: 'Rock' }])
    const url = new URL((f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0] as string)
    expect(url.origin + url.pathname).toBe('https://music.example.com/rest/getGenres')
  })

  it('throws SubsonicApiError on failed status', async () => {
    const f = mockFetch({
      'subsonic-response': {
        status: 'failed',
        version: '1.16.1',
        error: { code: 40, message: 'Wrong username or password' }
      }
    })
    const c = new SubsonicClient(creds, f)
    await expect(c.ping()).rejects.toMatchObject({
      code: 40,
      message: 'Wrong username or password'
    })
    await expect(c.ping()).rejects.toBeInstanceOf(SubsonicApiError)
  })

  it('throws on HTTP errors', async () => {
    const c = new SubsonicClient(creds, mockFetch({}, 502))
    await expect(c.ping()).rejects.toMatchObject({ code: 502 })
  })

  it('repeats array params', () => {
    const c = new SubsonicClient(creds, mockFetch({}))
    const url = new URL(c.buildUrl('createPlaylist', { name: 'x', songId: ['1', '2'] }))
    expect(url.searchParams.getAll('songId')).toEqual(['1', '2'])
  })

  it('clamps ratings', async () => {
    const f = mockFetch({ 'subsonic-response': { status: 'ok', version: '1.16.1' } })
    await new SubsonicClient(creds, f).setRating('s1', 9)
    const url = new URL((f as unknown as ReturnType<typeof vi.fn>).mock.calls[0]![0] as string)
    expect(url.searchParams.get('rating')).toBe('5')
  })
})
