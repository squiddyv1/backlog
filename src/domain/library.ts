import { statsOf } from './stats.ts'
import { elapsedMinutes, isForgotten, sessionOf } from './timer.ts'
import type { Action, Day, Game, GameId, Length, Library, Session, SessionId, Status, Target } from './types'

export const emptyLibrary: Library = { version: 1, games: [], sessions: [], timer: null }

export function sameTitle(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase()
}

function clampProgress(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
}

/** A length of nothing means it isn't known. */
function cleanLength(length: Length): Length {
  return length.kind === 'known' && length.minutes < 1 ? { kind: 'auto' } : length
}

function makeGame(title: string, status: Status, now: number, newId: () => string): Game {
  return {
    id: newId() as GameId,
    title,
    platform: '',
    status,
    progress: 0,
    note: '',
    art: { kind: 'auto' },
    addedAt: now,
    beatenAt: null,
    playedBefore: 0,
    length: { kind: 'auto' },
  }
}

/** The game a target points at, among `games` that hold it. A new title that is there already means that game. */
function findOrMake(library: Library, target: Target, now: number, newId: () => string): { game: Game; games: Game[] } | null {
  if (target.kind === 'existing') {
    const game = library.games.find(item => item.id === target.game.id)
    return game === undefined ? null : { game, games: library.games }
  }
  const title = target.title.trim()
  if (title === '') return null
  const known = library.games.find(item => sameTitle(item.title, title))
  if (known !== undefined) return { game: known, games: library.games }
  const game = makeGame(title, 'playing', now, newId)
  return { game, games: [...library.games, game] }
}

const withGame = (games: Game[], updated: Game): Game[] => games.map(item => (item.id === updated.id ? updated : item))

/** Playing a game takes it off the shelf. A beaten one stays beaten. */
function nowPlayed(game: Game): Game {
  return game.status === 'beaten' ? game : { ...game, status: 'playing', beatenAt: null }
}

export function reduce(library: Library, action: Action, now: number, newId: () => string): Library {
  switch (action.type) {
    case 'add': {
      const title = action.title.trim()
      if (title === '') return library
      if (library.games.some(game => sameTitle(game.title, title))) return library
      const game = makeGame(title, action.status ?? 'next', now, newId)
      return { ...library, games: [...library.games, game] }
    }

    case 'log': {
      const found = findOrMake(library, action.target, now, newId)
      if (found === null) return library
      const progress = action.progress !== null ? clampProgress(action.progress) : found.game.progress
      const updated: Game = { ...nowPlayed(found.game), progress }
      const games = withGame(found.games, updated)
      if (action.minutes === null) return { ...library, games }
      const session: Session = { id: newId() as SessionId, gameId: updated.id, day: action.day, minutes: action.minutes, loggedAt: now }
      return { ...library, games, sessions: [...library.sessions, session] }
    }

    case 'takeOff': {
      const result = takeOff(library, action.id, action.minutes)
      return result === null ? library : { ...library, sessions: result.sessions }
    }

    case 'edit': {
      const game = library.games.find(item => item.id === action.id)
      if (!game) return library
      const { patch } = action
      const updated: Game = {
        ...game,
        ...patch,
        title: patch.title?.trim() || game.title,
        progress: clampProgress(patch.progress ?? (patch.status === 'beaten' ? 100 : game.progress)),
        beatenAt: (patch.status ?? game.status) === game.status ? game.beatenAt : patch.status === 'beaten' ? now : null,
        playedBefore: Math.max(0, Math.round(patch.playedBefore ?? game.playedBefore)),
        length: cleanLength(patch.length ?? game.length),
      }
      return { ...library, games: withGame(library.games, updated) }
    }

    case 'removeGame': {
      const games = library.games.filter(game => game.id !== action.id)
      if (games.length === library.games.length) return library
      const sessions = library.sessions.filter(session => session.gameId !== action.id)
      const timer = library.timer?.gameId === action.id ? null : library.timer
      return { ...library, games, sessions, timer }
    }

    case 'removeSession': {
      const sessions = library.sessions.filter(session => session.id !== action.id)
      if (sessions.length === library.sessions.length) return library
      return { ...library, sessions }
    }

    case 'startTimer': {
      const found = findOrMake(library, action.target, now, newId)
      if (found === null) return library
      const running = library.timer
      if (running !== null && (running.gameId === found.game.id || isForgotten(running, now))) return library
      const played = running === null ? null : sessionOf(running, elapsedMinutes(running, now), now)
      const updated = nowPlayed(found.game)
      return {
        ...library,
        games: withGame(found.games, updated),
        sessions: played === null ? library.sessions : [...library.sessions, played],
        timer: { id: newId() as SessionId, gameId: updated.id, startedAt: now },
      }
    }

    case 'stopTimer': {
      if (library.timer === null) return library
      const played = sessionOf(library.timer, action.minutes ?? elapsedMinutes(library.timer, now), now)
      return { ...library, sessions: played === null ? library.sessions : [...library.sessions, played], timer: null }
    }

    case 'discardTimer':
      return library.timer === null ? library : { ...library, timer: null }

    case 'replace':
      return action.library

    default:
      return library
  }
}

/** Takes time off the last day a game was played, newest session first. It never reaches into an earlier day. */
export function takeOff(library: Library, id: GameId, minutes: number): { sessions: Session[]; day: Day; taken: number } | null {
  const stats = statsOf(library).byGame.get(id)
  if (stats === undefined) return null
  const day = stats.last
  let left = minutes
  const kept = new Map<SessionId, number>()
  const newestFirst = stats.sessions.filter(item => item.day === day).sort((a, b) => b.loggedAt - a.loggedAt)
  for (const session of newestFirst) {
    const taken = Math.min(left, session.minutes)
    kept.set(session.id, session.minutes - taken)
    left -= taken
  }
  const sessions = library.sessions.flatMap(item => {
    const rest = kept.get(item.id) ?? item.minutes
    if (rest === 0) return []
    return rest === item.minutes ? item : { ...item, minutes: rest }
  })
  return { sessions, day, taken: minutes - left }
}

function revertFields<T extends object>(current: T, before: T, after: T): T {
  const restored = { ...current }
  for (const key in before) if (before[key] !== after[key]) restored[key] = before[key]
  return restored
}

function revertItems<T extends { id: string }>(current: T[], before: T[], after: T[]): T[] {
  const beforeById = new Map(before.map(item => [item.id, item]))
  const afterById = new Map(after.map(item => [item.id, item]))
  const currentIds = new Set(current.map(item => item.id))
  const kept = current.flatMap(item => {
    const old = beforeById.get(item.id)
    const next = afterById.get(item.id)
    if (next === undefined) return item
    return old === undefined ? [] : revertFields(item, old, next)
  })
  return [...kept, ...before.filter(item => !afterById.has(item.id) && !currentIds.has(item.id))]
}

/** Undoes the step from `before` to `after` and keeps anything that changed since. */
export function revert(current: Library, before: Library, after: Library): Library {
  const sessions = revertItems(current.sessions, before.sessions, after.sessions)
  const games = revertItems(current.games, before.games, after.games)
  const gameIds = new Set(games.map(game => game.id))
  const played = new Set(sessions.map(session => session.gameId))
  const stillPlayed = current.games.filter(game => !gameIds.has(game.id) && played.has(game.id))
  const allGames = [...games, ...stillPlayed]
  const known = new Set(allGames.map(game => game.id))
  const timer = before.timer?.id === after.timer?.id ? current.timer : before.timer
  return {
    version: 1,
    games: allGames,
    sessions: sessions.filter(session => known.has(session.gameId)),
    timer: timer !== null && known.has(timer.gameId) ? timer : null,
  }
}

/** Puts what changed from `base` to `mine` on top of `theirs`. It is an undo of the step the other way. */
export function rebase(theirs: Library, base: Library, mine: Library): Library {
  return revert(theirs, mine, base)
}

/** Adds another library to this one. A game both have, by id or title, stays one game and gets the time of both. */
export function combine(mine: Library, other: Library): Library {
  const games = [...mine.games]
  const idInMine = new Map<GameId, GameId>()
  for (const game of other.games) {
    const same = games.find(item => item.id === game.id || sameTitle(item.title, game.title))
    if (same === undefined) games.push(game)
    // Not added up, because bringing the same games in twice must not double it.
    else if (game.playedBefore > same.playedBefore) games[games.indexOf(same)] = { ...same, playedBefore: game.playedBefore }
    idInMine.set(game.id, same?.id ?? game.id)
  }
  const known = new Set(mine.sessions.map(session => session.id))
  const added = other.sessions.flatMap(session => {
    const gameId = idInMine.get(session.gameId)
    return gameId === undefined || known.has(session.id) ? [] : { ...session, gameId }
  })
  return { version: 1, games, sessions: [...mine.sessions, ...added], timer: mine.timer }
}

/** The open list of the main page. Games being played go by the last day they were played, the rest by when they were added. */
export function shelf(library: Library, status: Status): Game[] {
  const { byGame } = statsOf(library)
  const last = (game: Game) => (status === 'playing' ? byGame.get(game.id)?.last ?? '' : '')
  return library.games.filter(game => game.status === status).sort((a, b) => {
    const dayA = last(a)
    const dayB = last(b)
    if (dayA !== dayB) return dayA < dayB ? 1 : -1
    return dayA === '' ? b.addedAt - a.addedAt : 0
  })
}

/** Every game, the one played last first. Sessions on one day go by when they were logged. Unplayed games come last, newest first. */
export function recentlyPlayed(library: Library): Game[] {
  const latest = new Map<GameId, Session>()
  for (const session of library.sessions) {
    const known = latest.get(session.gameId)
    if (known === undefined || latestFirst(session, known) < 0) latest.set(session.gameId, session)
  }
  return [...library.games].sort((a, b) => {
    const playedA = latest.get(a.id)
    const playedB = latest.get(b.id)
    if (playedA && playedB) return latestFirst(playedA, playedB)
    if (playedA || playedB) return playedA ? -1 : 1
    return b.addedAt - a.addedAt
  })
}

function latestFirst(a: Session, b: Session): number {
  if (a.day !== b.day) return a.day < b.day ? 1 : -1
  return b.loggedAt - a.loggedAt
}
