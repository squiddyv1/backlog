import { describe, expect, it } from 'vitest'
import { candidates, pickGame, pickReason, WISHES } from './pick'
import type { Game, GameId, Length } from './types'

function game(id: string, options: { addedAt?: number; length?: Length } = {}): Game {
  return {
    id: id as GameId,
    title: id,
    platform: '',
    status: 'next',
    progress: 0,
    note: '',
    art: { kind: 'auto' },
    addedAt: options.addedAt ?? 0,
    beatenAt: null,
    playedBefore: 0,
    length: options.length ?? { kind: 'auto' },
  }
}

function known(minutes: number): Length {
  return { kind: 'known', minutes, foundFor: null }
}

function local(year: number, month: number, day: number): number {
  return new Date(year, month - 1, day, 12).getTime()
}

describe('wishes', () => {
  it('lists the choices in order', () => {
    expect(WISHES).toEqual([
      { wish: 'any', label: 'Anything' },
      { wish: 'evening', label: 'Fits in an evening' },
      { wish: 'weekend', label: 'Fits in a weekend' },
      { wish: 'long', label: 'A long one' },
      { wish: 'waiting', label: 'Waiting longest' },
    ])
  })
})

describe('candidates', () => {
  const games = [
    game('none'),
    game('short', { length: known(300) }),
    game('over', { length: known(301) }),
    game('weekend', { length: known(900) }),
    game('long', { length: known(1800) }),
    game('longer', { length: known(3600) }),
  ]

  it('includes all games for anything and waiting', () => {
    expect(candidates(games, 'any').map((item) => item.id)).toEqual(games.map((item) => item.id))
    expect(candidates(games, 'waiting').map((item) => item.id)).toEqual(games.map((item) => item.id))
  })

  it('fits an evening up to five hours and leaves unknown lengths out', () => {
    expect(candidates(games, 'evening').map((item) => item.id)).toEqual(['short'])
  })

  it('fits a weekend up to fifteen hours, short ones included', () => {
    expect(candidates(games, 'weekend').map((item) => item.id)).toEqual(['short', 'over', 'weekend'])
  })

  it('finds a long one at thirty hours or more', () => {
    expect(candidates(games, 'long').map((item) => item.id)).toEqual(['long', 'longer'])
  })
})

describe('pickGame', () => {
  const now = local(2026, 7, 1)

  it('gives null with no candidates', () => {
    expect(pickGame([game('none')], 'evening', now, () => 0, null)).toBeNull()
  })

  it('picks the oldest first for waiting, then goes on round', () => {
    const a = game('a', { addedAt: local(2026, 3, 1) })
    const b = game('b', { addedAt: local(2026, 5, 1) })
    const c = game('c', { addedAt: local(2026, 6, 1) })
    const games = [c, b, a]
    const noRandom = () => { throw new Error('waiting does not use random') }
    expect(pickGame(games, 'waiting', now, noRandom, null)?.id).toBe('a')
    expect(pickGame(games, 'waiting', now, noRandom, a.id)?.id).toBe('b')
    expect(pickGame(games, 'waiting', now, noRandom, b.id)?.id).toBe('c')
    expect(pickGame(games, 'waiting', now, noRandom, c.id)?.id).toBe('a')
    expect(pickGame(games, 'waiting', now, noRandom, game('x').id)?.id).toBe('a')
    expect(pickGame([a], 'waiting', now, noRandom, a.id)?.id).toBe('a')
  })

  it('picks one of equal weights by the random number and skips the last pick', () => {
    const a = game('a', { addedAt: local(2026, 7, 1) })
    const b = game('b', { addedAt: local(2026, 7, 1) })
    const games = [a, b]
    expect(pickGame(games, 'any', now, () => 0, null)?.id).toBe('a')
    expect(pickGame(games, 'any', now, () => 0.99, null)?.id).toBe('b')
    expect(pickGame(games, 'any', now, () => 0, a.id)?.id).toBe('b')
    expect(pickGame(games, 'any', now, () => 0.99, b.id)?.id).toBe('a')
  })

  it('weights a game by the whole months it has waited', () => {
    const fresh = game('fresh', { addedAt: local(2026, 7, 1) })
    const waited = game('waited', { addedAt: local(2026, 4, 1) })
    const games = [fresh, waited]
    // Weights are 1 and 4, so the cut is at 0.2.
    expect(pickGame(games, 'any', now, () => 0.19, null)?.id).toBe('fresh')
    expect(pickGame(games, 'any', now, () => 0.2, null)?.id).toBe('waited')
    expect(pickGame(games, 'any', now, () => 0.99, null)?.id).toBe('waited')
  })

  it('never weights a game more than twelve times a new one', () => {
    const old = game('old', { addedAt: local(2024, 1, 1) })
    const fresh = game('fresh', { addedAt: local(2026, 7, 1) })
    const games = [old, fresh]
    // Weights are 12 and 1, so the cut is at 12 / 13, about 0.923.
    expect(pickGame(games, 'any', now, () => 0.92, null)?.id).toBe('old')
    expect(pickGame(games, 'any', now, () => 0.93, null)?.id).toBe('fresh')
  })
})

describe('pickReason', () => {
  it('describes a known length in whole hours and the month it was added', () => {
    const now = local(2026, 8, 20)
    const added = local(2026, 7, 1)
    expect(pickReason(game('x', { addedAt: added, length: known(240) }), now))
      .toBe('About 4 hours long, waiting since July.')
  })

  it('rounds a length from an hour and three quarters up to whole hours', () => {
    const now = local(2026, 7, 2)
    const added = local(2026, 7, 1)
    expect(pickReason(game('x', { addedAt: added, length: known(104) }), now))
      .toBe('About an hour long, added this week.')
    expect(pickReason(game('x', { addedAt: added, length: known(105) }), now))
      .toBe('About 2 hours long, added this week.')
  })

  it('leaves the length out when it is unknown', () => {
    const now = local(2026, 8, 20)
    expect(pickReason(game('x', { addedAt: local(2026, 7, 1) }), now)).toBe('Waiting since July.')
  })

  it('counts recent days as this week or weeks', () => {
    const now = local(2026, 7, 20)
    expect(pickReason(game('x', { addedAt: local(2026, 7, 14) }), now)).toBe('Added this week.')
    expect(pickReason(game('x', { addedAt: local(2026, 7, 13) }), now)).toBe('Waiting for a week.')
    expect(pickReason(game('x', { addedAt: local(2026, 7, 6) }), now)).toBe('Waiting for 2 weeks.')
    expect(pickReason(game('x', { addedAt: local(2026, 6, 29) }), now)).toBe('Waiting for 3 weeks.')
  })

  it('adds the year when it is not this year', () => {
    const now = local(2026, 7, 20)
    expect(pickReason(game('x', { addedAt: local(2025, 7, 1) }), now)).toBe('Waiting since July 2025.')
  })
})
