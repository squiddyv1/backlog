import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { estimate, findLength } from './length'

interface Fixture {
  steamName?: string
  appid?: number
  spy?: unknown
  failSpy?: boolean
  failFirstSpy?: boolean
}

const HADES = 1145360
const CELESTE = 504230

function stubFetch(fixture: Fixture = {}) {
  const calls: URL[] = []
  let spyCount = 0
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof URL ? input : new URL(typeof input === 'string' ? input : input.url, 'https://example.test')
    calls.push(url)
    if (init?.signal?.aborted) throw new DOMException('Aborted', 'AbortError')
    if (url.hostname === 'store.steampowered.com') {
      const term = url.searchParams.get('term') ?? ''
      return json({ items: [{ id: term === 'Celeste' ? CELESTE : HADES, name: term }] })
    }
    if (url.hostname === 'api.steampowered.com') {
      const inputJson = JSON.parse(url.searchParams.get('input_json') ?? '{}') as { ids?: { appid?: number }[] }
      const appid = inputJson.ids?.[0]?.appid ?? HADES
      const name = fixture.steamName ?? (appid === CELESTE ? 'Celeste' : 'Hades')
      return json({
        response: {
          store_items: [{
            id: appid,
            appid,
            type: 0,
            name,
            assets: {
              asset_url_format: 'steam/apps/1/${FILENAME}?t=1',
              library_hero_2x: 'hero.jpg',
            },
          }],
        },
      })
    }
    if (url.hostname === 'steamspy.com') {
      spyCount += 1
      if (fixture.failSpy || (fixture.failFirstSpy && spyCount === 1)) return new Response('nope', { status: 500 })
      return json(fixture.spy ?? { average_forever: 2032, median_forever: 1038 })
    }
    throw new Error(`Unexpected fetch ${url.href}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  return calls
}

function json(value: unknown): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const spyCalls = (calls: URL[]): URL[] => calls.filter((url) => url.hostname === 'steamspy.com')

let clock = new Date(2026, 0, 1).getTime()

describe('estimate', () => {
  it('takes the geometric mean of the average and median and rounds it', () => {
    expect(estimate(2032, 1038)).toBe(1452)
    expect(estimate(100, 100)).toBe(100)
    expect(estimate(1, 4)).toBe(2)
  })

  it.each([
    [0, 100],
    [100, 0],
    [-1, 100],
    [100, -1],
    [NaN, 100],
    [100, Number.POSITIVE_INFINITY],
    ['100', 100],
    [null, 100],
    [undefined, 100],
    [Number.MAX_VALUE, Number.MAX_VALUE],
  ])('gives null for %s and %s', (average, median) => {
    expect(estimate(average, median)).toBeNull()
  })
})

describe('findLength', () => {
  beforeEach(() => {
    clock += 60_000
    vi.useFakeTimers()
    vi.setSystemTime(clock)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('answers the estimate for the matching Steam app', async () => {
    stubFetch()
    await expect(findLength('Hades')).resolves.toEqual({ minutes: 1452 })
  })

  it('sends only the app number to SteamSpy', async () => {
    const calls = stubFetch()
    await findLength('Hades')
    const spy = spyCalls(calls)
    expect(spy).toHaveLength(1)
    const url = spy[0]
    expect(url?.searchParams.get('request')).toBe('appdetails')
    expect(url?.searchParams.get('appid')).toBe(String(HADES))
    expect([...(url?.searchParams.keys() ?? [])].sort()).toEqual(['appid', 'request'])
    expect(url?.href).not.toContain('Hades')
  })

  it('gives null without asking SteamSpy when Steam has no sure match', async () => {
    const calls = stubFetch({ steamName: 'Hades II' })
    await expect(findLength('Hades')).resolves.toEqual({ minutes: null })
    expect(spyCalls(calls)).toHaveLength(0)
  })

  it('gives null when SteamSpy has no usable numbers', async () => {
    stubFetch({ spy: { average_forever: 0, median_forever: 1038 } })
    await expect(findLength('Hades')).resolves.toEqual({ minutes: null })
  })

  it('asks SteamSpy at least a second apart', async () => {
    const calls = stubFetch()
    const first = findLength('Hades')
    const second = findLength('Celeste')
    const both = Promise.all([first, second])
    await vi.advanceTimersByTimeAsync(0)
    expect(spyCalls(calls).map((url) => url.searchParams.get('appid'))).toEqual([String(HADES)])
    await vi.advanceTimersByTimeAsync(999)
    expect(spyCalls(calls)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(spyCalls(calls).map((url) => url.searchParams.get('appid'))).toEqual([String(HADES), String(CELESTE)])
    await expect(both).resolves.toEqual([{ minutes: 1452 }, { minutes: 1452 }])
  })

  it('keeps the queue going after a failed request', async () => {
    const calls = stubFetch({ failFirstSpy: true })
    const first = findLength('Hades')
    const second = findLength('Celeste')
    const all = Promise.allSettled([first, second])
    await vi.advanceTimersByTimeAsync(0)
    expect(spyCalls(calls)).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1000)
    const [firstResult, secondResult] = await all
    expect(firstResult?.status).toBe('rejected')
    expect(secondResult).toEqual({ status: 'fulfilled', value: { minutes: 1452 } })
    expect(spyCalls(calls).map((url) => url.searchParams.get('appid'))).toEqual([String(HADES), String(CELESTE)])
  })
})
