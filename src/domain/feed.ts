import { addDays, toDay } from './day.ts'
import { isStorePicture } from './pictures.ts'
import type { Day, Game, Library, Session } from './types.ts'

export interface PlayedGame {
  title: string
  minutes: number
  art: { url: string; wide: boolean } | null
}

export type FeedItem =
  | { kind: 'played'; personId: string; day: Day; at: number; games: PlayedGame[] }
  | { kind: 'beaten'; personId: string; at: number; game: PlayedGame }
  | { kind: 'added'; personId: string; at: number; games: PlayedGame[] }

export interface Person {
  id: string
  name: string
  weekMinutes: number
  latest: PlayedGame | null
}

export interface Activity {
  people: Person[]
  items: FeedItem[]
}

const WINDOW_DAYS = 30
const HOUR_MS = 60 * 60 * 1000

function artOf(game: Game): PlayedGame['art'] {
  // A pasted link can lead anywhere, so other people's browsers never load it.
  return game.art.kind === 'image' && isStorePicture(game.art.url) ? { url: game.art.url, wide: game.art.wide } : null
}

function playedGame(game: Game, minutes: number): PlayedGame {
  return { title: game.title, minutes, art: artOf(game) }
}

function inWindow(day: Day, today: Day): boolean {
  const from = addDays(today, -(WINDOW_DAYS - 1))
  return day >= from && day <= today
}

export function itemDay(item: FeedItem): Day {
  return item.kind === 'played' ? item.day : toDay(new Date(item.at))
}

function playedItems(personId: string, library: Library, today: Day, gameById: Map<string, Game>): FeedItem[] {
  const days = new Map<Day, { at: number; byGame: Map<string, number> }>()
  for (const session of library.sessions) {
    if (!gameById.has(session.gameId)) continue
    if (!inWindow(session.day, today)) continue
    let entry = days.get(session.day)
    if (entry === undefined) {
      entry = { at: session.loggedAt, byGame: new Map() }
      days.set(session.day, entry)
    } else if (session.loggedAt > entry.at) {
      entry.at = session.loggedAt
    }
    entry.byGame.set(session.gameId, (entry.byGame.get(session.gameId) ?? 0) + session.minutes)
  }
  const items: FeedItem[] = []
  for (const [day, entry] of days) {
    const games: PlayedGame[] = []
    for (const [gameId, minutes] of entry.byGame) {
      const game = gameById.get(gameId)
      if (game !== undefined) games.push(playedGame(game, minutes))
    }
    games.sort((a, b) => b.minutes - a.minutes || a.title.localeCompare(b.title))
    if (games.length > 0) items.push({ kind: 'played', personId, day, at: entry.at, games })
  }
  return items
}

function beatenItems(personId: string, library: Library, today: Day, gameById: Map<string, Game>): FeedItem[] {
  const totals = new Map<string, number>()
  for (const session of library.sessions) {
    if (!gameById.has(session.gameId)) continue
    totals.set(session.gameId, (totals.get(session.gameId) ?? 0) + session.minutes)
  }
  const items: FeedItem[] = []
  for (const game of library.games) {
    if (game.beatenAt === null) continue
    if (!inWindow(toDay(new Date(game.beatenAt)), today)) continue
    items.push({
      kind: 'beaten',
      personId,
      at: game.beatenAt,
      game: playedGame(game, (totals.get(game.id) ?? 0) + game.playedBefore),
    })
  }
  return items
}

function addedItems(personId: string, library: Library, today: Day, gameById: Map<string, Game>): FeedItem[] {
  const playedDays = new Map<string, Set<Day>>()
  for (const session of library.sessions) {
    if (!gameById.has(session.gameId)) continue
    let days = playedDays.get(session.gameId)
    if (days === undefined) {
      days = new Set()
      playedDays.set(session.gameId, days)
    }
    days.add(session.day)
  }
  const eligible = library.games
    .filter((game) => {
      const addedDay = toDay(new Date(game.addedAt))
      if (!inWindow(addedDay, today)) return false
      return !playedDays.get(game.id)?.has(addedDay)
    })
    .sort((a, b) => a.addedAt - b.addedAt || a.title.localeCompare(b.title))

  const groups: Game[][] = []
  let start = 0
  while (start < eligible.length) {
    const first = eligible[start]
    if (first === undefined) break
    const group: Game[] = [first]
    let next = start + 1
    while (next < eligible.length) {
      const candidate = eligible[next]
      if (candidate === undefined || candidate.addedAt - first.addedAt >= HOUR_MS) break
      group.push(candidate)
      next += 1
    }
    groups.push(group)
    start = next
  }

  const items: FeedItem[] = []
  for (const group of groups) {
    const newest = group[group.length - 1]
    if (newest === undefined) continue
    const games = [...group].reverse().map(game => playedGame(game, 0))
    items.push({ kind: 'added', personId, at: newest.addedAt, games })
  }
  return items
}

export function feedOf(personId: string, library: Library, today: Day): FeedItem[] {
  const gameById = new Map(library.games.map(game => [game.id, game]))
  const items = [
    ...playedItems(personId, library, today, gameById),
    ...beatenItems(personId, library, today, gameById),
    ...addedItems(personId, library, today, gameById),
  ]
  items.sort((a, b) => {
    const dayA = itemDay(a)
    const dayB = itemDay(b)
    if (dayA !== dayB) return dayA < dayB ? 1 : -1
    return b.at - a.at
  })
  return items
}

export function personOf(id: string, name: string, library: Library, today: Day): Person {
  const gameById = new Map(library.games.map(game => [game.id, game]))
  const weekStart = addDays(today, -6)
  let weekMinutes = 0
  let latestSession: Session | null = null
  for (const session of library.sessions) {
    if (!gameById.has(session.gameId)) continue
    if (session.day >= weekStart && session.day <= today) weekMinutes += session.minutes
    if (
      latestSession === null ||
      session.day > latestSession.day ||
      (session.day === latestSession.day && session.loggedAt > latestSession.loggedAt)
    ) {
      latestSession = session
    }
  }

  let latest: PlayedGame | null = null
  if (latestSession !== null) {
    const game = gameById.get(latestSession.gameId)
    if (game !== undefined) {
      let minutes = 0
      for (const session of library.sessions) {
        if (session.gameId === game.id && session.day === latestSession.day) minutes += session.minutes
      }
      latest = playedGame(game, minutes)
    }
  }

  return { id, name, weekMinutes, latest }
}

export function publicLibrary(library: Library): Library {
  return {
    version: 1,
    games: library.games.map(game => ({ ...game, note: '', art: { kind: 'none' as const } })),
    sessions: library.sessions.map(session => ({ ...session })),
    timer: null,
  }
}
