import { addDays, toDay, weekday } from './day'
import { statsOf, totalMinutes } from './stats'
import type { Day, Game, GameId, Library } from './types'

export interface YearGame {
  game: Game
  minutes: number
  days: number
}

export interface YearReview {
  year: number
  minutes: number
  daysPlayed: number
  gamesPlayed: number
  /** Most played first, ties by title. All of them; the page shows the first five. */
  games: YearGame[]
  /** 12 numbers, January first. */
  months: number[]
  /** Index in `months`, or null for an empty year. The first one wins a tie. */
  busiestMonth: number | null
  /** Longest run of days in a row inside this year. The first one wins a tie. */
  streak: { days: number; from: Day; to: Day } | null
  biggestDay: { day: Day; minutes: number; games: Game[] } | null
  /** 0 is Sunday. The weekday with the most minutes. */
  topWeekday: number | null
  /** Games whose `beatenAt` falls in this year by the LOCAL calendar (toDay(new Date(ms))), in the order they were beaten. `minutes` is all the time ever spent in the game (use totalMinutes from stats.ts). */
  beaten: { game: Game; day: Day; minutes: number }[]
  /** Minutes in the year before, to compare with. */
  yearBefore: number
}

function inYear(day: Day, yearText: string): boolean {
  return day.slice(0, 4) === yearText
}

export function reviewOf(library: Library, year: number): YearReview {
  const yearText = String(year).padStart(4, '0')
  const beforeYearText = String(year - 1).padStart(4, '0')
  const gameById = new Map<GameId, Game>(library.games.map((game) => [game.id, game]))
  const months: number[] = Array.from({ length: 12 }, () => 0)
  const weekdayTotals: number[] = Array.from({ length: 7 }, () => 0)
  const byGame = new Map<GameId, { minutes: number; days: Set<Day> }>()
  const byDay = new Map<Day, { minutes: number; games: Map<GameId, number> }>()
  let minutes = 0
  let yearBefore = 0

  for (const session of library.sessions) {
    if (!gameById.has(session.gameId)) continue
    const dayYear = session.day.slice(0, 4)
    if (dayYear === beforeYearText) {
      if (session.minutes > 0) yearBefore += session.minutes
      continue
    }
    if (dayYear !== yearText || session.minutes <= 0) continue

    const amount = session.minutes
    minutes += amount
    const month = Number(session.day.slice(5, 7)) - 1
    months[month] = (months[month] ?? 0) + amount
    const weekdayIndex = weekday(session.day)
    weekdayTotals[weekdayIndex] = (weekdayTotals[weekdayIndex] ?? 0) + amount

    let gameEntry = byGame.get(session.gameId)
    if (gameEntry === undefined) {
      gameEntry = { minutes: 0, days: new Set<Day>() }
      byGame.set(session.gameId, gameEntry)
    }
    gameEntry.minutes += amount
    gameEntry.days.add(session.day)

    let dayEntry = byDay.get(session.day)
    if (dayEntry === undefined) {
      dayEntry = { minutes: 0, games: new Map<GameId, number>() }
      byDay.set(session.day, dayEntry)
    }
    dayEntry.minutes += amount
    dayEntry.games.set(session.gameId, (dayEntry.games.get(session.gameId) ?? 0) + amount)
  }

  const games: YearGame[] = []
  for (const [id, entry] of byGame) {
    const game = gameById.get(id)
    if (game !== undefined) games.push({ game, minutes: entry.minutes, days: entry.days.size })
  }
  games.sort((a, b) => b.minutes - a.minutes || a.game.title.localeCompare(b.game.title) || a.game.id.localeCompare(b.game.id))

  let busiestMonth: number | null = null
  for (let index = 0; index < months.length; index += 1) {
    const value = months[index] ?? 0
    if (value <= 0) continue
    if (busiestMonth === null || value > (months[busiestMonth] ?? 0)) busiestMonth = index
  }

  const days = [...byDay.keys()].sort()
  let streak: YearReview['streak'] = null
  let run = 0
  let runStart: Day | null = null
  let previous: Day | null = null
  for (const day of days) {
    if (previous !== null && addDays(previous, 1) === day) {
      run += 1
    } else {
      run = 1
      runStart = day
    }
    if (streak === null || run > streak.days) {
      streak = { days: run, from: runStart ?? day, to: day }
    }
    previous = day
  }

  let biggestDay: YearReview['biggestDay'] = null
  for (const day of days) {
    const entry = byDay.get(day)
    if (entry === undefined) continue
    if (biggestDay !== null && entry.minutes <= biggestDay.minutes) continue
    const dayGames: { game: Game; minutes: number }[] = []
    for (const [id, gameMinutes] of entry.games) {
      const game = gameById.get(id)
      if (game !== undefined) dayGames.push({ game, minutes: gameMinutes })
    }
    dayGames.sort((a, b) => b.minutes - a.minutes || a.game.title.localeCompare(b.game.title))
    biggestDay = { day, minutes: entry.minutes, games: dayGames.map((item) => item.game) }
  }

  let topWeekday: number | null = null
  for (let index = 0; index < weekdayTotals.length; index += 1) {
    const value = weekdayTotals[index] ?? 0
    if (value <= 0) continue
    if (topWeekday === null || value > (weekdayTotals[topWeekday] ?? 0)) topWeekday = index
  }

  const beatenGames = library.games.flatMap((game) => {
    if (game.beatenAt === null) return []
    const day = toDay(new Date(game.beatenAt))
    if (!inYear(day, yearText)) return []
    return [{ game, day, at: game.beatenAt }]
  })
  beatenGames.sort((a, b) => a.at - b.at || a.game.title.localeCompare(b.game.title))
  const stats = beatenGames.length > 0 ? statsOf(library) : null
  const beaten = beatenGames.map(({ game, day }) => ({
    game,
    day,
    minutes: totalMinutes(game, stats?.byGame.get(game.id)),
  }))

  return {
    year,
    minutes,
    daysPlayed: days.length,
    gamesPlayed: games.length,
    games,
    months,
    busiestMonth,
    streak,
    biggestDay,
    topWeekday,
    beaten,
    yearBefore,
  }
}
