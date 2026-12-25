import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { Account } from '../src/domain/account.ts'
import { applyChange } from '../src/domain/change.ts'
import type { Change } from '../src/domain/change.ts'
import { decodeValue, isRecord } from '../src/domain/codec.ts'
import { toDay } from '../src/domain/day.ts'
import { feedOf, newestFirst, personOf, publicLibrary } from '../src/domain/feed.ts'
import type { FeedItem, Person } from '../src/domain/feed.ts'
import type { Day } from '../src/domain/types.ts'
import type { Accounts, SharedAccount } from './accounts.ts'
import { openAccounts, SESSION_MS } from './accounts.ts'
import { packAnswer } from './files.ts'
import { openLookups } from './lookups.ts'

const MAX_BODY = 5 * 1024 * 1024
const FEED_LIMIT = 60

/** The one route that carries something in its path, the id of a person. */
const PEOPLE = '/api/people/'

type RouteHandler = (request: IncomingMessage, response: ServerResponse, url: URL) => Promise<void> | void
type Routes = Record<string, Record<string, RouteHandler>>

function textField(value: unknown, key: string): string {
  if (!isRecord(value)) return ''
  const field = value[key]
  return typeof field === 'string' ? field : ''
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

function isListChange(value: unknown): boolean {
  return isRecord(value)
    && Array.isArray(value.put) && value.put.every(item => isRecord(item) && typeof item.id === 'string')
    && Array.isArray(value.removed) && value.removed.every(id => typeof id === 'string')
}

function isChange(value: unknown): value is Change {
  return isRecord(value) && isListChange(value.games) && isListChange(value.sessions)
}

function header(request: IncomingMessage, name: string): string | null {
  const value = request.headers[name]
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value[0] ?? null
  return null
}

function readToken(request: IncomingMessage): string | null {
  const cookie = header(request, 'cookie')
  if (cookie === null) return null
  for (const part of cookie.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    if (part.slice(0, index).trim() !== 'backlog_session') continue
    const value = part.slice(index + 1).trim()
    return value === '' ? null : value
  }
  return null
}

function isHttps(request: IncomingMessage): boolean {
  const proto = header(request, 'x-forwarded-proto')
  return proto !== null && proto.split(',')[0]?.trim().toLowerCase() === 'https'
}

function sessionCookie(request: IncomingMessage, token: string, maxAge = SESSION_MS / 1000): Record<string, string> {
  const secure = isHttps(request) ? '; Secure' : ''
  return { 'Set-Cookie': `backlog_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure}` }
}

function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string> = {},
): void {
  if (response.headersSent) {
    response.end()
    return
  }
  const packed = packAnswer(request, JSON.stringify(body))
  response.writeHead(status, {
    'Content-Type': 'application/json',
    'Content-Length': String(packed.body.length),
    'Cache-Control': 'no-store',
    ...(packed.encoding === null ? {} : { 'Content-Encoding': packed.encoding }),
    ...headers,
  })
  response.end(packed.body)
}

function sendEmpty(response: ServerResponse, status: number, headers: Record<string, string> = {}): void {
  if (response.headersSent) {
    response.end()
    return
  }
  response.writeHead(status, { 'Cache-Control': 'no-store', ...headers })
  response.end()
}

/** The whole body, or null when it is too large. */
function readBody(request: IncomingMessage): Promise<string | null> {
  if (Number(header(request, 'content-length')) > MAX_BODY) {
    request.resume()
    return Promise.resolve(null)
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer) => {
      size += chunk.length
      // The rest still comes in, and is dropped.
      if (size > MAX_BODY) resolve(null)
      else chunks.push(chunk)
    })
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function allowChange(request: IncomingMessage, response: ServerResponse): boolean {
  const site = header(request, 'sec-fetch-site')
  if (site !== null && site !== 'same-origin') {
    request.resume()
    sendJson(request, response, 403, { error: 'cross-site' })
    return false
  }
  const type = header(request, 'content-type')
  const media = type === null ? '' : (type.split(';')[0] ?? '').trim().toLowerCase()
  if (media !== 'application/json') {
    request.resume()
    sendJson(request, response, 415, { error: 'bad-type' })
    return false
  }
  return true
}

/** The body of a request that changes something, or null when it was turned down and answered. */
async function readChange(request: IncomingMessage, response: ServerResponse): Promise<{ value: unknown } | null> {
  if (!allowChange(request, response)) return null
  const body = await readBody(request)
  if (body !== null) return { value: parseJson(body) }
  sendJson(request, response, 413, { error: 'too-large' })
  return null
}

interface PersonCache {
  revision: number
  day: Day
  person: Person
  items: FeedItem[]
}

export function createApi(accounts: Accounts): (request: IncomingMessage, response: ServerResponse, next: () => void) => void {
  const personCache = new Map<string, PersonCache>()

  function personData(account: SharedAccount, today: Day): PersonCache {
    const cached = personCache.get(account.id)
    if (cached !== undefined && cached.revision === account.revision && cached.day === today) return cached
    const { revision, library } = accounts.readLibrary(account.id)
    const entry: PersonCache = {
      revision,
      day: today,
      person: personOf(account.id, account.name, library, today),
      items: feedOf(account.id, library, today),
    }
    personCache.set(account.id, entry)
    return entry
  }

  function currentAccount(request: IncomingMessage): Account | null {
    const token = readToken(request)
    return token === null ? null : accounts.accountFor(token)
  }

  /** The account a request comes from, or null when there is none and that was answered. */
  function signedIn(request: IncomingMessage, response: ServerResponse): Account | null {
    const account = currentAccount(request)
    if (account === null) sendJson(request, response, 401, { error: 'signed-out' })
    return account
  }

  function save(request: IncomingMessage, response: ServerResponse, account: Account, revision: number, value: unknown): void {
    const library = decodeValue(value)
    if (library === null) {
      sendJson(request, response, 400, { error: 'bad-library' })
      return
    }
    const result = accounts.saveLibrary(account.id, revision, library)
    if (result.ok) sendJson(request, response, 200, { revision: result.revision })
    else sendJson(request, response, 409, result.saved)
  }

  const routes: Routes = {
    '/api/session': {
      // `since` is `<account id>.<revision>`, what the browser has. The library comes along when it has something else.
      GET: (request, response, url) => {
        const account = currentAccount(request)
        const known = account !== null && url.searchParams.get('since') === `${account.id}.${accounts.revisionOf(account.id)}`
        sendJson(request, response, 200, { account, saved: account === null || known ? null : accounts.readLibrary(account.id) })
      },
    },
    '/api/register': {
      POST: async (request, response) => {
        const body = await readChange(request, response)
        if (body === null) return
        const result = await accounts.register(textField(body.value, 'name'), textField(body.value, 'password'))
        if (result.ok) sendJson(request, response, 201, { account: result.account }, sessionCookie(request, result.token))
        else sendJson(request, response, result.error === 'name-taken' ? 409 : 400, { error: result.error })
      },
    },
    '/api/sign-in': {
      POST: async (request, response) => {
        const body = await readChange(request, response)
        if (body === null) return
        const result = await accounts.signIn(textField(body.value, 'name'), textField(body.value, 'password'))
        if (result.ok) sendJson(request, response, 200, { account: result.account }, sessionCookie(request, result.token))
        else if (result.error === 'wait') sendJson(request, response, 429, { error: 'wait', seconds: result.seconds })
        else sendJson(request, response, 401, { error: 'wrong' })
      },
    },
    '/api/sign-out': {
      POST: async (request, response) => {
        if ((await readChange(request, response)) === null) return
        const token = readToken(request)
        if (token !== null) accounts.signOut(token)
        sendEmpty(response, 204, sessionCookie(request, '', 0))
      },
    },
    '/api/onboarded': {
      POST: async (request, response) => {
        if ((await readChange(request, response)) === null) return
        const account = signedIn(request, response)
        if (account === null) return
        accounts.markOnboarded(account.id)
        sendEmpty(response, 204)
      },
    },
    '/api/library': {
      GET: (request, response, url) => {
        const account = signedIn(request, response)
        if (account === null) return
        if (url.searchParams.get('since') === String(accounts.revisionOf(account.id))) sendEmpty(response, 204)
        else sendJson(request, response, 200, accounts.readLibrary(account.id))
      },
      PATCH: async (request, response) => {
        const body = await readChange(request, response)
        if (body === null) return
        const account = signedIn(request, response)
        if (account === null) return
        const { revision, change } = isRecord(body.value) ? body.value : {}
        if (typeof revision !== 'number' || !isChange(change)) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        const saved = accounts.readLibrary(account.id)
        // The change is only checked for its outline. What it leads to is checked like any whole library.
        if (saved.revision === revision) save(request, response, account, revision, applyChange(saved.library, change))
        else sendJson(request, response, 409, saved)
      },
      PUT: async (request, response) => {
        const body = await readChange(request, response)
        if (body === null) return
        const account = signedIn(request, response)
        if (account === null) return
        const { revision, library } = isRecord(body.value) ? body.value : {}
        if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        save(request, response, account, revision, library)
      },
    },
    '/api/activity': {
      GET: (request, response) => {
        const account = signedIn(request, response)
        if (account === null) return
        const today = toDay(new Date())
        const others = accounts.sharedAccounts()
          .filter(entry => entry.id !== account.id)
          .map(entry => personData(entry, today))
        sendJson(request, response, 200, {
          people: others.map(data => data.person),
          items: others.flatMap(data => data.items).sort(newestFirst).slice(0, FEED_LIMIT),
        })
      },
    },
    [PEOPLE]: {
      GET: (request, response, url) => {
        if (signedIn(request, response) === null) return
        const id = url.pathname.slice(PEOPLE.length)
        const target = accounts.sharedAccounts().find(entry => entry.id === id)
        if (target === undefined) {
          sendJson(request, response, 404, { error: 'not-found' })
          return
        }
        const data = personData(target, toDay(new Date()))
        sendJson(request, response, 200, {
          person: data.person,
          items: data.items.slice(0, FEED_LIMIT),
          library: publicLibrary(accounts.readLibrary(target.id).library),
        })
      },
    },
    '/api/sharing': {
      POST: async (request, response) => {
        const body = await readChange(request, response)
        if (body === null) return
        const account = signedIn(request, response)
        if (account === null) return
        if (!isRecord(body.value) || typeof body.value.shared !== 'boolean') {
          sendJson(request, response, 400, { error: 'bad-sharing' })
          return
        }
        accounts.setShared(account.id, body.value.shared)
        sendEmpty(response, 204)
      },
    },
  }

  async function run(request: IncomingMessage, response: ServerResponse, url: URL): Promise<void> {
    const path = url.pathname.startsWith(PEOPLE) ? PEOPLE : url.pathname
    const methods = Object.hasOwn(routes, path) ? routes[path] : undefined
    if (methods === undefined) {
      request.resume()
      sendJson(request, response, 404, { error: 'not-found' })
      return
    }
    const method = request.method ?? ''
    const handle = Object.hasOwn(methods, method) ? methods[method] : undefined
    if (handle === undefined) {
      request.resume()
      sendJson(request, response, 405, { error: 'method-not-allowed' }, { Allow: Object.keys(methods).join(', ') })
      return
    }
    await handle(request, response, url)
  }

  return (request: IncomingMessage, response: ServerResponse, next: () => void): void => {
    let url: URL
    try {
      url = new URL(request.url ?? '/', 'http://localhost')
    } catch {
      next()
      return
    }
    if (url.pathname !== '/api' && !url.pathname.startsWith('/api/')) {
      next()
      return
    }
    run(request, response, url).catch((error: unknown) => {
      console.error('API request failed:', error)
      if (!response.headersSent) sendJson(request, response, 500, { error: 'server-error' })
      else response.destroy()
    })
  }
}

/** Mounts the API in Vite's dev server. Building never opens the database. */
export function apiPlugin(): Plugin {
  return {
    name: 'backlog-api',
    configureServer(server) {
      const accounts = openAccounts(process.env.BACKLOG_DATA || 'data/backlog.db')
      const lookups = openLookups('data/lookups')
      server.middlewares.use((request, response, next) => {
        if (!lookups.handle(request, response)) next()
      })
      server.middlewares.use(createApi(accounts))
      server.httpServer?.once('close', () => {
        accounts.close()
        lookups.close()
      })
    },
  }
}
