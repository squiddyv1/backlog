import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import type { Account } from '../src/domain/account.ts'
import { applyChange } from '../src/domain/change.ts'
import type { Change } from '../src/domain/change.ts'
import { decodeValue } from '../src/domain/codec.ts'
import { toDay } from '../src/domain/day.ts'
import { feedOf, itemDay, personOf, publicLibrary } from '../src/domain/feed.ts'
import type { FeedItem, Person } from '../src/domain/feed.ts'
import type { Day, Library } from '../src/domain/types.ts'
import type { Accounts, SharedAccount } from './accounts.ts'
import { openAccounts, SESSION_MS } from './accounts.ts'
import { packAnswer } from './files.ts'
import { openLookups } from './lookups.ts'

const MAX_BODY = 5 * 1024 * 1024
const FEED_LIMIT = 60

type RouteHandler = (
  request: IncomingMessage,
  response: ServerResponse,
  url: URL,
  params: Record<string, string>,
) => Promise<void> | void
type Routes = Record<string, Record<string, RouteHandler>>
type Params = Record<string, string>

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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

function sessionCookie(token: string, request: IncomingMessage): string {
  const secure = isHttps(request) ? '; Secure' : ''
  return `backlog_session=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secure}`
}

function clearedCookie(request: IncomingMessage): string {
  const secure = isHttps(request) ? '; Secure' : ''
  return `backlog_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secure}`
}

function sendJson(
  request: IncomingMessage,
  response: ServerResponse,
  status: number,
  body: unknown,
  options: { headers?: Record<string, string> } = {},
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
    ...options.headers,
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

type BodyResult = { ok: true; text: string } | { ok: false }

function readBody(request: IncomingMessage): Promise<BodyResult> {
  const length = Number(header(request, 'content-length') ?? '')
  if (Number.isFinite(length) && length > MAX_BODY) {
    request.resume()
    return Promise.resolve({ ok: false })
  }
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    let done = false
    const finish = (result: BodyResult) => {
      if (done) return
      done = true
      resolve(result)
    }
    request.on('data', (chunk: unknown) => {
      if (done) return
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))
      size += buffer.length
      if (size > MAX_BODY) {
        finish({ ok: false })
        request.resume()
        return
      }
      chunks.push(buffer)
    })
    request.on('end', () => {
      finish({ ok: true, text: Buffer.concat(chunks).toString('utf8') })
    })
    request.on('error', (error: unknown) => {
      if (done) return
      done = true
      reject(error)
    })
  })
}

async function readJson(
  request: IncomingMessage,
  response: ServerResponse,
): Promise<{ ok: true; value: unknown } | { ok: false }> {
  const body = await readBody(request)
  if (!body.ok) {
    sendJson(request, response, 413, { error: 'too-large' })
    return { ok: false }
  }
  return { ok: true, value: parseJson(body.text) }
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

function currentAccount(request: IncomingMessage, accounts: Accounts): Account | null {
  const token = readToken(request)
  if (token === null) return null
  return accounts.accountFor(token)
}

function matchRoute(routes: Routes, pathname: string): { methods: Record<string, RouteHandler>; params: Params } | null {
  if (Object.hasOwn(routes, pathname)) {
    const methods = routes[pathname]
    return methods === undefined ? null : { methods, params: {} }
  }
  for (const pattern of Object.keys(routes)) {
    if (!pattern.includes(':')) continue
    const methods = routes[pattern]
    if (methods === undefined) continue
    const patternParts = pattern.split('/')
    const pathParts = pathname.split('/')
    if (patternParts.length !== pathParts.length) continue
    const params: Params = {}
    let matched = true
    for (let index = 0; index < patternParts.length; index += 1) {
      const part = patternParts[index]
      const value = pathParts[index]
      if (part === undefined || value === undefined) {
        matched = false
        break
      }
      if (part.startsWith(':')) {
        if (value === '') {
          matched = false
          break
        }
        try {
          params[part.slice(1)] = decodeURIComponent(value)
        } catch {
          matched = false
          break
        }
      } else if (part !== value) {
        matched = false
        break
      }
    }
    if (matched) return { methods, params }
  }
  return null
}

interface PersonCache {
  revision: number
  day: Day
  library: Library
  person: Person
  items: FeedItem[]
}

export function createApi(accounts: Accounts): (request: IncomingMessage, response: ServerResponse, next: () => void) => void {
  const personCache = new Map<string, PersonCache>()

  function personData(account: SharedAccount, today: Day): PersonCache {
    const cached = personCache.get(account.id)
    if (cached !== undefined && cached.revision === account.revision && cached.day === today) return cached
    let library: Library
    let revision = account.revision
    if (cached !== undefined && cached.revision === account.revision) {
      library = cached.library
    } else {
      const saved = accounts.readLibrary(account.id)
      library = saved.library
      revision = saved.revision
    }
    const entry: PersonCache = {
      revision,
      day: today,
      library,
      person: personOf(account.id, account.name, library, today),
      items: feedOf(account.id, library, today),
    }
    personCache.set(account.id, entry)
    return entry
  }

  const routes: Routes = {
    '/api/session': {
      // `since` is `<account id>.<revision>`, what the browser has. The library comes along when it has something else.
      GET: (request, response, url) => {
        const account = currentAccount(request, accounts)
        const known = account !== null && url.searchParams.get('since') === `${account.id}.${accounts.revisionOf(account.id)}`
        sendJson(request, response, 200, { account, saved: account === null || known ? null : accounts.readLibrary(account.id) })
      },
    },
    '/api/register': {
      POST: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readJson(request, response)
        if (!body.ok) return
        const result = await accounts.register(textField(body.value, 'name'), textField(body.value, 'password'))
        if (!result.ok) {
          if (result.error === 'bad-name') sendJson(request, response, 400, { error: 'bad-name' })
          else if (result.error === 'bad-password') sendJson(request, response, 400, { error: 'bad-password' })
          else sendJson(request, response, 409, { error: 'name-taken' })
          return
        }
        sendJson(
          request,
          response,
          201,
          { account: result.account },
          { headers: { 'Set-Cookie': sessionCookie(result.token, request) } },
        )
      },
    },
    '/api/sign-in': {
      POST: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readJson(request, response)
        if (!body.ok) return
        const result = await accounts.signIn(textField(body.value, 'name'), textField(body.value, 'password'))
        if (!result.ok) {
          if (result.error === 'wait') sendJson(request, response, 429, { error: 'wait', seconds: result.seconds })
          else sendJson(request, response, 401, { error: 'wrong' })
          return
        }
        sendJson(
          request,
          response,
          200,
          { account: result.account },
          { headers: { 'Set-Cookie': sessionCookie(result.token, request) } },
        )
      },
    },
    '/api/sign-out': {
      POST: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readBody(request)
        if (!body.ok) {
          sendJson(request, response, 413, { error: 'too-large' })
          return
        }
        const token = readToken(request)
        if (token !== null) accounts.signOut(token)
        sendEmpty(response, 204, { 'Set-Cookie': clearedCookie(request) })
      },
    },
    '/api/onboarded': {
      POST: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readBody(request)
        if (!body.ok) {
          sendJson(request, response, 413, { error: 'too-large' })
          return
        }
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
        accounts.markOnboarded(account.id)
        sendEmpty(response, 204)
      },
    },
    '/api/library': {
      GET: (request, response, url) => {
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
        if (url.searchParams.get('since') === String(accounts.revisionOf(account.id))) {
          sendEmpty(response, 204)
          return
        }
        sendJson(request, response, 200, accounts.readLibrary(account.id))
      },
      PATCH: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readJson(request, response)
        if (!body.ok) return
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
        const revision = isRecord(body.value) ? body.value.revision : undefined
        const change = isRecord(body.value) ? body.value.change : undefined
        if (typeof revision !== 'number' || !isChange(change)) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        const saved = accounts.readLibrary(account.id)
        if (saved.revision !== revision) {
          sendJson(request, response, 409, saved)
          return
        }
        // The change is only checked for its outline. What it leads to is checked like any whole library.
        const library = decodeValue(applyChange(saved.library, change))
        if (library === null) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        const result = accounts.saveLibrary(account.id, revision, library)
        if (!result.ok) {
          sendJson(request, response, 409, result.saved)
          return
        }
        sendJson(request, response, 200, { revision: result.revision })
      },
      PUT: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readJson(request, response)
        if (!body.ok) return
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
        if (!isRecord(body.value)) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        const revision = body.value.revision
        if (typeof revision !== 'number' || !Number.isInteger(revision) || revision < 0) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        const library = decodeValue(body.value.library)
        if (library === null) {
          sendJson(request, response, 400, { error: 'bad-library' })
          return
        }
        const result = accounts.saveLibrary(account.id, revision, library)
        if (!result.ok) {
          sendJson(request, response, 409, result.saved)
          return
        }
        sendJson(request, response, 200, { revision: result.revision })
      },
    },
    '/api/activity': {
      GET: (request, response) => {
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
        const today = toDay(new Date())
        const people: Person[] = []
        const items: FeedItem[] = []
        for (const entry of accounts.sharedAccounts()) {
          if (entry.id === account.id) continue
          const data = personData(entry, today)
          people.push(data.person)
          items.push(...data.items)
        }
        items.sort((a, b) => {
          const dayA = itemDay(a)
          const dayB = itemDay(b)
          if (dayA !== dayB) return dayA < dayB ? 1 : -1
          return b.at - a.at
        })
        sendJson(request, response, 200, { people, items: items.slice(0, FEED_LIMIT) })
      },
    },
    '/api/people/:id': {
      GET: (request, response, _url, params) => {
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
        const id = params.id ?? ''
        const target = accounts.sharedAccounts().find(entry => entry.id === id)
        if (target === undefined) {
          sendJson(request, response, 404, { error: 'not-found' })
          return
        }
        const today = toDay(new Date())
        const data = personData(target, today)
        sendJson(request, response, 200, {
          person: data.person,
          items: data.items.slice(0, FEED_LIMIT),
          library: publicLibrary(data.library),
        })
      },
    },
    '/api/sharing': {
      POST: async (request, response) => {
        if (!allowChange(request, response)) return
        const body = await readJson(request, response)
        if (!body.ok) return
        const account = currentAccount(request, accounts)
        if (account === null) {
          sendJson(request, response, 401, { error: 'signed-out' })
          return
        }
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
    const pathname = url.pathname
    const matched = matchRoute(routes, pathname)
    if (matched === null) {
      request.resume()
      sendJson(request, response, 404, { error: 'not-found' })
      return
    }
    const methods = matched.methods
    const method = request.method ?? ''
    const handle = Object.hasOwn(methods, method) ? methods[method] : undefined
    if (handle === undefined) {
      request.resume()
      sendJson(request, response, 405, { error: 'method-not-allowed' }, { headers: { Allow: Object.keys(methods).join(', ') } })
      return
    }
    await handle(request, response, url, matched.params)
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
