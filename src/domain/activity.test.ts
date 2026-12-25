import { describe, expect, it } from 'vitest'
import { activity, levelOf, LEVELS, recentDays, sessionsOn, streaks, yearsPlayed, type Cell } from './activity'
import { statsOf } from './stats'
import { addDays, parseDay, weekday } from './day'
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

function makeGame(id: string, title: string): Game {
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
  }
}

function makeSession(id: string, gameId: string, dayText: string, minutes: number, loggedAt: number): Session {
  return { id: sid(id), gameId: gid(gameId), day: day(dayText), minutes, loggedAt }
}

function findCell(weeks: (Cell | null)[][], target: Day): Cell | null {
  for (const week of weeks) {
    for (const cell of week) {
      if (cell !== null && cell.day === target) return cell
    }
  }
  return null
}

describe('activity levels', () => {
  it('has the contract table and reads it', () => {
    expect(LEVELS).toEqual([
      { level: 0, min: 0, label: 'Nothing' },
      { level: 1, min: 1, label: 'Under 30m' },
      { level: 2, min: 30, label: '30m to 1h 30m' },
      { level: 3, min: 90, label: '1h 30m to 3h' },
      { level: 4, min: 180, label: '3h or more' },
    ])
    expect(levelOf(0)).toBe(0)
    expect(levelOf(1)).toBe(1)
    expect(levelOf(29)).toBe(1)
    expect(levelOf(30)).toBe(2)
    expect(levelOf(89)).toBe(2)
    expect(levelOf(90)).toBe(3)
    expect(levelOf(179)).toBe(3)
    expect(levelOf(180)).toBe(4)
    expect(levelOf(600)).toBe(4)
  })
})

describe('activity', () => {
  const today = day('2026-12-23')
  const library: Library = {
    version: 1,
    games: [makeGame('g1', 'Hades'), makeGame('g2', 'Celeste')],
    sessions: [
      makeSession('s1', 'g1', '2026-12-23', 60, 4),
      makeSession('s2', 'g2', '2026-12-23', 30, 3),
      makeSession('s3', 'g1', '2026-12-20', 20, 2),
      makeSession('s4', 'g1', '2025-11-01', 120, 1),
    ],
    timer: null,
  }

  it('builds 53 trailing columns ending with the current week', () => {
    const result = activity(library, { kind: 'trailing' }, today, null)
    expect(result.weeks).toHaveLength(53)
    for (const week of result.weeks) expect(week).toHaveLength(7)
    const start = addDays(today, -weekday(today) - 52 * 7)
    expect(result.weeks[0]?.[0]?.day).toBe(start)
    expect(weekday(start)).toBe(0)
    const todayCell = result.weeks[52]?.[weekday(today)]
    expect(todayCell?.day).toBe(today)
    expect(todayCell?.minutes).toBe(90)
    expect(todayCell?.level).toBe(3)
    expect(todayCell?.future).toBe(false)
    const tomorrow = result.weeks[52]?.[weekday(today) + 1]
    expect(tomorrow?.day).toBe(addDays(today, 1))
    expect(tomorrow?.future).toBe(true)
    expect(result.totalMinutes).toBe(110)
    expect(result.daysPlayed).toBe(2)
    const older = findCell(result.weeks, day('2026-12-20'))
    expect(older).toMatchObject({ minutes: 20, level: 1, future: false })
    expect(result.months.length).toBeGreaterThan(0)
    for (let index = 0; index < result.months.length - 1; index += 1) {
      const current = result.months[index]
      const next = result.months[index + 1]
      if (current && next) expect(next.week - current.week).toBeGreaterThanOrEqual(3)
    }
  })

  it('filters trailing activity by game', () => {
    const filtered = activity(library, { kind: 'trailing' }, today, gid('g1'))
    expect(filtered.totalMinutes).toBe(80)
    expect(filtered.daysPlayed).toBe(2)
    const found = filtered.weeks[52]?.[weekday(today)]
    expect(found?.minutes).toBe(60)
    expect(findCell(filtered.weeks, day('2026-12-20'))?.minutes).toBe(20)
  })

  it('builds a calendar year with null padding and month labels', () => {
    const leap = activity(
      {
        version: 1,
        games: [makeGame('g1', 'Hades')],
        sessions: [makeSession('s1', 'g1', '2024-02-29', 45, 1)],
        timer: null,
      },
      { kind: 'year', year: 2024 },
      day('2026-12-22'),
      null,
    )
    for (const week of leap.weeks) expect(week).toHaveLength(7)
    const cells: Cell[] = []
    for (const week of leap.weeks) {
      for (const cell of week) {
        if (cell !== null) cells.push(cell)
      }
    }
    expect(cells).toHaveLength(366)
    expect(cells[0]?.day).toBe('2024-01-01')
    expect(cells[cells.length - 1]?.day).toBe('2024-12-31')
    expect(leap.weeks[0]?.[0]).toBeNull()
    expect(leap.totalMinutes).toBe(45)
    expect(leap.daysPlayed).toBe(1)
    expect(findCell(leap.weeks, day('2024-02-29'))?.minutes).toBe(45)
    expect(leap.months.map(month => month.label)).toEqual([
      'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
    ])
    expect(leap.months[0]?.week).toBe(0)
  })

  it('marks future days in the current calendar year', () => {
    const result = activity(
      { version: 1, games: [], sessions: [], timer: null },
      { kind: 'year', year: 2026 },
      day('2026-12-22'),
      null,
    )
    expect(findCell(result.weeks, day('2026-12-22'))?.future).toBe(false)
    expect(findCell(result.weeks, day('2026-12-23'))?.future).toBe(true)
    expect(findCell(result.weeks, day('2026-01-01'))?.future).toBe(false)
    expect(result.totalMinutes).toBe(0)
    expect(result.daysPlayed).toBe(0)
  })
})

describe('streaks', () => {
  function libraryWith(dayTexts: string[]): Library {
    const sessions = dayTexts.map((text, index) => makeSession(`s${index}`, 'g1', text, 30, index))
    return { version: 1, games: [makeGame('g1', 'Hades')], sessions, timer: null }
  }

  it('handles empty and single-day libraries', () => {
    const today = day('2026-12-22')
    expect(streaks({ version: 1, games: [], sessions: [], timer: null }, today)).toEqual({ current: 0, longest: 0 })
    expect(streaks(libraryWith(['2026-12-22']), today)).toEqual({ current: 1, longest: 1 })
  })

  it('keeps the current streak when today is empty but yesterday is not', () => {
    const today = day('2026-12-22')
    expect(streaks(libraryWith(['2026-12-20', '2026-12-21']), today)).toEqual({ current: 2, longest: 2 })
    expect(streaks(libraryWith(['2026-12-20']), today)).toEqual({ current: 0, longest: 1 })
  })

  it('counts a day once and tracks the longest run', () => {
    const today = day('2026-12-22')
    const repeated = libraryWith(['2026-12-22', '2026-12-22'])
    expect(streaks(repeated, today)).toEqual({ current: 1, longest: 1 })
    const mixed = libraryWith(
      ['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13', '2026-12-21', '2026-12-22'],
    )
    expect(streaks(mixed, today)).toEqual({ current: 2, longest: 4 })
  })
})

describe('recentDays', () => {
  const daysOf = (library: Library, id: string) => statsOf(library).byGame.get(gid(id))?.byDay ?? new Map<Day, number>()

  const today = day('2026-12-23')
  const library: Library = {
    version: 1,
    games: [makeGame('g1', 'Hades'), makeGame('g2', 'Celeste')],
    sessions: [
      makeSession('s1', 'g1', '2026-12-20', 20, 1),
      makeSession('s2', 'g1', '2026-12-23', 30, 2),
      makeSession('s3', 'g1', '2026-12-23', 60, 3),
      makeSession('s4', 'g2', '2026-12-23', 120, 4),
      makeSession('s5', 'g1', '2026-12-10', 45, 5),
    ],
    timer: null,
  }

  it('returns one cell per day, oldest first, ending today', () => {
    const days = recentDays(daysOf(library, 'g1'), today, 5)
    expect(days).toHaveLength(5)
    expect(days.map(cell => cell.day)).toEqual([
      '2026-12-19',
      '2026-12-20',
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
    ])
    expect(days[days.length - 1]?.day).toBe(today)
    expect(days.every(cell => !cell.future)).toBe(true)
  })

  it('counts only that game and sets levels', () => {
    const days = recentDays(daysOf(library, 'g1'), today, 4)
    expect(days.map(cell => cell.minutes)).toEqual([20, 0, 0, 90])
    expect(days.map(cell => cell.level)).toEqual([1, 0, 0, 3])
    expect(recentDays(daysOf(library, 'g2'), today, 1)[0]?.minutes).toBe(120)
    expect(recentDays(daysOf(library, 'g1'), today, 0)).toEqual([])
  })
})

describe('yearsPlayed and sessionsOn', () => {
  const library: Library = {
    version: 1,
    games: [makeGame('g1', 'Hades'), makeGame('g2', 'Celeste')],
    sessions: [
      makeSession('s1', 'g1', '2026-12-22', 30, 100),
      makeSession('s2', 'g2', '2026-12-22', 45, 300),
      makeSession('s3', 'g1', '2026-12-22', 20, 200),
      makeSession('s4', 'g1', '2026-12-21', 15, 50),
      makeSession('s5', 'g1', '2024-06-01', 60, 10),
    ],
    timer: null,
  }

  it('lists played years newest first with the current year', () => {
    expect(yearsPlayed(library, day('2026-12-22'))).toEqual([2026, 2024])
    expect(yearsPlayed({ version: 1, games: [], sessions: [], timer: null }, day('2026-12-22'))).toEqual([2026])
  })

  it('lists sessions on a day newest logged first and filters by game', () => {
    const all = sessionsOn(library, day('2026-12-22'), null)
    expect(all.map(row => row.session.id)).toEqual(['s2', 's3', 's1'])
    expect(all[0]?.game.title).toBe('Celeste')
    const filtered = sessionsOn(library, day('2026-12-22'), gid('g1'))
    expect(filtered.map(row => row.session.id)).toEqual(['s3', 's1'])
    expect(sessionsOn(library, day('2026-12-21'), null).map(row => row.session.id)).toEqual(['s4'])
  })
})
