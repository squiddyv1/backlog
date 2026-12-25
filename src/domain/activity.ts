import { DAY_MS, MONTHS, addDays, parseDay, weekday } from './day'
import { statsOf } from './stats.ts'
import type { Day, Game, GameId, Library, Session } from './types'

export const LEVELS: { level: 0 | 1 | 2 | 3 | 4; min: number; label: string }[] = [
  { level: 0, min: 0, label: 'Nothing' },
  { level: 1, min: 1, label: 'Under 30m' },
  { level: 2, min: 30, label: '30m to 1h 30m' },
  { level: 3, min: 90, label: '1h 30m to 3h' },
  { level: 4, min: 180, label: '3h or more' },
]

export type Range = { kind: 'trailing' } | { kind: 'year'; year: number }

export interface Cell {
  day: Day
  minutes: number
  level: 0 | 1 | 2 | 3 | 4
  future: boolean
}

export interface Activity {
  weeks: (Cell | null)[][]
  months: { label: string; week: number }[]
  totalMinutes: number
  daysPlayed: number
}

export function levelOf(minutes: number): 0 | 1 | 2 | 3 | 4 {
  let level: 0 | 1 | 2 | 3 | 4 = 0
  for (const entry of LEVELS) {
    if (minutes >= entry.min) level = entry.level
  }
  return level
}

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0')
}

function makeCell(day: Day, minutes: number, today: Day): Cell {
  return { day, minutes, level: levelOf(minutes), future: day > today }
}

function buildMonths(weeks: (Cell | null)[][]): { label: string; week: number }[] {
  const candidates: { label: string; week: number }[] = []
  weeks.forEach((week, weekIndex) => {
    for (const cell of week) {
      if (cell === null || cell.day.slice(8, 10) !== '01') continue
      const month = Number(cell.day.slice(5, 7))
      candidates.push({ label: MONTHS[month - 1] ?? '', week: weekIndex })
    }
  })
  const result: { label: string; week: number }[] = []
  for (let index = 0; index < candidates.length; index += 1) {
    const current = candidates[index]
    const next = candidates[index + 1]
    if (!current) continue
    if (!next || next.week - current.week >= 3) result.push(current)
  }
  return result
}

export function activity(library: Library, range: Range, today: Day, gameId: GameId | null): Activity {
  const stats = statsOf(library)
  const minutesOn = (day: Day): number => gameId === null
    ? (stats.byDay.get(day) ?? []).reduce((sum, session) => sum + session.minutes, 0)
    : stats.byGame.get(gameId)?.byDay.get(day) ?? 0

  let start = addDays(today, -weekday(today) - 52 * 7)
  let end = addDays(start, 53 * 7 - 1)
  if (range.kind === 'year') {
    const first = parseDay(`${pad(range.year, 4)}-01-01`)
    const last = parseDay(`${pad(range.year, 4)}-12-31`)
    if (!first || !last) return { weeks: [], months: [], totalMinutes: 0, daysPlayed: 0 }
    start = first
    end = last
  }

  const weeks: (Cell | null)[][] = []
  let totalMinutes = 0
  let daysPlayed = 0
  for (let weekStart = addDays(start, -weekday(start)); weekStart <= end; weekStart = addDays(weekStart, 7)) {
    weeks.push([0, 1, 2, 3, 4, 5, 6].map(offset => {
      const day = addDays(weekStart, offset)
      if (day < start || day > end) return null
      const cell = makeCell(day, minutesOn(day), today)
      totalMinutes += cell.minutes
      if (cell.minutes > 0) daysPlayed += 1
      return cell
    }))
  }

  return { weeks, months: buildMonths(weeks), totalMinutes, daysPlayed }
}

export function streaks(library: Library, today: Day): { current: number; longest: number } {
  const days = [...statsOf(library).byDay.keys()].filter(day => day <= today).map(day => Date.parse(day)).sort((a, b) => a - b)
  let longest = 0
  let run = 0
  let previous = NaN
  for (const day of days) {
    run = day - previous === DAY_MS ? run + 1 : 1
    longest = Math.max(longest, run)
    previous = day
  }
  // The last run still counts when nothing is logged yet today.
  return { current: Date.parse(today) - previous <= DAY_MS ? run : 0, longest }
}

/** `totals` holds the minutes of each day, as in `statsOf`. */
export function recentDays(totals: Map<Day, number>, today: Day, count: number): Cell[] {
  const cells: Cell[] = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    const day = addDays(today, -offset)
    cells.push(makeCell(day, totals.get(day) ?? 0, today))
  }
  return cells
}

export function yearsPlayed(library: Library, today: Day): number[] {
  const years = new Set([today, ...statsOf(library).byDay.keys()].map(day => Number(day.slice(0, 4))))
  return [...years].sort((a, b) => b - a)
}

export function sessionsOn(library: Library, day: Day, gameId: GameId | null): { session: Session; game: Game }[] {
  const gameById = new Map(library.games.map(game => [game.id, game]))
  const rows: { session: Session; game: Game }[] = []
  for (const session of statsOf(library).byDay.get(day) ?? []) {
    if (gameId !== null && session.gameId !== gameId) continue
    const game = gameById.get(session.gameId)
    if (!game) continue
    rows.push({ session, game })
  }
  rows.sort((a, b) => b.session.loggedAt - a.session.loggedAt)
  return rows
}
