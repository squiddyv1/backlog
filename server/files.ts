import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, relative, sep } from 'node:path'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.woff2', 'font/woff2'],
  ['.json', 'application/json; charset=utf-8'],
  ['.png', 'image/png'],
  ['.ico', 'image/x-icon'],
])
const TEXT = /^(text\/|application\/json|image\/svg)/
/** Smaller answers fit in one packet anyway. */
const WORTH_PACKING = 1000

type Encoding = 'br' | 'gzip'

interface Packed {
  body: Buffer
  encoding: Encoding | null
}

function bestEncoding(request: IncomingMessage): Encoding | null {
  const accepted = String(request.headers['accept-encoding'] ?? '')
  if (/\bbr\b/.test(accepted)) return 'br'
  return /\bgzip\b/.test(accepted) ? 'gzip' : null
}

function pack(body: Buffer, encoding: Encoding, brotliQuality: number): Buffer {
  return encoding === 'br'
    ? brotliCompressSync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: brotliQuality, [constants.BROTLI_PARAM_SIZE_HINT]: body.length } })
    : gzipSync(body)
}

/** Packs an answer that is made on the spot, so it favours speed over size. */
export function packAnswer(request: IncomingMessage, text: string): Packed {
  const body = Buffer.from(text)
  const encoding = body.length < WORTH_PACKING ? null : bestEncoding(request)
  return { body: encoding === null ? body : pack(body, encoding, 4), encoding }
}

interface StaticFile {
  headers: Record<string, string>
  etag: string
  bodies: Map<Encoding | null, Buffer>
}

function readStaticFile(path: string, isAsset: boolean): StaticFile {
  const body = readFileSync(path)
  const type = TYPES.get(extname(path).toLowerCase()) ?? 'application/octet-stream'
  const bodies = new Map<Encoding | null, Buffer>([[null, body]])
  if (TEXT.test(type) && body.length >= WORTH_PACKING) {
    bodies.set('br', pack(body, 'br', 11))
    bodies.set('gzip', pack(body, 'gzip', 11))
  }
  return {
    headers: {
      'Content-Type': type,
      // Names in assets/ carry a hash of what is inside. Anything else is checked on each visit.
      'Cache-Control': isAsset ? 'public, max-age=31536000, immutable' : 'no-cache',
      ...(bodies.size > 1 ? { Vary: 'Accept-Encoding' } : {}),
    },
    etag: `"${createHash('sha256').update(body).digest('base64url').slice(0, 22)}"`,
    bodies,
  }
}

/** Reads and packs every file in `root` once, so a request never touches the disk. A new build needs a restart. */
export function openFiles(root: string): (request: IncomingMessage, response: ServerResponse) => void {
  const files = new Map<string, StaticFile>()
  const entries = existsSync(root) ? readdirSync(root, { recursive: true, withFileTypes: true }) : []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const path = join(entry.parentPath, entry.name)
    const address = `/${relative(root, path).split(sep).join('/')}`
    files.set(address, readStaticFile(path, address.startsWith('/assets/')))
  }
  const index = files.get('/index.html')
  if (index) files.set('/', index)

  function sendText(response: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
    response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Length': String(Buffer.byteLength(message)), ...headers })
    response.end(message)
  }

  return (request, response) => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      request.resume()
      sendText(response, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' })
      return
    }
    let file: StaticFile | undefined
    try {
      file = files.get(decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname))
    } catch {
      // An address that can't be read has no file.
    }
    if (file === undefined) {
      sendText(response, 404, 'Not Found')
      return
    }
    const headers: Record<string, string> = { ...file.headers, ETag: file.etag }
    if (request.headers['if-none-match'] === file.etag) {
      response.writeHead(304, headers)
      response.end()
      return
    }
    const wanted = bestEncoding(request)
    const encoding = file.bodies.has(wanted) ? wanted : null
    const body = file.bodies.get(encoding)
    if (body === undefined) throw new Error('Every file keeps its original')
    if (encoding !== null) headers['Content-Encoding'] = encoding
    response.writeHead(200, { ...headers, 'Content-Length': String(body.length) })
    // Node leaves the body out of an answer to HEAD.
    response.end(body)
  }
}
