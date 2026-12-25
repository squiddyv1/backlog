import { describe, expect, it } from 'vitest'
import { streaks } from './activity'
import { decode, encode } from './codec'
import { addDays, parseDay } from './day'
import { sampleLibrary } from './sample'
import { STATUSES, type Day } from './types'

function day(text: string): Day {
  const parsed = parseDay(text)
  if (parsed === null) throw new Error(`Bad test day: ${text}`)
  return parsed
}

describe('sampleLibrary', () => {
  const today = day('2026-12-22')

  it('is deterministic for the same day', () => {
    const first = sampleLibrary(today)
    const second = sampleLibrary(today)
    expect(second).toEqual(first)
  })

  it('passes decode(encode(x))', () => {
    const library = sampleLibrary(today)
    expect(decode(encode(library))).toEqual(library)
  })

  it('has 14 real games across all four statuses', () => {
    const library = sampleLibrary(today)
    expect(library.games).toHaveLength(14)
    expect(new Set(library.games.map(game => game.status))).toEqual(new Set(STATUSES))
    for (const game of library.games) {
      expect(game.title.trim().length).toBeGreaterThan(0)
      expect(game.platform.trim().length).toBeGreaterThan(0)
      expect(game.note.trim().length).toBeGreaterThan(0)
      expect(game.progress).toBeGreaterThanOrEqual(0)
      expect(game.progress).toBeLessThanOrEqual(100)
    }
  })

  it('has about 13 months of sessions including today and yesterday', () => {
    const library = sampleLibrary(today)
    const days = new Set(library.sessions.map(session => session.day))
    expect(days.has(today)).toBe(true)
    expect(days.has(addDays(today, -1))).toBe(true)
    expect(days.has(addDays(today, -396))).toBe(true)
    expect(library.sessions.length).toBeGreaterThan(100)
    for (const session of library.sessions) {
      expect(session.day <= today).toBe(true)
      expect(session.day >= addDays(today, -396)).toBe(true)
    }
    const result = streaks(library, today)
    expect(result.current).toBeGreaterThanOrEqual(10)
    expect(result.longest).toBeGreaterThanOrEqual(10)
    const played = new Set(library.sessions.map(session => session.gameId))
    for (const game of library.games) {
      if (game.status !== 'next') expect(played.has(game.id)).toBe(true)
    }
  })

  it('has beaten games, playedBefore and up-next games with known lengths', () => {
    const library = sampleLibrary(today)
    const beaten = library.games.filter(game => game.status === 'beaten')
    expect(beaten.length).toBeGreaterThanOrEqual(2)
    expect(library.games.some(game => game.playedBefore > 0)).toBe(true)
    const next = library.games.filter(game => game.status === 'next')
    expect(next.length).toBeGreaterThan(0)
    for (const game of next) {
      expect(game.length.kind).toBe('known')
      if (game.length.kind === 'known') expect(game.length.minutes).toBeGreaterThan(0)
    }
  })
})
