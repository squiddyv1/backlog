import { describe, expect, it } from 'vitest'
import { addDays, parseDay, toDay } from './day.ts'
import { feedOf, itemDay, personOf, publicLibrary } from './feed.ts'
import type { Day, Game, GameId, Library, Session, SessionId } from './types.ts'

function day(text: string): Day {
  const parsed = parseDay(text)
  if (parsed === null) throw new Error(`Bad test day: ${text}`)
  return parsed
}

function at(dayText: string, hour = 12, minute = 0): number {
  const date = day(dayText)
  return new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)), hour, minute).getTime()
}

function makeGame(id: string, title: string, overrides: Partial<Game> = {}): Game {
  return {
    id: id as GameId,
    title,
    platform: '',
    status: 'playing',
    progress: 0,
    note: '',
    art: { kind: 'auto' },
    addedAt: at('2026-11-01'),
    beatenAt: null,
    playedBefore: 0,
    length: { kind: 'auto' },
    ...overrides,
  }
}

function makeSession(id: string, gameId: string, dayText: string, minutes: number, loggedAt: number): Session {
  return { id: id as SessionId, gameId: gameId as GameId, day: day(dayText), minutes, loggedAt }
}

const today = day('2026-12-22')

describe('feedOf played', () => {
  it('groups a day, sorts games by minutes, and uses the newest loggedAt', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('h', 'Hades', { art: { kind: 'image', url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: true, foundFor: null } }),
        makeGame('c', 'Celeste'),
        makeGame('t', 'Tunic', { art: { kind: 'none' } }),
      ],
      sessions: [
        makeSession('s1', 'h', '2026-12-22', 45, at('2026-12-22', 10)),
        makeSession('s2', 'c', '2026-12-22', 60, at('2026-12-22', 11)),
        makeSession('s3', 't', '2026-12-22', 15, at('2026-12-22', 12)),
        makeSession('s4', 'h', '2026-12-22', 30, at('2026-12-22', 9)),
        makeSession('s5', 'h', '2026-12-21', 20, at('2026-12-21', 10)),
      ],
      timer: null,
    }
    const items = feedOf('p1', library, today)
    const played = items.filter(item => item.kind === 'played')
    expect(played).toEqual([
      {
        kind: 'played',
        personId: 'p1',
        day: day('2026-12-22'),
        at: at('2026-12-22', 12),
        games: [
          { title: 'Hades', minutes: 75, art: { url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: true } },
          { title: 'Celeste', minutes: 60, art: null },
          { title: 'Tunic', minutes: 15, art: null },
        ],
      },
      {
        kind: 'played',
        personId: 'p1',
        day: day('2026-12-21'),
        at: at('2026-12-21', 10),
        games: [{ title: 'Hades', minutes: 20, art: { url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: true } }],
      },
    ])
  })

  it('keeps only the last 30 days and ignores sessions of missing games', () => {
    const library: Library = {
      version: 1,
      games: [makeGame('h', 'Hades')],
      sessions: [
        makeSession('edge', 'h', addDays(today, -29), 30, at(addDays(today, -29))),
        makeSession('old', 'h', addDays(today, -30), 30, at(addDays(today, -30))),
        makeSession('gone', 'missing', '2026-12-22', 30, at('2026-12-22')),
      ],
      timer: null,
    }
    const played = feedOf('p1', library, today).filter(item => item.kind === 'played')
    expect(played).toHaveLength(1)
    expect(played[0]?.kind === 'played' && played[0].day).toBe(addDays(today, -29))
  })
})

describe('feedOf beaten', () => {
  it('carries the total minutes across the library and only the last 30 days', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('h', 'Hades', {
          status: 'beaten',
          beatenAt: at('2026-12-20', 18),
          art: { kind: 'image', url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: true, foundFor: null },
        }),
        makeGame('c', 'Celeste', { status: 'beaten', beatenAt: at('2026-12-21', 18) }),
        makeGame('old', 'Old', { status: 'beaten', beatenAt: at('2026-11-01', 18) }),
        makeGame('playing', 'Playing', { status: 'playing', beatenAt: null }),
      ],
      sessions: [
        makeSession('s1', 'h', '2026-12-20', 60, at('2026-12-20', 10)),
        makeSession('s2', 'h', '2026-11-01', 30, at('2026-11-01', 10)),
      ],
      timer: null,
    }
    const beaten = feedOf('p1', library, today).filter(item => item.kind === 'beaten')
    expect(beaten).toEqual([
      {
        kind: 'beaten',
        personId: 'p1',
        at: at('2026-12-21', 18),
        game: { title: 'Celeste', minutes: 0, art: null },
      },
      {
        kind: 'beaten',
        personId: 'p1',
        at: at('2026-12-20', 18),
        game: { title: 'Hades', minutes: 90, art: { url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: true } },
      },
    ])
  })

  it('counts playedBefore in a beaten item', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('h', 'Hades', {
          status: 'beaten',
          beatenAt: at('2026-12-20', 18),
          playedBefore: 45,
        }),
      ],
      sessions: [makeSession('s1', 'h', '2026-12-20', 60, at('2026-12-20', 10))],
      timer: null,
    }
    const beaten = feedOf('p1', library, today).filter(item => item.kind === 'beaten')
    expect(beaten).toHaveLength(1)
    expect(beaten[0]?.kind === 'beaten' && beaten[0].game.minutes).toBe(105)
  })
})

describe('feedOf added', () => {
  it('groups games added within an hour, leaves out games played that day, and uses 0 minutes', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('a', 'Alpha', { addedAt: at('2026-12-22', 10, 0) }),
        makeGame('b', 'Beta', { addedAt: at('2026-12-22', 10, 30) }),
        makeGame('played', 'Played', { addedAt: at('2026-12-22', 10, 10) }),
        makeGame('c', 'Gamma', { addedAt: at('2026-12-22', 11, 30) }),
        makeGame('old', 'Old', { addedAt: at('2026-11-01', 10) }),
      ],
      sessions: [makeSession('s1', 'played', '2026-12-22', 30, at('2026-12-22', 12))],
      timer: null,
    }
    const items = feedOf('p1', library, today).filter(item => item.kind === 'added')
    expect(items).toEqual([
      {
        kind: 'added',
        personId: 'p1',
        at: at('2026-12-22', 11, 30),
        games: [{ title: 'Gamma', minutes: 0, art: null }],
      },
      {
        kind: 'added',
        personId: 'p1',
        at: at('2026-12-22', 10, 30),
        games: [
          { title: 'Beta', minutes: 0, art: null },
          { title: 'Alpha', minutes: 0, art: null },
        ],
      },
    ])
  })
})

describe('feedOf order', () => {
  it('sorts by day then at, newest first', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('h', 'Hades', { addedAt: at('2026-12-20', 9) }),
        makeGame('c', 'Celeste', { status: 'beaten', beatenAt: at('2026-12-22', 9), addedAt: at('2026-12-19', 9) }),
      ],
      sessions: [
        makeSession('s1', 'h', '2026-12-21', 30, at('2026-12-21', 20)),
        makeSession('s2', 'h', '2026-12-22', 20, at('2026-12-22', 10)),
      ],
      timer: null,
    }
    const items = feedOf('p1', library, today)
    expect(items.map(item => [item.kind, itemDay(item), item.at])).toEqual([
      ['played', '2026-12-22', at('2026-12-22', 10)],
      ['beaten', '2026-12-22', at('2026-12-22', 9)],
      ['played', '2026-12-21', at('2026-12-21', 20)],
      ['added', '2026-12-20', at('2026-12-20', 9)],
      ['added', '2026-12-19', at('2026-12-19', 9)],
    ])
  })
})

describe('personOf', () => {
  it('counts today and the 6 days before and finds the game of the newest session', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('h', 'Hades', {
          art: { kind: 'image', url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: false, foundFor: null },
        }),
        makeGame('c', 'Celeste'),
      ],
      sessions: [
        makeSession('s1', 'h', '2026-12-22', 30, at('2026-12-22', 12)),
        makeSession('s2', 'h', '2026-12-22', 20, at('2026-12-22', 8)),
        makeSession('s3', 'c', '2026-12-21', 40, at('2026-12-21', 12)),
        makeSession('s4', 'c', '2026-12-16', 30, at('2026-12-16', 12)),
        makeSession('s5', 'c', '2026-12-15', 60, at('2026-12-15', 12)),
      ],
      timer: null,
    }
    expect(personOf('p1', 'Kim', library, today)).toEqual({
      id: 'p1',
      name: 'Kim',
      weekMinutes: 120,
      latest: { title: 'Hades', minutes: 50, art: { url: 'https://shared.akamai.steamstatic.com/h.jpg', wide: false } },
    })
  })

  it('uses loggedAt to break a tie on the same day and handles no sessions', () => {
    const library: Library = {
      version: 1,
      games: [makeGame('h', 'Hades'), makeGame('c', 'Celeste')],
      sessions: [
        makeSession('s1', 'h', '2026-12-22', 30, at('2026-12-22', 9)),
        makeSession('s2', 'c', '2026-12-22', 45, at('2026-12-22', 10)),
      ],
      timer: null,
    }
    expect(personOf('p1', 'Kim', library, today).latest?.title).toBe('Celeste')
    expect(personOf('p1', 'Kim', { version: 1, games: [], sessions: [], timer: null }, today)).toEqual({
      id: 'p1',
      name: 'Kim',
      weekMinutes: 0,
      latest: null,
    })
  })
})

describe('publicLibrary', () => {
  it('empties every note without changing the original', () => {
    const library: Library = {
      version: 1,
      games: [makeGame('h', 'Hades', { note: 'At the boss' }), makeGame('c', 'Celeste', { note: '' })],
      sessions: [makeSession('s1', 'h', '2026-12-22', 30, 1)],
      timer: null,
    }
    const shared = publicLibrary(library)
    expect(shared.games.map(game => game.note)).toEqual(['', ''])
    expect(library.games[0]?.note).toBe('At the boss')
    expect(shared.sessions).not.toBe(library.sessions)
  })

  it('gives timer null and does not leak a running timer', () => {
    const timer = { id: 't-secret' as SessionId, gameId: 'h' as GameId, startedAt: 12345 }
    const library: Library = {
      version: 1,
      games: [makeGame('h', 'Hades')],
      sessions: [],
      timer,
    }
    const shared = publicLibrary(library)
    expect(shared.timer).toBeNull()
    expect(JSON.stringify(shared)).not.toContain('t-secret')
    expect(library.timer).toEqual(timer)
  })
})

describe('itemDay', () => {
  it('reads the day of a played item and derives it from at for others', () => {
    const timestamp = at('2026-12-22', 15)
    expect(itemDay({ kind: 'played', personId: 'p', day: day('2026-12-20'), at: timestamp, games: [] })).toBe('2026-12-20')
    expect(itemDay({ kind: 'added', personId: 'p', at: timestamp, games: [] })).toBe('2026-12-22')
    expect(toDay(new Date(timestamp))).toBe('2026-12-22')
  })
})
