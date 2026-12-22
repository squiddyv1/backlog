import { createServer } from 'node:http'
import type { Server, ServerResponse } from 'node:http'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import type { Accounts } from './accounts.ts'
import { openAccounts } from './accounts.ts'
import { createApi } from './api.ts'
import { openFiles } from './files.ts'
import { openLookups } from './lookups.ts'
import type { Lookups } from './lookups.ts'

function setSecurityHeaders(response: ServerResponse): void {
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'same-origin')
  response.setHeader('X-Frame-Options', 'DENY')
}

/** The API and `root`'s files on one HTTP server. */
export function createStaticServer(root: string, accounts: Accounts, lookups: Lookups): Server {
  const api = createApi(accounts)
  const files = openFiles(root)
  return createServer((request, response) => {
    setSecurityHeaders(response)
    if (lookups.handle(request, response)) return
    api(request, response, () => files(request, response))
  })
}

function readPort(value: string | undefined): number {
  if (value === undefined || value.trim() === '') return 4173
  const port = Number(value)
  return Number.isInteger(port) && port >= 0 && port <= 65535 ? port : 4173
}

async function main(): Promise<void> {
  const port = readPort(process.env.PORT)
  const host = process.env.HOST || '127.0.0.1'
  const dataPath = process.env.BACKLOG_DATA || 'data/backlog.db'
  const root = fileURLToPath(new URL('../dist', import.meta.url))
  const accounts = openAccounts(dataPath)
  const lookups = openLookups(join(dirname(dataPath), 'lookups'))
  const server = createStaticServer(root, accounts, lookups)
  let stopping = false
  const stop = () => {
    if (stopping) return
    stopping = true
    server.close(() => {
      accounts.close()
      lookups.close()
      process.exit(0)
    })
    server.closeIdleConnections()
  }
  process.on('SIGTERM', stop)
  process.on('SIGINT', stop)
  server.on('error', (error) => {
    console.error(error)
    accounts.close()
    process.exit(1)
  })
  server.listen(port, host, () => {
    const address = server.address()
    const shownPort = typeof address === 'object' && address !== null ? address.port : port
    console.log(`Listening on http://${host}:${shownPort}`)
  })
}

if (process.argv[1] !== undefined && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  void main()
}
