import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import sharp from 'sharp'
import { isStorePicture, SHAPES, type Shape } from '../src/domain/pictures.ts'

const TIMEOUT_MS = 15_000
const MAX_BYTES = 30 * 1024 * 1024
const MAX_PIXELS = 60_000_000
const TRIES = 3
const QUALITY = 72

export interface Pictures {
  /** A small WebP copy. Throws when the store doesn't answer. */
  get(url: string, shape: Shape): Promise<Buffer>
}

async function download(url: string): Promise<Buffer> {
  let status = 0
  for (let attempt = 1; attempt <= TRIES; attempt += 1) {
    // A redirect could lead anywhere, so none is followed.
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS) })
    if (response.ok && response.body !== null) {
      const chunks: Uint8Array[] = []
      let size = 0
      for await (const chunk of response.body) {
        size += chunk.length
        if (size > MAX_BYTES) throw new Error('The picture is too large')
        chunks.push(chunk)
      }
      return Buffer.concat(chunks)
    }
    status = response.status
    // The Xbox store sometimes fails the first request for a size.
    await new Promise((resolve) => setTimeout(resolve, 300 * attempt))
  }
  throw new Error(`The picture answered ${status}`)
}

/** Fetches each store picture once, and keeps small copies in `folder`. */
export function openPictures(folder: string, fetchPicture: (url: string) => Promise<Buffer> = download): Pictures {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const working = new Map<string, Promise<Buffer>>()
  const originals = new Map<string, Promise<Buffer>>()

  function original(url: string): Promise<Buffer> {
    const known = originals.get(url)
    if (known) return known
    const found = fetchPicture(url)
    originals.set(url, found)
    // Shapes of one picture are asked for close together. After that the copies are enough.
    const forget = () => setTimeout(() => originals.delete(url), 20_000).unref()
    found.then(forget, () => originals.delete(url))
    return found
  }

  async function make(url: string, shape: Shape, path: string): Promise<Buffer> {
    const { width, height } = SHAPES[shape]
    const small = await sharp(await original(url), { limitInputPixels: MAX_PIXELS })
      .resize(width, height, { fit: 'cover', position: shape === 'tall' ? 'attention' : 'centre' })
      .webp({ quality: QUALITY })
      .toBuffer()
    const part = `${path}.${process.pid}.part`
    await writeFile(part, small)
    await rename(part, path)
    return small
  }

  return {
    get(url, shape) {
      if (!isStorePicture(url)) return Promise.reject(new Error('Not a store picture'))
      const key = createHash('sha256').update(`${shape} ${JSON.stringify(SHAPES[shape])} ${QUALITY} ${url}`).digest('hex')
      const known = working.get(key)
      if (known) return known
      const path = join(folder, `${key}.webp`)
      const result = readFile(path).catch(() => make(url, shape, path))
      working.set(key, result)
      const done = () => working.delete(key)
      result.then(done, done)
      return result
    },
  }
}
