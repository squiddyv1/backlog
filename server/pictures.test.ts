import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { isStorePicture } from '../src/domain/pictures'
import { openMemory } from './memory'
import { openPictures } from './pictures'

let folder = ''
beforeEach(() => { folder = mkdtempSync(join(tmpdir(), 'backlog-pictures-')) })
afterEach(() => rmSync(folder, { recursive: true, force: true }))

const URL_OF_ONE = 'https://www.nintendo.com/one.jpg'

describe('pictures', () => {
  it('fetches a picture once and gives small copies, also after a restart', async () => {
    let fetched = 0
    const big = await sharp({ create: { width: 3000, height: 1000, channels: 3, background: '#a33' } }).png().toBuffer()
    const load = async () => { fetched += 1; return big }
    const pictures = openPictures(folder, load)
    const [thumb] = await Promise.all([pictures.get(URL_OF_ONE, 'thumb'), pictures.get(URL_OF_ONE, 'wide'), pictures.get(URL_OF_ONE, 'thumb')])
    expect(await sharp(thumb).metadata()).toMatchObject({ format: 'webp', width: 320, height: 180 })
    await openPictures(folder, load).get(URL_OF_ONE, 'thumb')
    expect(fetched).toBe(1)
  })

  it('tries again after a failure', async () => {
    let fail = true
    const pictures = openPictures(folder, async () => {
      if (fail) throw new Error('down')
      return sharp({ create: { width: 10, height: 10, channels: 3, background: '#000' } }).png().toBuffer()
    })
    await expect(pictures.get(URL_OF_ONE, 'thumb')).rejects.toThrow('down')
    fail = false
    await expect(pictures.get(URL_OF_ONE, 'thumb')).resolves.toBeInstanceOf(Buffer)
  })

  it.each([
    ['https://upload.wikimedia.org/a.png', true],
    ['http://upload.wikimedia.org/a.png', false],
    ['https://127.0.0.1:4173/api/library', false],
    ['https://www.nintendo.com:8443/a.png', false],
    ['https://www.nintendo.com.example.com/a.png', false],
    ['https://www.nintendo.com@localhost/a.png', false],
    ['file:///etc/passwd', false],
  ])('%s from a store: %s', async (url, expected) => {
    expect(isStorePicture(url)).toBe(expected)
    if (!expected) await expect(openPictures(folder).get(url, 'thumb')).rejects.toThrow('Not a store picture')
  })
})

describe('memory', () => {
  it('asks once per title, also after a restart, and forgets failures', async () => {
    let asked = 0
    const find = async (title: string) => {
      asked += 1
      if (asked === 1) throw new Error('down')
      return { title }
    }
    const path = join(folder, 'cache.db')
    const first = openMemory(path)
    const lookup = first.remember('art', find)
    await expect(lookup('Hades')).rejects.toThrow('down')
    expect(await lookup('Hades')).toBe('{"title":"Hades"}')
    expect(await lookup('hades')).toBe('{"title":"Hades"}')
    first.close()
    const again = openMemory(path)
    expect(await again.remember('art', find)('Hades')).toBe('{"title":"Hades"}')
    expect(asked).toBe(2)
    again.close()
  })
})
