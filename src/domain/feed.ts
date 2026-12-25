import { addDays, toDay } from './day.ts'
import { recentlyPlayed } from './library.ts'
import { isStorePicture } from './pictures.ts'
import { statsOf, totalMinutes } from './stats.ts'
import type { Day, Game, GameId, Library } from './types.ts'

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

export function itemDay(item: FeedItem): Day {
  return item.kind === 'played' ? item.day : toDay(new Date(item.at))
}

type IsRecent = (day: Day) => boolean

function playedItems(personId: string, library: Library, isRecent: IsRecent): FeedItem[] {
  const gameById = new Map(library.games.map(game => [game.id, game]))
  const items: FeedItem[] = []
  for (const [day, all] of statsOf(library).byDay) {
    if (!isRecent(day)) continue
    const sessions = all.filter(session => gameById.has(session.gameId))
    if (sessions.length === 0) continue
    const minutes = new Map<GameId, number>()
    for (const session of sessions) minutes.set(session.gameId, (minutes.get(session.gameId) ?? 0) + session.minutes)
    const games = library.games
      .filter(game => minutes.has(game.id))
      .map(game => playedGame(game, minutes.get(game.id) ?? 0))
      .sort((a, b) => b.minutes - a.minutes || a.title.localeCompare(b.title))
    items.push({ kind: 'played', personId, day, at: Math.max(...sessions.map(session => session.loggedAt)), games })
  }
  return items
}

function beatenItems(personId: string, library: Library, isRecent: IsRecent): FeedItem[] {
  const { byGame } = statsOf(library)
  return library.games.flatMap(game => game.beatenAt === null || !isRecent(toDay(new Date(game.beatenAt)))
    ? []
    : { kind: 'beaten' as const, personId, at: game.beatenAt, game: playedGame(game, totalMinutes(game, byGame.get(game.id))) })
}

function addedItems(personId: string, library: Library, isRecent: IsRecent): FeedItem[] {
  const { byGame } = statsOf(library)
  const added = library.games
    .filter(game => {
      const day = toDay(new Date(game.addedAt))
      return isRecent(day) && !byGame.get(game.id)?.byDay.has(day)
    })
    .sort((a, b) => a.addedAt - b.addedAt || a.title.localeCompare(b.title))

  const groups: { from: number; games: Game[] }[] = []
  for (const game of added) {
    const group = groups.at(-1)
    if (group !== undefined && game.addedAt - group.from < HOUR_MS) group.games.push(game)
    else groups.push({ from: game.addedAt, games: [game] })
  }
  return groups.map(({ from, games }) => ({
    kind: 'added',
    personId,
    at: games.at(-1)?.addedAt ?? from,
    games: games.reverse().map(game => playedGame(game, 0)),
  }))
}

export function newestFirst(a: FeedItem, b: FeedItem): number {
  return itemDay(b).localeCompare(itemDay(a)) || b.at - a.at
}

export function feedOf(personId: string, library: Library, today: Day): FeedItem[] {
  const from = addDays(today, -(WINDOW_DAYS - 1))
  const isRecent = (day: Day) => day >= from && day <= today
  return [
    ...playedItems(personId, library, isRecent),
    ...beatenItems(personId, library, isRecent),
    ...addedItems(personId, library, isRecent),
  ].sort(newestFirst)
}

export function personOf(id: string, name: string, library: Library, today: Day): Person {
  const { byGame, byDay } = statsOf(library)
  const week = [0, 1, 2, 3, 4, 5, 6].flatMap(ago => byDay.get(addDays(today, -ago)) ?? [])
  const weekMinutes = week.reduce((sum, session) => sum + session.minutes, 0)
  const [game] = recentlyPlayed(library)
  const stats = game && byGame.get(game.id)
  return { id, name, weekMinutes, latest: stats ? playedGame(game, stats.byDay.get(stats.last) ?? 0) : null }
}

export function publicLibrary(library: Library): Library {
  return {
    version: 1,
    games: library.games.map(game => ({ ...game, note: '', art: { kind: 'none' as const } })),
    sessions: library.sessions.map(session => ({ ...session })),
    timer: null,
  }
}
