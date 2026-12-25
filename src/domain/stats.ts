import type { Day, Game, GameId, Library, Session } from './types.ts'

export interface GameStats {
  minutes: number
  last: Day
  byDay: Map<Day, number>
  sessions: Session[]
}

export interface Stats {
  byGame: Map<GameId, GameStats>
  byDay: Map<Day, Session[]>
}

/** All the time in a game, with what was played before the first session here. */
export const totalMinutes = (game: Game, stats: GameStats | undefined): number => (stats?.minutes ?? 0) + game.playedBefore

const known = new WeakMap<Session[], Stats>()
let latest: Stats | null = null

const isSameList = (a: Session[], b: Session[]) => a.length === b.length && a.every((session, index) => session === b[index])

/** Everything the page sums up, counted in one pass and kept until a session changes. */
export function statsOf(library: Library): Stats {
  const ready = known.get(library.sessions)
  if (ready) return ready
  const byGame = new Map<GameId, GameStats>()
  const byDay = new Map<Day, Session[]>()
  for (const session of library.sessions) {
    const { gameId, day, minutes } = session
    const game = byGame.get(gameId)
    if (game === undefined) byGame.set(gameId, { minutes, last: day, byDay: new Map([[day, minutes]]), sessions: [session] })
    else {
      game.minutes += minutes
      if (day > game.last) game.last = day
      game.byDay.set(day, (game.byDay.get(day) ?? 0) + minutes)
      game.sessions.push(session)
    }
    const onDay = byDay.get(day)
    if (onDay === undefined) byDay.set(day, [session])
    else onDay.push(session)
  }
  // A game nobody touched keeps its old object, so its row isn't drawn again.
  for (const [id, game] of byGame) {
    const before = latest?.byGame.get(id)
    if (before && isSameList(before.sessions, game.sessions)) byGame.set(id, before)
  }
  const stats = { byGame, byDay }
  latest = stats
  known.set(library.sessions, stats)
  return stats
}
