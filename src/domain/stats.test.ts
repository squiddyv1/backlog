import { describe, expect, it } from 'vitest'
import { toDay } from './day'
import { reduce } from './library'
import { sampleLibrary } from './sample'
import { statsOf, totalMinutes } from './stats'

const today = toDay(new Date(2026, 11, 22))

describe('stats', () => {
  it('agrees with counting each number on its own', () => {
    const library = sampleLibrary(today)
    const { byGame, byDay } = statsOf(library)
    for (const game of library.games) {
      const own = library.sessions.filter(session => session.gameId === game.id)
      expect(byGame.get(game.id)?.minutes ?? 0).toBe(own.reduce((sum, session) => sum + session.minutes, 0))
      expect(byGame.get(game.id)?.last).toBe(own.map(session => session.day).sort().at(-1))
    }
    expect([...byDay.values()].flat()).toHaveLength(library.sessions.length)
  })

  it('counts again after a session changes, and not after a note changes', () => {
    const library = sampleLibrary(today)
    const [game] = library.games
    if (!game) throw new Error('The sample needs games')
    const noted = reduce(library, { type: 'edit', id: game.id, patch: { note: 'Here' } }, 1, () => 'n')
    expect(statsOf(noted)).toBe(statsOf(library))
    const logged = reduce(library, { type: 'log', target: { kind: 'existing', game }, day: today, minutes: 30, progress: null }, 1, () => 'n')
    expect((statsOf(logged).byGame.get(game.id)?.minutes ?? 0) - (statsOf(library).byGame.get(game.id)?.minutes ?? 0)).toBe(30)
    const [, other] = library.games
    if (!other) throw new Error('The sample needs two games')
    expect(statsOf(logged).byGame.get(other.id)).toBe(statsOf(library).byGame.get(other.id))
  })

  it('adds playedBefore with and without stats', () => {
    const library = sampleLibrary(today)
    const [base] = library.games
    if (!base) throw new Error('The sample needs games')
    const game = { ...base, playedBefore: 30 }
    expect(totalMinutes(game, undefined)).toBe(30)
    expect(totalMinutes(game, { minutes: 45, last: today, byDay: new Map(), sessions: [] })).toBe(75)
  })
})
