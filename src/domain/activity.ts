import { addDays, parseDay, weekday } from './day'
import { statsOf } from './stats.ts'
import type { Day, Game, GameId, Library, Session } from './types'

export const LEVELS: { level: 0 | 1 | 2 | 3 | 4; min: number; label: string }[] = [
  { level: 0, min: 0, label: 'Nothing' },
  { level: 1, min: 1, label: 'Under 30m' },
  { level: 2, min: 30, label: '30m to 1h 30m' },
  { level: 3, min: 90, label: '1h 30m to 3h' },
  { level: 4, min: 180, label: '3h or more' },
]

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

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

function makeCell(day: Day, totals: Map<Day, number>, today: Day): Cell {
  const minutes = totals.get(day) ?? 0
  return { day, minutes, level: levelOf(minutes), future: day > today }
}

function minutesByDay(library: Library): Map<Day, number> {
  const totals = new Map<Day, number>()
  for (const [day, sessions] of statsOf(library).byDay) totals.set(day, sessions.reduce((sum, session) => sum + session.minutes, 0))
  return totals
}

function buildMonths(weeks: (Cell | null)[][]): { label: string; week: number }[] {
  const candidates: { label: string; week: number }[] = []
  weeks.forEach((week, weekIndex) => {
    for (const cell of week) {
      if (cell === null || cell.day.slice(8, 10) !== '01') continue
      const month = Number(cell.day.slice(5, 7))
      candidates.push({ label: MONTH_LABELS[month - 1] ?? '', week: weekIndex })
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
  const totals = gameId === null ? minutesByDay(library) : statsOf(library).byGame.get(gameId)?.byDay ?? new Map<Day, number>()

  const weeks: (Cell | null)[][] = []
  let totalMinutes = 0
  let daysPlayed = 0

  const include = (cell: Cell | null): void => {
    if (cell === null) return
    if (cell.minutes > 0) {
      totalMinutes += cell.minutes
      daysPlayed += 1
    }
  }

  if (range.kind === 'trailing') {
    const start = addDays(today, -weekday(today) - 52 * 7)
    for (let weekIndex = 0; weekIndex < 53; weekIndex += 1) {
      const week: (Cell | null)[] = []
      for (let offset = 0; offset < 7; offset += 1) {
        const day = addDays(start, weekIndex * 7 + offset)
        const cell = makeCell(day, totals, today)
        include(cell)
        week.push(cell)
      }
      weeks.push(week)
    }
  } else {
    const yearText = pad(range.year, 4)
    const first = parseDay(`${yearText}-01-01`)
    const last = parseDay(`${yearText}-12-31`)
    if (!first || !last) return { weeks: [], months: [], totalMinutes: 0, daysPlayed: 0 }
    const start = addDays(first, -weekday(first))
    const endWeekStart = addDays(last, -weekday(last))
    let weekStart = start
    while (weekStart <= endWeekStart) {
      const week: (Cell | null)[] = []
      for (let offset = 0; offset < 7; offset += 1) {
        const day = addDays(weekStart, offset)
        if (day < first || day > last) {
          week.push(null)
        } else {
          const cell = makeCell(day, totals, today)
          include(cell)
          week.push(cell)
        }
      }
      weeks.push(week)
      weekStart = addDays(weekStart, 7)
    }
  }

  return { weeks, months: buildMonths(weeks), totalMinutes, daysPlayed }
}

export function streaks(library: Library, today: Day): { current: number; longest: number } {
  const played = new Set<Day>()
  for (const session of library.sessions) {
    if (session.minutes > 0 && session.day <= today) played.add(session.day)
  }
  const days = [...played].sort()
  let longest = 0
  let run = 0
  let previous: Day | null = null
  for (const day of days) {
    if (previous !== null && addDays(previous, 1) === day) run += 1
    else run = 1
    if (run > longest) longest = run
    previous = day
  }

  let current = 0
  let cursor: Day | null = null
  if (played.has(today)) cursor = today
  else if (played.has(addDays(today, -1))) cursor = addDays(today, -1)
  while (cursor !== null && played.has(cursor)) {
    current += 1
    cursor = addDays(cursor, -1)
  }
  return { current, longest }
}

/** `totals` holds the minutes of each day, as in `statsOf`. */
export function recentDays(totals: Map<Day, number>, today: Day, count: number): Cell[] {
  const cells: Cell[] = []
  for (let offset = count - 1; offset >= 0; offset -= 1) {
    cells.push(makeCell(addDays(today, -offset), totals, today))
  }
  return cells
}

export function yearsPlayed(library: Library, today: Day): number[] {
  const years = new Set<number>()
  for (const session of library.sessions) years.add(Number(session.day.slice(0, 4)))
  years.add(Number(today.slice(0, 4)))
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
