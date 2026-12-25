import { describe, expect, it } from 'vitest'
import { parseDay, weekday } from './day'
import { reviewOf } from './year'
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

function makeGame(id: string, title: string, patch: Partial<Game> = {}): Game {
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
    playedBefore: 0,
    length: { kind: 'auto' },
    ...patch,
  }
}

function makeSession(id: string, gameId: string, dayText: string, minutes: number, loggedAt: number): Session {
  return { id: sid(id), gameId: gid(gameId), day: day(dayText), minutes, loggedAt }
}

function libraryOf(games: Game[], sessions: Session[]): Library {
  return { version: 1, games, sessions, timer: null }
}

describe('reviewOf', () => {
  it('returns an empty review with no empty months occupied', () => {
    const library = libraryOf(
      [makeGame('g1', 'Hades')],
      [makeSession('s1', 'g1', '2025-12-31', 45, 1)],
    )
    const review = reviewOf(library, 2026)
    expect(review.year).toBe(2026)
    expect(review.minutes).toBe(0)
    expect(review.daysPlayed).toBe(0)
    expect(review.gamesPlayed).toBe(0)
    expect(review.games).toEqual([])
    expect(review.months).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0])
    expect(review.busiestMonth).toBeNull()
    expect(review.streak).toBeNull()
    expect(review.biggestDay).toBeNull()
    expect(review.topWeekday).toBeNull()
    expect(review.beaten).toEqual([])
    expect(review.yearBefore).toBe(45)

    const empty = reviewOf(libraryOf([], []), 2026)
    expect(empty.minutes).toBe(0)
    expect(empty.yearBefore).toBe(0)
    expect(empty.months).toHaveLength(12)
  })

  it('sums the year from 1 Jan to 31 Dec, with games, days and the biggest day', () => {
    const library = libraryOf(
      [makeGame('g1', 'Hades'), makeGame('g2', 'Celeste'), makeGame('g3', 'Portal 2')],
      [
        makeSession('s1', 'g1', '2026-01-01', 60, 1),
        makeSession('s2', 'g1', '2026-01-01', 30, 2),
        makeSession('s3', 'g2', '2026-01-01', 30, 3),
        makeSession('s4', 'g1', '2026-03-03', 60, 4),
        makeSession('s5', 'g2', '2026-12-31', 45, 5),
        makeSession('s6', 'g1', '2026-12-31', 15, 6),
        makeSession('s7', 'g3', '2025-12-31', 90, 7),
        makeSession('s8', 'g2', '2024-06-01', 120, 8),
      ],
    )
    const review = reviewOf(library, 2026)
    expect(review.minutes).toBe(240)
    expect(review.daysPlayed).toBe(3)
    expect(review.gamesPlayed).toBe(2)
    expect(review.months).toEqual([120, 0, 60, 0, 0, 0, 0, 0, 0, 0, 0, 60])
    expect(review.busiestMonth).toBe(0)
    expect(review.yearBefore).toBe(90)
    expect(review.games.map(({ game, minutes, days }) => ({ title: game.title, minutes, days }))).toEqual([
      { title: 'Hades', minutes: 165, days: 3 },
      { title: 'Celeste', minutes: 75, days: 2 },
    ])
    expect(review.biggestDay?.day).toBe('2026-01-01')
    expect(review.biggestDay?.minutes).toBe(120)
    expect(review.biggestDay?.games.map((game) => game.title)).toEqual(['Hades', 'Celeste'])
    expect(review.streak).toEqual({ days: 1, from: '2026-01-01', to: '2026-01-01' })
    expect(review.topWeekday).toBe(weekday(day('2026-01-01')))
  })

  it('counts a leap day and its month', () => {
    const library = libraryOf(
      [makeGame('g1', 'Hades')],
      [
        makeSession('s1', 'g1', '2024-02-28', 30, 1),
        makeSession('s2', 'g1', '2024-02-29', 60, 2),
        makeSession('s3', 'g1', '2024-03-01', 30, 3),
      ],
    )
    const leap = reviewOf(library, 2024)
    expect(leap.minutes).toBe(120)
    expect(leap.daysPlayed).toBe(3)
    expect(leap.months[1]).toBe(90)
    expect(leap.months[2]).toBe(30)
    expect(leap.streak).toEqual({ days: 3, from: '2024-02-28', to: '2024-03-01' })
    expect(reviewOf(library, 2025).minutes).toBe(0)
    expect(reviewOf(library, 2025).yearBefore).toBe(120)
  })

  it('keeps a streak inside the year and lets the first of equal runs win', () => {
    const library = libraryOf(
      [makeGame('g1', 'Hades')],
      [
        makeSession('s1', 'g1', '2025-12-31', 30, 1),
        makeSession('s2', 'g1', '2026-01-01', 30, 2),
        makeSession('s3', 'g1', '2026-01-02', 30, 3),
        makeSession('s4', 'g1', '2026-01-05', 30, 4),
        makeSession('s5', 'g1', '2026-01-06', 30, 5),
      ],
    )
    expect(reviewOf(library, 2026).streak).toEqual({ days: 2, from: '2026-01-01', to: '2026-01-02' })
    expect(reviewOf(library, 2025).streak).toEqual({ days: 1, from: '2025-12-31', to: '2025-12-31' })

    const longerLater = libraryOf(
      [makeGame('g1', 'Hades')],
      [
        makeSession('s1', 'g1', '2026-01-01', 30, 1),
        makeSession('s2', 'g1', '2026-01-02', 30, 2),
        makeSession('s3', 'g1', '2026-03-01', 30, 3),
        makeSession('s4', 'g1', '2026-03-02', 30, 4),
        makeSession('s5', 'g1', '2026-03-03', 30, 5),
      ],
    )
    expect(reviewOf(longerLater, 2026).streak).toEqual({ days: 3, from: '2026-03-01', to: '2026-03-03' })
  })

  it('breaks ties by title, first month, first weekday and earliest day', () => {
    const tied = libraryOf(
      [makeGame('gz', 'Zelda'), makeGame('gc', 'Celeste'), makeGame('gh', 'Hades')],
      [
        makeSession('s1', 'gz', '2026-01-01', 60, 1),
        makeSession('s2', 'gc', '2026-01-01', 60, 2),
        makeSession('s3', 'gh', '2026-01-01', 60, 3),
        makeSession('s4', 'gc', '2026-02-01', 60, 4),
      ],
    )
    const review = reviewOf(tied, 2026)
    expect(review.games.map(({ game }) => game.title)).toEqual(['Celeste', 'Hades', 'Zelda'])
    expect(review.busiestMonth).toBe(0)
    expect(review.biggestDay?.day).toBe('2026-01-01')
    expect(review.biggestDay?.minutes).toBe(180)
    expect(review.biggestDay?.games.map((game) => game.title)).toEqual(['Celeste', 'Hades', 'Zelda'])

    const monthTie = libraryOf(
      [makeGame('g1', 'Hades')],
      [
        makeSession('s1', 'g1', '2026-01-01', 60, 1),
        makeSession('s2', 'g1', '2026-02-01', 60, 2),
      ],
    )
    expect(reviewOf(monthTie, 2026).busiestMonth).toBe(0)

    const weekdayTie = libraryOf(
      [makeGame('g1', 'Hades')],
      [
        makeSession('s1', 'g1', '2026-01-04', 60, 1),
        makeSession('s2', 'g1', '2026-01-05', 60, 2),
      ],
    )
    const weekdayReview = reviewOf(weekdayTie, 2026)
    expect(weekday(day('2026-01-04'))).toBe(0)
    expect(weekday(day('2026-01-05'))).toBe(1)
    expect(weekdayReview.topWeekday).toBe(0)

    const busierWeekday = libraryOf(
      [makeGame('g1', 'Hades')],
      [
        makeSession('s1', 'g1', '2026-01-04', 60, 1),
        makeSession('s2', 'g1', '2026-01-05', 90, 2),
      ],
    )
    expect(reviewOf(busierWeekday, 2026).topWeekday).toBe(1)
  })

  it('sorts the games of the biggest day by minutes and title', () => {
    const library = libraryOf(
      [makeGame('g1', 'Hades'), makeGame('g2', 'Celeste'), makeGame('g3', 'Portal 2')],
      [
        makeSession('s1', 'g1', '2026-06-10', 30, 1),
        makeSession('s2', 'g2', '2026-06-10', 90, 2),
        makeSession('s3', 'g3', '2026-06-10', 60, 3),
      ],
    )
    const review = reviewOf(library, 2026)
    expect(review.biggestDay?.day).toBe('2026-06-10')
    expect(review.biggestDay?.minutes).toBe(180)
    expect(review.biggestDay?.games.map((game) => game.title)).toEqual(['Celeste', 'Portal 2', 'Hades'])
  })

  it('leaves playedBefore out of years but counts it in beaten totals', () => {
    const library = libraryOf(
      [
        makeGame('g1', 'Hades', {
          playedBefore: 600,
          beatenAt: new Date(2026, 10, 12, 23, 30).getTime(),
        }),
        makeGame('g2', 'Celeste', {
          playedBefore: 120,
          beatenAt: new Date(2026, 2, 1, 0, 5).getTime(),
        }),
      ],
      [
        makeSession('s1', 'g1', '2025-12-30', 30, 1),
        makeSession('s2', 'g1', '2026-11-11', 60, 2),
      ],
    )
    const review = reviewOf(library, 2026)
    expect(review.minutes).toBe(60)
    expect(review.games[0]?.minutes).toBe(60)
    expect(review.yearBefore).toBe(30)
    expect(review.beaten).toHaveLength(2)
    expect(review.beaten.map(({ game, day, minutes }) => ({ title: game.title, day, minutes }))).toEqual([
      { title: 'Celeste', day: '2026-03-01', minutes: 120 },
      { title: 'Hades', day: '2026-11-12', minutes: 690 },
    ])
  })

  it('uses the local calendar for beaten games and orders them by when they were beaten', () => {
    const library = libraryOf(
      [
        makeGame('g1', 'Hades', { beatenAt: new Date(2026, 0, 1, 0, 1).getTime() }),
        makeGame('g2', 'Celeste', { beatenAt: new Date(2025, 11, 31, 23, 59).getTime() }),
        makeGame('g3', 'Portal 2', { beatenAt: new Date(2026, 11, 31, 23, 59).getTime() }),
        makeGame('g4', 'Still playing', { beatenAt: null }),
      ],
      [],
    )
    const in2026 = reviewOf(library, 2026)
    expect(in2026.beaten.map(({ game, day }) => ({ title: game.title, day }))).toEqual([
      { title: 'Hades', day: '2026-01-01' },
      { title: 'Portal 2', day: '2026-12-31' },
    ])
    const in2025 = reviewOf(library, 2025)
    expect(in2025.beaten.map(({ game, day }) => ({ title: game.title, day }))).toEqual([
      { title: 'Celeste', day: '2025-12-31' },
    ])
  })
})
