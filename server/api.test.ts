import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import type { Server } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { toDay } from '../src/domain/day.ts'
import type { Accounts } from './accounts.ts'
import { openAccounts } from './accounts.ts'
import { apiPlugin } from './api.ts'
import { openLookups } from './lookups.ts'
import type { Lookups } from './lookups.ts'
import { createStaticServer } from './main.ts'

function field(value: unknown, key: string): unknown {
  if (typeof value !== 'object' || value === null) return undefined
  return Object.getOwnPropertyDescriptor(value, key)?.value
}

function cookieFrom(response: Response): string {
  const header = response.headers.get('set-cookie')
  if (header === null) throw new Error('Missing Set-Cookie')
  const pair = header.split(';')[0]
  if (pair === undefined) throw new Error('Bad Set-Cookie')
  return pair
}

async function readJson(response: Response): Promise<unknown> {
  return response.json()
}

describe('api and static server', () => {
  let dir: string
  let dist: string
  let accounts: Accounts
  let server: Server
  let port: number
  let now: number
  let lookups: Lookups

  beforeEach(async () => {
    dir = mkdtempSync(join(tmpdir(), 'backlog-api-'))
    dist = join(dir, 'dist')
    mkdirSync(join(dist, 'assets'), { recursive: true })
    writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Backlog</title>')
    writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')
    writeFileSync(join(dist, 'assets', 'large.js'), 'let a = 1\n'.repeat(500))
    writeFileSync(join(dist, 'assets', 'app.css'), 'body{}')
    writeFileSync(join(dist, 'assets', 'icon.svg'), '<svg></svg>')
    writeFileSync(join(dist, 'assets', 'font.woff2'), 'font')
    writeFileSync(join(dist, 'assets', 'data.json'), '{}')
    writeFileSync(join(dist, 'assets', 'pic.png'), 'png')
    writeFileSync(join(dist, 'favicon.ico'), 'ico')
    writeFileSync(join(dir, 'secret.txt'), 'outside secret')
    symlinkSync(join(dir, 'secret.txt'), join(dist, 'leak.txt'))

    now = 1_000_000
    accounts = openAccounts(join(dir, 'data', 'backlog.db'), () => now)
    lookups = openLookups(join(dir, 'lookups'))
    server = createStaticServer(dist, accounts, lookups)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('No port')
    port = address.port
  })

  afterEach(async () => {
    await new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    })
    accounts.close()
    lookups.close()
    rmSync(dir, { recursive: true, force: true })
  })

  function url(path: string): string {
    return `http://127.0.0.1:${port}${path}`
  }

  function postJson(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(url(path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  }

  function putJson(path: string, body: unknown, headers: Record<string, string> = {}): Promise<Response> {
    return fetch(url(path), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  }

  async function register(name: string, password = 'password1', headers: Record<string, string> = {}): Promise<string> {
    const response = await postJson('/api/register', { name, password }, headers)
    expect(response.status).toBe(201)
    return cookieFrom(response)
  }

  async function accountId(cookie: string): Promise<string> {
    const response = await fetch(url('/api/session'), { headers: { Cookie: cookie } })
    const id = field(field(await readJson(response), 'account'), 'id')
    if (typeof id !== 'string') throw new Error('Missing account id')
    return id
  }

  function libraryWithSession(note: string): Record<string, unknown> {
    const today = toDay(new Date())
    const now = Date.now()
    return {
      version: 1,
      games: [{
        id: 'h1',
        title: 'Hades',
        platform: 'PC',
        status: 'playing',
        progress: 40,
        note,
        art: { kind: 'image', url: 'https://example.com/hades.jpg', wide: true, foundFor: null },
        addedAt: now - 40 * 24 * 60 * 60 * 1000,
        beatenAt: null,
        playedBefore: 0,
        length: { kind: 'auto' },
      }],
      sessions: [{
        id: 's1',
        gameId: 'h1',
        day: today,
        minutes: 90,
        loggedAt: now - 1000,
      }],
      timer: null,
    }
  }

  function rawGet(path: string): Promise<{ status: number; body: string }> {
    return new Promise((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port, method: 'GET', path }, (res) => {
        const chunks: Buffer[] = []
        res.on('data', (chunk: unknown) => {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)))
        })
        res.on('end', () => {
          resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString('utf8') })
        })
      })
      req.on('error', reject)
      req.end()
    })
  }

  it('registers, shows the session, and signs out', async () => {
    const empty = await fetch(url('/api/session'))
    expect(empty.status).toBe(200)
    expect(empty.headers.get('cache-control')).toBe('no-store')
    expect(await readJson(empty)).toEqual({ account: null, saved: null })

    const response = await postJson('/api/register', { name: '  Alice  ', password: 'password1' })
    expect(response.status).toBe(201)
    expect(response.headers.get('cache-control')).toBe('no-store')
    const setCookie = response.headers.get('set-cookie') ?? ''
    expect(setCookie).toContain('backlog_session=')
    expect(setCookie).toContain('HttpOnly')
    expect(setCookie).toContain('SameSite=Lax')
    expect(setCookie).toContain('Path=/')
    expect(setCookie).not.toContain('Secure')
    const body = await readJson(response)
    expect(field(field(body, 'account'), 'name')).toBe('Alice')
    expect(field(field(body, 'account'), 'onboarded')).toBe(false)
    const cookie = cookieFrom(response)

    const session = await fetch(url('/api/session'), { headers: { Cookie: cookie } })
    expect(field(field(await readJson(session), 'account'), 'name')).toBe('Alice')

    const duplicate = await postJson('/api/register', { name: 'alice', password: 'password2' })
    expect(duplicate.status).toBe(409)
    expect(await readJson(duplicate)).toEqual({ error: 'name-taken' })

    const out = await postJson('/api/sign-out', {}, { Cookie: cookie })
    expect(out.status).toBe(204)
    const afterOut = await fetch(url('/api/session'), { headers: { Cookie: cookie } })
    expect(await readJson(afterOut)).toEqual({ account: null, saved: null })
    const library = await fetch(url('/api/library'), { headers: { Cookie: cookie } })
    expect(library.status).toBe(401)
    expect(await readJson(library)).toEqual({ error: 'signed-out' })
  })

  it('signs in with cookie flags and refuses a wrong password', async () => {
    await register('Alice', 'password1')
    await postJson('/api/sign-out', {}, { Cookie: await register('Bob', 'password1') })

    const wrong = await postJson('/api/sign-in', { name: 'Alice', password: 'wrong-password' })
    expect(wrong.status).toBe(401)
    expect(await readJson(wrong)).toEqual({ error: 'wrong' })

    const plain = await postJson('/api/sign-in', { name: 'Alice', password: 'password1' })
    expect(plain.status).toBe(200)
    expect(plain.headers.get('set-cookie')).not.toContain('Secure')
    expect(plain.headers.get('set-cookie')).toContain(`Max-Age=${90 * 24 * 60 * 60}`)
    expect(field(field(await readJson(plain), 'account'), 'name')).toBe('Alice')

    const secure = await postJson(
      '/api/sign-in',
      { name: 'Alice', password: 'password1' },
      { 'X-Forwarded-Proto': 'https' },
    )
    expect(secure.status).toBe(200)
    expect(secure.headers.get('set-cookie')).toContain('Secure')
  })

  it('expires a sign-in after 90 days by the clock', async () => {
    const cookie = await register('Alice')
    now += 90 * 24 * 60 * 60 * 1000 + 1
    const session = await fetch(url('/api/session'), { headers: { Cookie: cookie } })
    expect(await readJson(session)).toEqual({ account: null, saved: null })
    const library = await fetch(url('/api/library'), { headers: { Cookie: cookie } })
    expect(library.status).toBe(401)
  })

  it('makes a name wait after 5 wrong tries', async () => {
    await register('Alice')
    for (let i = 0; i < 5; i += 1) {
      const wrong = await postJson('/api/sign-in', { name: 'Alice', password: 'wrong-password' })
      expect(wrong.status).toBe(401)
    }
    const waited = await postJson('/api/sign-in', { name: 'Alice', password: 'wrong-password' })
    expect(waited.status).toBe(429)
    const body = await readJson(waited)
    expect(field(body, 'error')).toBe('wait')
    const seconds = field(body, 'seconds')
    expect(typeof seconds).toBe('number')
    expect(Number(seconds)).toBeGreaterThan(0)
    expect(Number(seconds)).toBeLessThanOrEqual(30)
    now += 31_000
    const ok = await postJson('/api/sign-in', { name: 'Alice', password: 'password1' })
    expect(ok.status).toBe(200)
  })

  it('keeps libraries apart, saves with a revision, and refuses a bad library', async () => {
    const alice = await register('Alice')
    const bob = await register('Bob')

    const first = await fetch(url('/api/library'), { headers: { Cookie: alice } })
    expect(first.status).toBe(200)
    expect(await readJson(first)).toEqual({ revision: 0, library: { version: 1, games: [], sessions: [], timer: null } })

    const gameLibrary = {
      version: 1,
      games: [{
        id: 'g1',
        title: 'Hades',
        platform: 'PC',
        status: 'playing',
        progress: 0,
        note: '',
        art: { kind: 'auto' },
        addedAt: 1,
        beatenAt: null,
        playedBefore: 0,
        length: { kind: 'auto' },
      }],
      sessions: [],
      timer: null,
    }
    const saved = await putJson('/api/library', { revision: 0, library: gameLibrary }, { Cookie: alice })
    expect(saved.status).toBe(200)
    expect(await readJson(saved)).toEqual({ revision: 1 })

    const conflict = await putJson('/api/library', { revision: 0, library: gameLibrary }, { Cookie: alice })
    expect(conflict.status).toBe(409)
    expect(await readJson(conflict)).toEqual({ revision: 1, library: gameLibrary })

    const bad = await putJson('/api/library', { revision: 1, library: { version: 2 } }, { Cookie: alice })
    expect(bad.status).toBe(400)
    expect(await readJson(bad)).toEqual({ error: 'bad-library' })

    const bobLibrary = await fetch(url('/api/library'), { headers: { Cookie: bob } })
    expect(await readJson(bobLibrary)).toEqual({ revision: 0, library: { version: 1, games: [], sessions: [], timer: null } })

    const next = await putJson(
      '/api/library',
      { revision: 1, library: { version: 1, games: [], sessions: [] } },
      { Cookie: alice },
    )
    expect(next.status).toBe(200)
    expect(await readJson(next)).toEqual({ revision: 2 })

    const signedOut = await fetch(url('/api/library'))
    expect(signedOut.status).toBe(401)
    expect(await readJson(signedOut)).toEqual({ error: 'signed-out' })
    const signedOutPut = await putJson('/api/library', { revision: 0, library: gameLibrary })
    expect(signedOutPut.status).toBe(401)
    const signedOutOnboard = await postJson('/api/onboarded', {})
    expect(signedOutOnboard.status).toBe(401)
    expect(await readJson(signedOutOnboard)).toEqual({ error: 'signed-out' })

    const onboard = await postJson('/api/onboarded', {}, { Cookie: alice })
    expect(onboard.status).toBe(204)
    const session = await fetch(url('/api/session'), { headers: { Cookie: alice } })
    expect(field(field(await readJson(session), 'account'), 'onboarded')).toBe(true)
  })

  it('saves small changes, and sends a library only to a browser that lacks it', async () => {
    const alice = await register('Alice')
    const id = await accountId(alice)
    const patch = (revision: number, change: unknown) => fetch(url('/api/library'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({ revision, change }),
    })
    const get = async (path: string) => fetch(url(path), { headers: { Cookie: alice } })
    const full = libraryWithSession('Kept')
    const none = { put: [], removed: [] }

    const saved = await patch(0, { games: { put: full.games, removed: [] }, sessions: { put: full.sessions, removed: [] } })
    expect(await readJson(saved)).toEqual({ revision: 1 })
    expect(await readJson(await get('/api/library'))).toEqual({ revision: 1, library: full })

    const late = await patch(0, { games: none, sessions: none })
    expect(late.status).toBe(409)
    expect(await readJson(late)).toEqual({ revision: 1, library: full })

    // Without its game, the session would point nowhere.
    for (const bad of [null, { games: none }, { games: { put: [{}], removed: [] }, sessions: none }, { games: { put: [], removed: ['h1'] }, sessions: none }]) {
      expect((await patch(1, bad)).status).toBe(400)
    }
    expect((await get('/api/library?since=1')).status).toBe(204)
    expect((await get('/api/library?since=0')).status).toBe(200)

    expect(field(await readJson(await get(`/api/session?since=${id}.1`)), 'saved')).toBeNull()
    for (const since of ['', `${id}.0`, 'someone-else.1']) {
      expect(field(await readJson(await get(`/api/session?since=${since}`)), 'saved')).toEqual({ revision: 1, library: full })
    }
  })

  it('starts and stops a timer with patches, and an old patch keeps it', async () => {
    const alice = await register('Alice')
    const current = Date.now()
    const today = toDay(new Date(current))
    const game = {
      id: 'g1',
      title: 'Hades',
      platform: 'PC',
      status: 'playing',
      progress: 0,
      note: '',
      art: { kind: 'auto' },
      addedAt: current - 1000,
      beatenAt: null,
      playedBefore: 0,
      length: { kind: 'auto' },
    }
    const base = { version: 1, games: [game], sessions: [] as unknown[], timer: null }
    const saved = () => fetch(url('/api/library'), { headers: { Cookie: alice } }).then(readJson)
    const put = await putJson('/api/library', { revision: 0, library: base }, { Cookie: alice })
    expect(put.status).toBe(200)
    const patch = (revision: number, change: unknown) => fetch(url('/api/library'), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Cookie: alice },
      body: JSON.stringify({ revision, change }),
    })
    const none = { put: [], removed: [] }
    const timer = { id: 't1', gameId: 'g1', startedAt: current - 30 * 60_000 }
    const started = await patch(1, { games: none, sessions: none, timer })
    expect(started.status).toBe(200)
    expect(await readJson(started)).toEqual({ revision: 2 })
    expect(await saved()).toEqual({ revision: 2, library: { ...base, timer } })

    const editedGame = { ...game, note: 'From an old client' }
    const edited = await patch(2, { games: { put: [editedGame], removed: [] }, sessions: none })
    expect(edited.status).toBe(200)
    expect(await readJson(edited)).toEqual({ revision: 3 })
    expect(await saved()).toEqual({ revision: 3, library: { ...base, games: [editedGame], timer } })

    const session = { id: 't1', gameId: 'g1', day: today, minutes: 30, loggedAt: current }
    const stopped = await patch(3, { games: none, sessions: { put: [session], removed: [] }, timer: null })
    expect(stopped.status).toBe(200)
    expect(await readJson(stopped)).toEqual({ revision: 4 })
    expect(await saved()).toEqual({
      revision: 4,
      library: { ...base, games: [editedGame], sessions: [session], timer: null },
    })
  })

  it('shares activity without notes and gives a public person library', async () => {
    const alice = await register('Alice')
    const bob = await register('Bob')
    const aliceId = await accountId(alice)
    const note = 'Secret note for Alice'
    const saved = await putJson('/api/library', { revision: 0, library: libraryWithSession(note) }, { Cookie: alice })
    expect(saved.status).toBe(200)

    const activity = await fetch(url('/api/activity'), { headers: { Cookie: bob } })
    expect(activity.status).toBe(200)
    expect(activity.headers.get('cache-control')).toBe('no-store')
    const activityText = JSON.stringify(await readJson(activity))
    expect(activityText).not.toContain(note)
    expect(activityText).not.toContain('"note"')
    expect(activityText).toContain('Alice')

    const person = await fetch(url(`/api/people/${aliceId}`), { headers: { Cookie: bob } })
    expect(person.status).toBe(200)
    const personText = JSON.stringify(await readJson(person))
    expect(personText).not.toContain(note)
    expect(personText).toContain('"note":""')
    // A picture link someone pasted could lead anywhere, so nobody else gets it.
    expect(activityText + personText).not.toContain('example.com')

    const own = await fetch(url('/api/library'), { headers: { Cookie: alice } })
    expect(JSON.stringify(await readJson(own))).toContain(note)
  })

  it('keeps a hidden person out of every answer but lets them see others', async () => {
    const alice = await register('Alice')
    const bob = await register('Bob')
    const aliceId = await accountId(alice)
    const bobId = await accountId(bob)
    await putJson('/api/library', { revision: 0, library: libraryWithSession('') }, { Cookie: alice })
    await putJson('/api/library', { revision: 0, library: libraryWithSession('') }, { Cookie: bob })

    const hide = await postJson('/api/sharing', { shared: false }, { Cookie: bob })
    expect(hide.status).toBe(204)
    expect(hide.headers.get('cache-control')).toBe('no-store')

    const activity = await fetch(url('/api/activity'), { headers: { Cookie: alice } })
    expect(activity.status).toBe(200)
    const activityText = JSON.stringify(await readJson(activity))
    expect(activityText).not.toContain(bobId)
    expect(activityText).not.toContain('Bob')
    expect(JSON.parse(activityText)).toEqual({ people: [], items: [] })

    const hiddenPage = await fetch(url(`/api/people/${bobId}`), { headers: { Cookie: alice } })
    expect(hiddenPage.status).toBe(404)
    expect(await readJson(hiddenPage)).toEqual({ error: 'not-found' })

    const bobSees = await fetch(url('/api/activity'), { headers: { Cookie: bob } })
    expect(bobSees.status).toBe(200)
    const bobText = JSON.stringify(await readJson(bobSees))
    expect(bobText).toContain(aliceId)
    expect(bobText).toContain('Alice')
    expect((await fetch(url(`/api/people/${aliceId}`), { headers: { Cookie: bob } })).status).toBe(200)

    const share = await postJson('/api/sharing', { shared: true }, { Cookie: bob })
    expect(share.status).toBe(204)
    const shown = await fetch(url('/api/activity'), { headers: { Cookie: alice } })
    expect(JSON.stringify(await readJson(shown))).toContain(bobId)
  })

  it('answers activity, people and sharing with 401 without a sign-in', async () => {
    const activity = await fetch(url('/api/activity'))
    expect(activity.status).toBe(401)
    expect(await readJson(activity)).toEqual({ error: 'signed-out' })

    const person = await fetch(url('/api/people/someone'))
    expect(person.status).toBe(401)
    expect(await readJson(person)).toEqual({ error: 'signed-out' })

    const sharing = await postJson('/api/sharing', { shared: false })
    expect(sharing.status).toBe(401)
    expect(await readJson(sharing)).toEqual({ error: 'signed-out' })
  })

  it('refuses bodies over 5 MB', async () => {
    const response = await postJson('/api/register', {
      name: 'Big',
      password: 'password1',
      pad: 'x'.repeat(5 * 1024 * 1024),
    })
    expect(response.status).toBe(413)
    expect(await readJson(response)).toEqual({ error: 'too-large' })
  })

  it('refuses cross-site changes and non-json bodies', async () => {
    const crossSite = await postJson(
      '/api/register',
      { name: 'Alice', password: 'password1' },
      { 'Sec-Fetch-Site': 'cross-site' },
    )
    expect(crossSite.status).toBe(403)
    expect(await readJson(crossSite)).toEqual({ error: 'cross-site' })

    const plain = await fetch(url('/api/register'), {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: JSON.stringify({ name: 'Alice', password: 'password1' }),
    })
    expect(plain.status).toBe(415)
    expect(await readJson(plain)).toEqual({ error: 'bad-type' })

    const sameSite = await postJson(
      '/api/register',
      { name: 'Alice', password: 'password1' },
      { 'Sec-Fetch-Site': 'same-origin' },
    )
    expect(sameSite.status).toBe(201)
  })

  it('answers unknown API paths with 404 and wrong methods with 405', async () => {
    const missing = await fetch(url('/api/nope'))
    expect(missing.status).toBe(404)
    expect(missing.headers.get('cache-control')).toBe('no-store')
    expect(await readJson(missing)).toEqual({ error: 'not-found' })

    const wrongMethod = await fetch(url('/api/register'))
    expect(wrongMethod.status).toBe(405)
    expect(wrongMethod.headers.get('allow')).toBe('POST')
    expect(await readJson(wrongMethod)).toEqual({ error: 'method-not-allowed' })

    const art = await fetch(url('/api/art'))
    expect(art.status).toBe(400)
    expect(art.headers.get('cache-control')).toBe('no-store')
    const artPost = await fetch(url('/api/art'), { method: 'POST' })
    expect(artPost.status).toBe(405)
  })

  it('does not open the database when the Vite plugin is created', () => {
    const dataPath = join(dir, 'plugin.db')
    const old = process.env.BACKLOG_DATA
    process.env.BACKLOG_DATA = dataPath
    try {
      const plugin = apiPlugin()
      expect(existsSync(dataPath)).toBe(false)
      expect(typeof plugin.configureServer).toBe('function')
    } finally {
      if (old === undefined) delete process.env.BACKLOG_DATA
      else process.env.BACKLOG_DATA = old
    }
  })

  it('serves files with types, cache headers, security headers, and HEAD', async () => {
    const index = await fetch(url('/'))
    expect(index.status).toBe(200)
    expect(index.headers.get('content-type')).toContain('text/html')
    expect(index.headers.get('cache-control')).toBe('no-cache')
    expect(index.headers.get('x-content-type-options')).toBe('nosniff')
    expect(index.headers.get('referrer-policy')).toBe('same-origin')
    expect(index.headers.get('x-frame-options')).toBe('DENY')

    const types: Array<[string, string]> = [
      ['/assets/app.js', 'text/javascript'],
      ['/assets/app.css', 'text/css'],
      ['/assets/icon.svg', 'image/svg+xml'],
      ['/assets/font.woff2', 'font/woff2'],
      ['/assets/data.json', 'application/json'],
      ['/assets/pic.png', 'image/png'],
      ['/favicon.ico', 'image/x-icon'],
    ]
    for (const [path, expected] of types) {
      const response = await fetch(url(path))
      expect(response.status).toBe(200)
      expect(response.headers.get('content-type')).toContain(expected)
      expect(response.headers.get('x-content-type-options')).toBe('nosniff')
    }
    const script = await fetch(url('/assets/app.js'))
    expect(script.headers.get('cache-control')).toBe('public, max-age=31536000, immutable')

    const large = await fetch(url('/assets/large.js'), { headers: { 'Accept-Encoding': 'br' } })
    expect(large.headers.get('content-encoding')).toBe('br')
    expect(Number(large.headers.get('content-length'))).toBeLessThan(200)
    expect(await large.text()).toBe('let a = 1\n'.repeat(500))
    const unchanged = await fetch(url('/'), { headers: { 'If-None-Match': index.headers.get('etag') ?? '' } })
    expect(unchanged.status).toBe(304)

    const head = await fetch(url('/'), { method: 'HEAD' })
    expect(head.status).toBe(200)
    expect(head.headers.get('content-type')).toContain('text/html')
    expect(head.headers.get('content-length')).toBe(String('<!doctype html><title>Backlog</title>'.length))
    expect(await head.text()).toBe('')

    const missing = await fetch(url('/missing'))
    expect(missing.status).toBe(404)
    expect(missing.headers.get('x-frame-options')).toBe('DENY')

    const session = await fetch(url('/api/session'))
    expect(session.headers.get('x-content-type-options')).toBe('nosniff')
    expect(session.headers.get('referrer-policy')).toBe('same-origin')
    expect(session.headers.get('x-frame-options')).toBe('DENY')
  })

  it('never serves files outside dist, including encoded paths and symlinks', async () => {
    for (const path of ['/..%2fsecret.txt', '/%2e%2e/secret.txt', '/assets/..%2f..%2fsecret.txt', '/..%5csecret.txt']) {
      const response = await rawGet(path)
      expect(response.status).toBe(404)
      expect(response.body).not.toContain('outside secret')
    }
    const symlink = await rawGet('/leak.txt')
    expect(symlink.status).toBe(404)
    expect(symlink.body).not.toContain('outside secret')
  })
})
