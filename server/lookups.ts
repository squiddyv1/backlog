import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { isShape, isStorePicture, SHAPES } from '../src/domain/pictures.ts'
import { findArt } from './art.ts'
import { packAnswer } from './files.ts'
import { findLength } from './length.ts'
import { openMemory } from './memory.ts'
import { findNames } from './names.ts'
import { openPictures } from './pictures.ts'

const TITLE_LIMIT = 200

export interface Lookups {
  /** Answers when the request is for a game's name or picture, and gives false when it isn't. */
  handle(request: IncomingMessage, response: ServerResponse): boolean
  close(): void
}

/** Names, art and pictures from the game stores. Everything they said is kept in `folder`, which can be thrown away. */
export function openLookups(folder: string): Lookups {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const memory = openMemory(join(folder, 'answers.db'))
  const pictures = openPictures(join(folder, 'pictures'))

  const byTitle = new Map<string, (title: string) => Promise<string>>([
    ['/api/names/steam', memory.remember('steam', (title) => findNames(title, 'steam'))],
    ['/api/names/wikipedia', memory.remember('wikipedia', (title) => findNames(title, 'wikipedia'))],
    ['/api/art', memory.remember('art', async (title) => {
      const found = await findArt(title)
      if (found.match) {
        // The page asks for these next. A failure here shows up when it does.
        const { url, wide } = found.match
        const shapes = wide ? (['band', 'tall', 'wide', 'thumb'] as const) : (['thumb'] as const)
        for (const shape of shapes) pictures.get(url, shape).catch(() => {})
      }
      return found
    })],
    ['/api/length', memory.remember('length', (title) => findLength(title))],
  ])

  function sendJson(request: IncomingMessage, response: ServerResponse, status: number, text: string): void {
    const { body, encoding } = packAnswer(request, text)
    response.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': String(body.length),
      Vary: 'Accept-Encoding',
      'Cache-Control': status === 200 ? 'private, max-age=600' : 'no-store',
      ...(encoding === null ? {} : { 'Content-Encoding': encoding }),
    })
    response.end(body)
  }

  async function answer(find: (title: string) => Promise<string>, url: URL, request: IncomingMessage, response: ServerResponse) {
    const title = url.searchParams.get('title')?.trim() ?? ''
    if (title === '' || title.length > TITLE_LIMIT) {
      sendJson(request, response, 400, JSON.stringify({ error: 'Give a title of 1 to 200 characters.' }))
      return
    }
    let text: string
    try {
      text = await find(title)
    } catch {
      sendJson(request, response, 502, JSON.stringify({ error: 'The game sources did not answer.' }))
      return
    }
    sendJson(request, response, 200, text)
  }

  async function sendPicture(url: URL, request: IncomingMessage, response: ServerResponse) {
    const shape = url.searchParams.get('shape')
    const source = url.searchParams.get('url') ?? ''
    if (!isShape(shape) || !isStorePicture(source)) {
      sendJson(request, response, 400, JSON.stringify({ error: `Give a store picture and one of ${Object.keys(SHAPES).join(', ')}.` }))
      return
    }
    let picture: Buffer
    try {
      picture = await pictures.get(source, shape)
    } catch {
      sendJson(request, response, 502, JSON.stringify({ error: 'The store did not give the picture.' }))
      return
    }
    response.writeHead(200, {
      'Content-Type': 'image/webp',
      'Content-Length': String(picture.length),
      'Cache-Control': 'public, max-age=31536000, immutable',
    })
    response.end(picture)
  }

  return {
    handle(request, response) {
      if (!URL.canParse(request.url ?? '/', 'http://localhost')) return false
      const url = new URL(request.url ?? '/', 'http://localhost')
      const find = byTitle.get(url.pathname)
      if (!find && url.pathname !== '/api/picture') return false
      if (request.method !== 'GET') {
        request.resume()
        response.setHeader('Allow', 'GET')
        sendJson(request, response, 405, JSON.stringify({ error: 'method-not-allowed' }))
        return true
      }
      const work = find ? answer(find, url, request, response) : sendPicture(url, request, response)
      work.catch((error: unknown) => {
        console.error('Lookup failed:', error)
        response.destroy()
      })
      return true
    },
    close: memory.close,
  }
}
