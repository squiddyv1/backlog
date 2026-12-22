import { describe, expect, it } from 'vitest'
import { parseDay } from './day'
import { combine, emptyLibrary, lastPlayed, minutesByGame, rebase, recentlyPlayed, reduce, revert, shelf, takeOff } from './library'
import type { Day, Game, GameId, Library, Session, SessionId } from './types'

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

function makeGame(id: string, title: string, overrides: Partial<Game> = {}): Game {
  return {
    id: gid(id),
    title,
    platform: '',
    status: 'playing',
    progress: 0,
    note: '',
    art: { kind: 'auto' },
    addedAt: 0,
    beatenAt: null,
    ...overrides,
  }
}

function makeSession(id: string, gameId: string, dayText: string, minutes: number, loggedAt: number): Session {
  return { id: sid(id), gameId: gid(gameId), day: day(dayText), minutes, loggedAt }
}

function sequenceIds(): () => string {
  let next = 0
  return () => {
    next += 1
    return `id-${next}`
  }
}

function onlyGame(library: Library): Game {
  const [game] = library.games
  if (!game) throw new Error('Expected a game')
  return game
}

describe('reduce add', () => {
  it('starts with an empty version 1 library', () => {
    expect(emptyLibrary).toEqual({ version: 1, games: [], sessions: [] })
  })

  it('creates an up-next game', () => {
    const library = reduce(emptyLibrary, { type: 'add', title: '  Hades  ' }, 1000, sequenceIds())
    expect(library.games).toEqual([
      {
        id: 'id-1',
        title: 'Hades',
        platform: '',
        status: 'next',
        progress: 0,
        note: '',
        art: { kind: 'auto' },
        addedAt: 1000,
        beatenAt: null,
      },
    ])
    expect(library.sessions).toEqual([])
  })

  it('ignores duplicate titles ignoring case and outer spaces', () => {
    const first = reduce(emptyLibrary, { type: 'add', title: 'Hades' }, 1000, sequenceIds())
    const again = reduce(first, { type: 'add', title: '  hADES  ' }, 2000, sequenceIds())
    expect(again).toBe(first)
    expect(again.games).toHaveLength(1)
  })

  it('ignores blank titles', () => {
    const library = reduce(emptyLibrary, { type: 'add', title: '   ' }, 1000, sequenceIds())
    expect(library.games).toEqual([])
  })

})

describe('reduce log', () => {
  it('creates a playing game and one session for a new title', () => {
    const library = reduce(
      emptyLibrary,
      {
        type: 'log',
        target: { kind: 'new', title: ' Hades ' },
        day: day('2026-12-20'),
        minutes: 45,
        progress: 30,
      },
      1000,
      sequenceIds(),
    )
    expect(library.games).toEqual([
      {
        id: 'id-1',
        title: 'Hades',
        platform: '',
        status: 'playing',
        progress: 30,
        note: '',
        art: { kind: 'auto' },
        addedAt: 1000,
        beatenAt: null,
      },
    ])
    expect(library.sessions).toEqual([
      {
        id: 'id-2',
        gameId: 'id-1',
        day: day('2026-12-20'),
        minutes: 45,
        loggedAt: 1000,
      },
    ])
  })

  it('reuses an existing title for a new target', () => {
    let library = reduce(emptyLibrary, { type: 'add', title: 'Hades' }, 100, sequenceIds())
    const game = onlyGame(library)
    let nextCount = 1
    const nextIds = (): string => {
      nextCount += 1
      return `id-${nextCount}`
    }
    library = reduce(
      library,
      { type: 'log', target: { kind: 'new', title: ' hades ' }, day: day('2026-12-20'), minutes: 30, progress: null },
      200,
      nextIds,
    )
    expect(library.games).toHaveLength(1)
    expect(onlyGame(library).id).toBe(game.id)
    expect(onlyGame(library).status).toBe('playing')
    expect(library.sessions).toEqual([
      { id: 'id-2', gameId: game.id, day: day('2026-12-20'), minutes: 30, loggedAt: 200 },
    ])
  })

  it('moves next and shelved games to playing but leaves beaten games beaten', () => {
    let library = reduce(emptyLibrary, { type: 'add', title: 'Next' }, 1, sequenceIds())
    let game = onlyGame(library)
    library = reduce(
      library,
      { type: 'log', target: { kind: 'existing', game }, day: day('2026-12-20'), minutes: 20, progress: null },
      2,
      sequenceIds(),
    )
    expect(onlyGame(library).status).toBe('playing')

    library = reduce(library, { type: 'add', title: 'Shelved' }, 3, sequenceIds())
    const shelved = library.games.find(item => item.title === 'Shelved')
    if (!shelved) throw new Error('Expected shelved game')
    library = reduce(library, { type: 'edit', id: shelved.id, patch: { status: 'shelved' } }, 4, sequenceIds())
    library = reduce(
      library,
      {
        type: 'log',
        target: { kind: 'existing', game: library.games.find(item => item.id === shelved.id) ?? shelved },
        day: day('2026-12-21'),
        minutes: 30,
        progress: null,
      },
      5,
      sequenceIds(),
    )
    expect(library.games.find(item => item.id === shelved.id)?.status).toBe('playing')

    library = reduce(library, { type: 'add', title: 'Beaten' }, 6, sequenceIds())
    const beaten = library.games.find(item => item.title === 'Beaten')
    if (!beaten) throw new Error('Expected beaten game')
    library = reduce(library, { type: 'edit', id: beaten.id, patch: { status: 'beaten' } }, 7, sequenceIds())
    library = reduce(
      library,
      {
        type: 'log',
        target: { kind: 'existing', game: library.games.find(item => item.id === beaten.id) ?? beaten },
        day: day('2026-12-22'),
        minutes: 15,
        progress: null,
      },
      8,
      sequenceIds(),
    )
    expect(library.games.find(item => item.id === beaten.id)?.status).toBe('beaten')
    expect(library.games.find(item => item.id === beaten.id)?.progress).toBe(100)
  })

  it('adds a session for minutes, sets progress, and clamps progress', () => {
    let library = reduce(emptyLibrary, { type: 'add', title: 'Hades' }, 1, sequenceIds())
    const game = onlyGame(library)
    library = reduce(
      library,
      { type: 'log', target: { kind: 'existing', game }, day: day('2026-12-20'), minutes: 30, progress: 42.6 },
      100,
      sequenceIds(),
    )
    expect(onlyGame(library).progress).toBe(43)
    expect(library.sessions).toHaveLength(1)

    library = reduce(
      library,
      { type: 'log', target: { kind: 'existing', game: onlyGame(library) }, day: day('2026-12-21'), minutes: null, progress: 150 },
      200,
      sequenceIds(),
    )
    expect(onlyGame(library).progress).toBe(100)
    expect(library.sessions).toHaveLength(1)

    library = reduce(
      library,
      { type: 'log', target: { kind: 'existing', game: onlyGame(library) }, day: day('2026-12-22'), minutes: 25, progress: -5 },
      300,
      sequenceIds(),
    )
    expect(onlyGame(library).progress).toBe(0)
    expect(library.sessions).toHaveLength(2)
    expect(library.sessions.map(session => session.minutes)).toEqual([30, 25])
  })
})

describe('reduce edit and removal', () => {
  it('marks beaten as 100 unless progress is patched, and clamps and rounds progress', () => {
    let library = reduce(emptyLibrary, { type: 'edit', id: gid('missing'), patch: { note: 'x' } }, 1, sequenceIds())
    expect(library).toBe(emptyLibrary)

    library = reduce(emptyLibrary, { type: 'add', title: 'Hades' }, 1, sequenceIds())
    const game = onlyGame(library)
    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'beaten' } }, 2, sequenceIds())
    expect(onlyGame(library).progress).toBe(100)

    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'beaten', progress: 50.4 } }, 3, sequenceIds())
    expect(onlyGame(library).progress).toBe(50)

    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'playing' } }, 4, sequenceIds())
    library = reduce(library, { type: 'edit', id: game.id, patch: { progress: 42.6 } }, 5, sequenceIds())
    expect(onlyGame(library).progress).toBe(43)
    library = reduce(library, { type: 'edit', id: game.id, patch: { progress: -10 } }, 6, sequenceIds())
    expect(onlyGame(library).progress).toBe(0)
    library = reduce(library, { type: 'edit', id: game.id, patch: { progress: 999 } }, 7, sequenceIds())
    expect(onlyGame(library).progress).toBe(100)
  })

  it('records when a game was beaten and clears it when the status changes', () => {
    let library = reduce(emptyLibrary, { type: 'add', title: 'Hades' }, 1, sequenceIds())
    const game = onlyGame(library)
    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'beaten' } }, 10, sequenceIds())
    expect(onlyGame(library).beatenAt).toBe(10)
    library = reduce(library, { type: 'edit', id: game.id, patch: { note: 'Done' } }, 20, sequenceIds())
    expect(onlyGame(library).beatenAt).toBe(10)
    library = reduce(library, { type: 'log', target: { kind: 'existing', game: onlyGame(library) }, day: day('2026-12-22'), minutes: 30, progress: null }, 30, sequenceIds())
    expect(onlyGame(library).status).toBe('beaten')
    expect(onlyGame(library).beatenAt).toBe(10)
    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'playing' } }, 40, sequenceIds())
    expect(onlyGame(library).beatenAt).toBeNull()
    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'shelved' } }, 50, sequenceIds())
    expect(onlyGame(library).beatenAt).toBeNull()
    library = reduce(library, { type: 'edit', id: game.id, patch: { status: 'beaten' } }, 60, sequenceIds())
    expect(onlyGame(library).beatenAt).toBe(60)
  })

  it('updates fields and ignores blank titles', () => {
    let library = reduce(emptyLibrary, { type: 'add', title: 'Hades' }, 1, sequenceIds())
    const game = onlyGame(library)
    library = reduce(
      library,
      { type: 'edit', id: game.id, patch: { title: '   ', platform: 'Switch', note: 'Good run' } },
      2,
      sequenceIds(),
    )
    expect(onlyGame(library)).toMatchObject({
      title: 'Hades',
      platform: 'Switch',
      note: 'Good run',
    })
    library = reduce(library, { type: 'edit', id: game.id, patch: { title: '  Celeste  ' } }, 3, sequenceIds())
    expect(onlyGame(library).title).toBe('Celeste')
  })

  it('removes a game with its sessions and removes single sessions', () => {
    let library: Library = {
      version: 1,
      games: [makeGame('g1', 'Hades'), makeGame('g2', 'Celeste')],
      sessions: [
        makeSession('s1', 'g1', '2026-12-20', 30, 1),
        makeSession('s2', 'g2', '2026-12-21', 45, 2),
      ],
    }
    library = reduce(library, { type: 'removeSession', id: sid('s2') }, 3, sequenceIds())
    expect(library.sessions.map(session => session.id)).toEqual(['s1'])
    expect(library.games).toHaveLength(2)

    library = reduce(library, { type: 'removeGame', id: gid('g1') }, 4, sequenceIds())
    expect(library.games.map(game => game.id)).toEqual(['g2'])
    expect(library.sessions).toEqual([])
  })

  it('replaces the library', () => {
    const replacement: Library = { version: 1, games: [makeGame('g1', 'Hades')], sessions: [] }
    expect(reduce(emptyLibrary, { type: 'replace', library: replacement }, 1, sequenceIds())).toBe(replacement)
  })
})

describe('library summaries', () => {
  const library: Library = {
    version: 1,
    games: [
      makeGame('g1', 'Hades', { addedAt: 100 }),
      makeGame('g2', 'Celeste', { addedAt: 200 }),
      makeGame('g3', 'Never', { addedAt: 300 }),
      makeGame('g4', 'Newest never', { addedAt: 400 }),
      makeGame('g5', 'Next', { status: 'next', addedAt: 500 }),
      makeGame('g6', 'Beaten', { status: 'beaten', addedAt: 600 }),
      makeGame('g7', 'Shelved old', { status: 'shelved', addedAt: 700 }),
      makeGame('g8', 'Shelved new', { status: 'shelved', addedAt: 800 }),
    ],
    sessions: [
      makeSession('s1', 'g1', '2026-12-20', 30, 100),
      makeSession('s2', 'g1', '2026-12-22', 45, 200),
      makeSession('s3', 'g2', '2026-12-21', 60, 150),
      makeSession('s4', 'g2', '2026-12-21', 15, 160),
    ],
  }

  it('sums minutes and finds last played days', () => {
    const minutes = minutesByGame(library)
    expect(minutes.get(gid('g1'))).toBe(75)
    expect(minutes.get(gid('g2'))).toBe(75)
    expect(minutes.get(gid('g3'))).toBe(0)
    const last = lastPlayed(library)
    expect(last.get(gid('g1'))).toBe(day('2026-12-22'))
    expect(last.get(gid('g2'))).toBe(day('2026-12-21'))
    expect(last.has(gid('g3'))).toBe(false)
  })

  it('sorts shelves by status rules', () => {
    expect(shelf(library, 'playing').map(game => game.id)).toEqual(['g1', 'g2', 'g4', 'g3'])
    expect(shelf(library, 'next').map(game => game.id)).toEqual(['g5'])
    expect(shelf(library, 'beaten').map(game => game.id)).toEqual(['g6'])
    expect(shelf(library, 'shelved').map(game => game.id)).toEqual(['g8', 'g7'])
  })
})

describe('revert', () => {
  const before: Library = {
    version: 1,
    games: [makeGame('g1', 'Hades', { progress: 20 })],
    sessions: [makeSession('s1', 'g1', '2026-12-20', 30, 1)],
  }

  it('undoes a log and keeps a note written afterwards', () => {
    const target = { kind: 'existing', game: makeGame('g1', 'Hades') } as const
    const after = reduce(before, { type: 'log', target, day: day('2026-12-22'), minutes: 60, progress: 50 }, 2, () => 's2')
    const current = reduce(after, { type: 'edit', id: gid('g1'), patch: { note: 'At the boss' } }, 3, () => 'x')
    const undone = revert(current, before, after)
    expect(undone.games).toEqual([{ ...before.games[0], note: 'At the boss' }])
    expect(undone.sessions).toEqual(before.sessions)
  })

  it('brings back a removed game with its sessions', () => {
    const after = reduce(before, { type: 'removeGame', id: gid('g1') }, 2, () => 'x')
    expect(revert(after, before, after)).toEqual(before)
  })

  it('keeps a new game that was played again since', () => {
    const ids = sequenceIds()
    const today = day('2026-12-22')
    const log = { type: 'log', target: { kind: 'new', title: 'Celeste' }, day: today, minutes: 30, progress: null } as const
    const after = reduce(before, log, 2, ids)
    const current = reduce(after, { ...log, minutes: 60 }, 3, ids)
    const undone = revert(current, before, after)
    expect(undone.games.map(game => game.title)).toEqual(['Hades', 'Celeste'])
    expect(undone.sessions.map(session => session.minutes)).toEqual([30, 60])
  })

  it('undoes a change to beatenAt', () => {
    const beforeBeat = { ...before, games: [makeGame('g1', 'Hades')] }
    const afterBeat = reduce(beforeBeat, { type: 'edit', id: gid('g1'), patch: { status: 'beaten' } }, 10, () => 'x')
    expect(afterBeat.games[0]?.beatenAt).toBe(10)
    const undone = revert(afterBeat, beforeBeat, afterBeat)
    expect(undone.games[0]?.status).toBe('playing')
    expect(undone.games[0]?.beatenAt).toBeNull()
  })

  it('undoes loading a backup', () => {
    const backup: Library = { version: 1, games: [makeGame('g1', 'Portal'), makeGame('g9', 'Doom')], sessions: [] }
    const after = reduce(before, { type: 'replace', library: backup }, 2, () => 'x')
    expect(revert(after, before, after)).toEqual(before)
  })
})

describe('recentlyPlayed', () => {
  it('orders by day played, then by time logged, then unplayed games by newest', () => {
    const library: Library = {
      version: 1,
      games: [
        makeGame('old', 'Old', { addedAt: 1 }),
        makeGame('new', 'New', { addedAt: 9 }),
        makeGame('a', 'Morning'),
        makeGame('b', 'Evening'),
        makeGame('c', 'Backdated'),
      ],
      sessions: [
        makeSession('1', 'a', '2026-12-22', 30, 100),
        makeSession('2', 'b', '2026-12-22', 30, 200),
        makeSession('3', 'c', '2026-12-01', 30, 300),
      ],
    }
    expect(recentlyPlayed(library).map(game => game.title)).toEqual(['Evening', 'Morning', 'Backdated', 'New', 'Old'])
  })
})

describe('take off', () => {
  const library: Library = {
    version: 1,
    games: [makeGame('h', 'Hades'), makeGame('c', 'Celeste')],
    sessions: [
      makeSession('old', 'h', '2026-12-20', 60, 1),
      makeSession('first', 'h', '2026-12-22', 60, 2),
      makeSession('second', 'h', '2026-12-22', 20, 3),
      makeSession('other', 'c', '2026-12-22', 45, 4),
    ],
  }
  const minutes = (from: Library) => from.sessions.map(session => [session.id, session.minutes])
  const off = (from: Library, amount: number) => reduce(from, { type: 'takeOff', id: gid('h'), minutes: amount }, 9, sequenceIds())

  it('takes the newest session first and drops one that reaches zero', () => {
    expect(minutes(off(library, 30))).toEqual([['old', 60], ['first', 50], ['other', 45]])
  })

  it('stops at the last day played', () => {
    expect(minutes(off(library, 600))).toEqual([['old', 60], ['other', 45]])
    expect(takeOff(library, gid('h'), 600)).toMatchObject({ taken: 80, day: '2026-12-22' })
  })

  it('does nothing for a game without time', () => {
    const unplayed: Library = { version: 1, games: [makeGame('h', 'Hades')], sessions: [] }
    expect(off(unplayed, 30)).toBe(unplayed)
  })

  it('can be undone', () => {
    const after = off(library, 30)
    expect(minutes(revert(after, library, after)).sort()).toEqual(minutes(library).sort())
  })
})

describe('rebase', () => {
  const base: Library = {
    version: 1,
    games: [makeGame('h', 'Hades', { progress: 10 }), makeGame('c', 'Celeste')],
    sessions: [makeSession('1', 'h', '2026-12-20', 60, 1)],
  }

  it('keeps what both devices did', () => {
    const phone = reduce(base, { type: 'log', target: { kind: 'existing', game: onlyGame(base) }, day: day('2026-12-22'), minutes: 30, progress: null }, 5, () => 'phone')
    const computer = reduce(base, { type: 'edit', id: gid('h'), patch: { progress: 40, note: 'Elysium' } }, 6, sequenceIds())
    const merged = rebase(computer, base, phone)
    expect(merged.sessions.map(session => session.id)).toEqual(['1', 'phone'])
    expect(merged.games[0]).toMatchObject({ progress: 40, note: 'Elysium' })
  })

  it('removes what this device removed and adds what it added', () => {
    const removed = reduce(base, { type: 'removeGame', id: gid('c') }, 5, sequenceIds())
    const mine = reduce(removed, { type: 'add', title: 'Tunic' }, 6, sequenceIds())
    const theirs = reduce(base, { type: 'add', title: 'Portal' }, 7, () => 'theirs')
    expect(rebase(theirs, base, mine).games.map(game => game.title).sort()).toEqual(['Hades', 'Portal', 'Tunic'])
  })

  it('does not add a change twice when the first answer got lost', () => {
    const mine = reduce(base, { type: 'add', title: 'Tunic' }, 6, sequenceIds())
    expect(rebase(mine, base, mine)).toEqual(mine)
  })
})

describe('combine', () => {
  const computer: Library = {
    version: 1,
    games: [makeGame('h', 'Hades', { progress: 40 })],
    sessions: [makeSession('1', 'h', '2026-12-20', 60, 1)],
  }
  const phone: Library = {
    version: 1,
    games: [makeGame('x', 'hades'), makeGame('t', 'Tunic')],
    sessions: [makeSession('2', 'x', '2026-12-21', 30, 2), makeSession('3', 't', '2026-12-21', 15, 3)],
  }

  it('keeps a game both have as one, with the time of both', () => {
    const both = combine(computer, phone)
    expect(both.games.map(game => [game.title, game.progress])).toEqual([['Hades', 40], ['Tunic', 0]])
    expect(minutesByGame(both)).toEqual(new Map([['h', 90], ['t', 15]]))
  })

  it('changes nothing when the same library is added again', () => {
    expect(combine(computer, computer)).toEqual(computer)
  })
})
