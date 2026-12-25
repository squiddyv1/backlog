import { describe, expect, it } from 'vitest'
import { decode, encode } from './codec'
import { parseDay } from './day'
import type { Day, GameId, Library, SessionId } from './types'

function day(text: string): Day {
  const parsed = parseDay(text)
  if (parsed === null) throw new Error(`Bad test day: ${text}`)
  return parsed
}

function gid(value: string): GameId {
  return value as GameId
}

function sid(value: string): SessionId {
  return value as SessionId
}

const validLibrary: Library = {
  version: 1,
  games: [
    {
      id: gid('g1'),
      title: 'Hades',
      platform: 'PC',
      status: 'playing',
      progress: 60,
      note: 'Elysium',
      art: { kind: 'auto' },
      addedAt: 1000,
      beatenAt: null,
      playedBefore: 0,
      length: { kind: 'auto' },
    },
  ],
  sessions: [
    {
      id: sid('s1'),
      gameId: gid('g1'),
      day: day('2026-12-20'),
      minutes: 45,
      loggedAt: 2000,
    },
  ],
  timer: null,
}

type Loose = Record<string, unknown>

function looseGame(overrides: Loose = {}): Loose {
  return {
    id: 'g1',
    title: 'Hades',
    platform: 'PC',
    status: 'playing',
    progress: 60,
    note: 'Elysium',
    art: { kind: 'auto' },
    addedAt: 1000,
    beatenAt: null,
    playedBefore: 0,
    length: { kind: 'auto' },
    ...overrides,
  }
}

function looseSession(overrides: Loose = {}): Loose {
  return {
    id: 's1',
    gameId: 'g1',
    day: '2026-12-20',
    minutes: 45,
    loggedAt: 2000,
    ...overrides,
  }
}

function rawLibrary(games: unknown[], sessions: unknown[], version: unknown = 1, timer?: unknown): string {
  const library = timer === undefined ? { version, games, sessions } : { version, games, sessions, timer }
  return JSON.stringify(library)
}

function without(value: Loose, key: string): Loose {
  const copy = { ...value }
  delete copy[key]
  return copy
}

describe('encode', () => {
  it('pretty-prints JSON', () => {
    const text = encode(validLibrary)
    expect(text).toContain('\n')
    expect(text.startsWith('{\n  "version": 1,')).toBe(true)
    expect(JSON.parse(text)).toEqual(validLibrary)
  })
})

describe('decode', () => {
  it('accepts a valid library and round-trips', () => {
    const text = encode(validLibrary)
    expect(decode(text)).toEqual(validLibrary)
  })

  it('rejects malformed outer values', () => {
    expect(decode('')).toBeNull()
    expect(decode('{')).toBeNull()
    expect(decode('null')).toBeNull()
    expect(decode('[]')).toBeNull()
    expect(decode(JSON.stringify({ version: 2, games: [], sessions: [] }))).toBeNull()
    expect(decode(JSON.stringify({ version: '1', games: [], sessions: [] }))).toBeNull()
    expect(decode(JSON.stringify({ version: 1, games: {}, sessions: [] }))).toBeNull()
    expect(decode(JSON.stringify({ version: 1, games: [], sessions: {} }))).toBeNull()
    expect(decode(JSON.stringify({ version: 1, games: [] }))).toBeNull()
  })

  const noFieldGame = without(looseGame(), 'note')
  const noFieldSession = without(looseSession(), 'loggedAt')

  const cases: [string, string][] = [
    ['game is not an object', rawLibrary([null], [])],
    ['game id wrong type', rawLibrary([looseGame({ id: 42 })], [])],
    ['game id empty', rawLibrary([looseGame({ id: '   ' })], [])],
    ['duplicate game id', rawLibrary([looseGame(), looseGame({ title: 'Celeste' })], [])],
    ['game title wrong type', rawLibrary([looseGame({ title: 7 })], [])],
    ['game title empty', rawLibrary([looseGame({ title: '' })], [])],
    ['game platform wrong type', rawLibrary([looseGame({ platform: 1 })], [])],
    ['game status unknown', rawLibrary([looseGame({ status: 'paused' })], [])],
    ['game progress too high', rawLibrary([looseGame({ progress: 101 })], [])],
    ['game progress negative', rawLibrary([looseGame({ progress: -1 })], [])],
    ['game progress fractional', rawLibrary([looseGame({ progress: 50.5 })], [])],
    ['game progress wrong type', rawLibrary([looseGame({ progress: '50' })], [])],
    ['game note wrong type', rawLibrary([looseGame({ note: null })], [])],
    ['game addedAt wrong type', rawLibrary([looseGame({ addedAt: 'soon' })], [])],
    ['game addedAt negative', rawLibrary([looseGame({ addedAt: -5 })], [])],
    ['game addedAt infinite', rawLibrary([looseGame()], []).replace('"addedAt":1000', '"addedAt":1e999')],
    ['game missing field', rawLibrary([noFieldGame], [])],
    ['session is not an object', rawLibrary([looseGame()], [42])],
    ['session id wrong type', rawLibrary([looseGame()], [looseSession({ id: 4 })])],
    ['session id empty', rawLibrary([looseGame()], [looseSession({ id: '' })])],
    ['duplicate session id', rawLibrary([looseGame()], [looseSession(), looseSession({ loggedAt: 3000 })])],
    ['session gameId unknown', rawLibrary([looseGame()], [looseSession({ gameId: 'g2' })])],
    ['session gameId wrong type', rawLibrary([looseGame()], [looseSession({ gameId: 1 })])],
    ['session day malformed', rawLibrary([looseGame()], [looseSession({ day: '2026-2-3' })])],
    ['session day not real', rawLibrary([looseGame()], [looseSession({ day: '2026-02-30' })])],
    ['session day wrong type', rawLibrary([looseGame()], [looseSession({ day: 20261220 })])],
    ['session minutes zero', rawLibrary([looseGame()], [looseSession({ minutes: 0 })])],
    ['session minutes too high', rawLibrary([looseGame()], [looseSession({ minutes: 1441 })])],
    ['session minutes fractional', rawLibrary([looseGame()], [looseSession({ minutes: 12.5 })])],
    ['session minutes wrong type', rawLibrary([looseGame()], [looseSession({ minutes: '45' })])],
    ['session loggedAt wrong type', rawLibrary([looseGame()], [looseSession({ loggedAt: 'now' })])],
    ['session loggedAt negative', rawLibrary([looseGame()], [looseSession({ loggedAt: -1 })])],
    ['session loggedAt infinite', rawLibrary([looseGame()], [looseSession()]).replace('"loggedAt":2000', '"loggedAt":1e999')],
    ['session missing field', rawLibrary([looseGame()], [noFieldSession])],
    ['one bad session loses nothing', rawLibrary([looseGame()], [looseSession(), looseSession({ id: 's2', minutes: 0 })])],
    ['timer is not an object', rawLibrary([looseGame()], [], 1, 5)],
    ['timer game is unknown', rawLibrary([looseGame()], [], 1, { id: 't1', gameId: 'g2', startedAt: 1000 })],
    ['timer startedAt negative', rawLibrary([looseGame()], [], 1, { id: 't1', gameId: 'g1', startedAt: -1 })],
    ['timer startedAt wrong type', rawLibrary([looseGame()], [], 1, { id: 't1', gameId: 'g1', startedAt: 'now' })],
    ['game playedBefore negative', rawLibrary([looseGame({ playedBefore: -1 })], [])],
    ['game playedBefore fractional', rawLibrary([looseGame({ playedBefore: 1.5 })], [])],
    ['game length zero minutes', rawLibrary([looseGame({ length: { kind: 'known', minutes: 0, foundFor: null } })], [])],
    ['game length wrong kind', rawLibrary([looseGame({ length: { kind: 'minutes', minutes: 60, foundFor: null } })], [])],
  ]

  it('rejects every kind of bad field', () => {
    for (const [name, text] of cases) {
      expect(decode(text), name).toBeNull()
    }
  })

  it('accepts boundary values without clamping', () => {
    const edge = rawLibrary(
      [looseGame({ progress: 100, addedAt: 0 })],
      [looseSession({ minutes: 1440, loggedAt: 0 })],
    )
    expect(decode(edge)).not.toBeNull()
    expect(decode(rawLibrary([looseGame({ progress: 1 })], [looseSession({ minutes: 1 })]))).not.toBeNull()
  })

  it('ignores unknown fields from older backups', () => {
    const text = rawLibrary([{ ...looseGame(), shell: 'berry' }], [looseSession()])
    expect(decode(text)).toEqual(validLibrary)
  })

  it('loads libraries without beatenAt and keeps a valid beatenAt', () => {
    const oldGame = without(looseGame(), 'beatenAt')
    const old = decode(rawLibrary([oldGame], [looseSession()]))
    expect(old?.games[0]?.beatenAt).toBeNull()

    const beaten = decode(rawLibrary([looseGame({ status: 'beaten', beatenAt: 1234 })], []))
    expect(beaten?.games[0]?.beatenAt).toBe(1234)
    expect(decode(rawLibrary([looseGame({ beatenAt: 0 })], []))?.games[0]?.beatenAt).toBe(0)
    expect(decode(rawLibrary([looseGame({ beatenAt: null })], []))?.games[0]?.beatenAt).toBeNull()
  })

  it('rejects a bad beatenAt', () => {
    for (const bad of ['now', -1, 1.5, {}, true]) {
      expect(decode(rawLibrary([looseGame({ beatenAt: bad })], []))).toBeNull()
    }
  })

  it('loads older libraries without timer, playedBefore and length', () => {
    const oldGame = without(without(looseGame(), 'playedBefore'), 'length')
    const old = decode(rawLibrary([oldGame], []))
    expect(old?.timer).toBeNull()
    expect(old?.games[0]?.playedBefore).toBe(0)
    expect(old?.games[0]?.length).toEqual({ kind: 'auto' })
  })

  it('round-trips playedBefore, length and timer', () => {
    const [game] = validLibrary.games
    if (!game) throw new Error('Expected a game')
    const library: Library = {
      ...validLibrary,
      games: [
        {
          ...game,
          playedBefore: 120,
          length: { kind: 'known', minutes: 600, foundFor: 'Hades' },
        },
      ],
      timer: { id: sid('t1'), gameId: gid('g1'), startedAt: 3000 },
    }
    expect(decode(encode(library))).toEqual(library)
  })
})

describe('pictures', () => {
  function withArt(art: unknown): string {
    const game = { id: 'g', title: 'Hades', platform: '', status: 'next', progress: 0, note: '', addedAt: 0, art }
    return JSON.stringify({ version: 1, games: [game], sessions: [] })
  }

  it('looks for a picture when an older library has none', () => {
    expect(decode(withArt(undefined))?.games[0]?.art).toEqual({ kind: 'auto' })
  })

  it('keeps a picture', () => {
    const art = { kind: 'image', url: 'https://example.com/a.jpg', wide: true, foundFor: 'Hades' }
    expect(decode(withArt(art))?.games[0]?.art).toEqual(art)
  })

  it.each([
    ['a script link', { kind: 'image', url: 'javascript:alert(1)', wide: true, foundFor: null }],
    ['no link', { kind: 'image', wide: true, foundFor: null }],
    ['an unknown kind', { kind: 'video' }],
    ['text', 'auto'],
  ])('rejects %s', (_, art) => {
    expect(decode(withArt(art))).toBeNull()
  })
})
