import type { Action, Day, Game, GameId, Library, Session, SessionId, Status } from './types'

export const emptyLibrary: Library = { version: 1, games: [], sessions: [] }

function titleKey(title: string): string {
  return title.trim().toLowerCase()
}

function clampProgress(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value)))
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
  }
}

export function reduce(library: Library, action: Action, now: number, newId: () => string): Library {
  switch (action.type) {
    case 'add': {
      const title = action.title.trim()
      if (title === '') return library
      const key = title.toLowerCase()
      if (library.games.some(game => titleKey(game.title) === key)) return library
      const game = makeGame(title, action.status ?? 'next', now, newId)
      return { ...library, games: [...library.games, game] }
    }

    case 'log': {
      let baseGames = library.games
      let game: Game | undefined
      if (action.target.kind === 'existing') {
        const targetId = action.target.game.id
        game = library.games.find(item => item.id === targetId)
        if (!game) return library
      } else {
        const title = action.target.title.trim()
        if (title === '') return library
        const key = title.toLowerCase()
        const found = library.games.find(item => titleKey(item.title) === key)
        if (found) {
          game = found
        } else {
          game = makeGame(title, 'playing', now, newId)
          baseGames = [...library.games, game]
        }
      }

      let status: Status = game.status
      if (game.status === 'next' || game.status === 'shelved') status = 'playing'
      const progress = action.progress !== null ? clampProgress(action.progress) : game.progress
      const beatenAt = status === 'beaten' ? game.beatenAt : null
      const updated: Game = { ...game, status, progress, beatenAt }
      const games = baseGames.map(item => (item.id === updated.id ? updated : item))

      let sessions = library.sessions
      if (action.minutes !== null) {
        const session: Session = {
          id: newId() as SessionId,
          gameId: updated.id,
          day: action.day,
          minutes: action.minutes,
          loggedAt: now,
        }
        sessions = [...library.sessions, session]
      }
      return { ...library, games, sessions }
    }

    case 'takeOff': {
      const result = takeOff(library, action.id, action.minutes)
      return result === null ? library : { ...library, sessions: result.sessions }
    }

    case 'edit': {
      const game = library.games.find(item => item.id === action.id)
      if (!game) return library
      const patch = action.patch
      const trimmedTitle = patch.title !== undefined ? patch.title.trim() : game.title
      const title = trimmedTitle === '' ? game.title : trimmedTitle
      const status = patch.status !== undefined ? patch.status : game.status
      let progress = patch.progress !== undefined ? clampProgress(patch.progress) : game.progress
      if (patch.status === 'beaten' && patch.progress === undefined) progress = 100
      const platform = patch.platform !== undefined ? patch.platform : game.platform
      const note = patch.note !== undefined ? patch.note : game.note
      const art = patch.art !== undefined ? patch.art : game.art
      let beatenAt = game.beatenAt
      if (status !== game.status) beatenAt = status === 'beaten' ? now : null
      const updated: Game = { ...game, title, platform, status, progress, note, art, beatenAt }
      return { ...library, games: library.games.map(item => (item.id === updated.id ? updated : item)) }
    }

    case 'removeGame': {
      const games = library.games.filter(game => game.id !== action.id)
      if (games.length === library.games.length) return library
      const sessions = library.sessions.filter(session => session.gameId !== action.id)
      return { ...library, games, sessions }
    }

    case 'removeSession': {
      const sessions = library.sessions.filter(session => session.id !== action.id)
      if (sessions.length === library.sessions.length) return library
      return { ...library, sessions }
    }

    case 'replace':
      return action.library

    default:
      return library
  }
}

/** Takes time off the last day a game was played, newest session first. It never reaches into an earlier day. */
export function takeOff(library: Library, id: GameId, minutes: number): { sessions: Session[]; day: Day; taken: number } | null {
  const day = lastPlayed(library).get(id)
  if (day === undefined) return null
  let left = minutes
  const kept = new Map<SessionId, number>()
  const newestFirst = library.sessions.filter(item => item.gameId === id && item.day === day).sort((a, b) => b.loggedAt - a.loggedAt)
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
  return { version: 1, games: allGames, sessions: sessions.filter(session => known.has(session.gameId)) }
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
    const same = games.find(item => item.id === game.id || titleKey(item.title) === titleKey(game.title))
    if (same === undefined) games.push(game)
    idInMine.set(game.id, same?.id ?? game.id)
  }
  const known = new Set(mine.sessions.map(session => session.id))
  const added = other.sessions.flatMap(session => {
    const gameId = idInMine.get(session.gameId)
    return gameId === undefined || known.has(session.id) ? [] : { ...session, gameId }
  })
  return { version: 1, games, sessions: [...mine.sessions, ...added] }
}

export function minutesByGame(library: Library): Map<GameId, number> {
  const result = new Map<GameId, number>()
  for (const game of library.games) result.set(game.id, 0)
  for (const session of library.sessions) {
    const current = result.get(session.gameId)
    if (current === undefined) continue
    result.set(session.gameId, current + session.minutes)
  }
  return result
}

export function lastPlayed(library: Library): Map<GameId, Day> {
  const result = new Map<GameId, Day>()
  const known = new Set(library.games.map(game => game.id))
  for (const session of library.sessions) {
    if (!known.has(session.gameId)) continue
    const current = result.get(session.gameId)
    if (current === undefined || session.day > current) result.set(session.gameId, session.day)
  }
  return result
}

export function shelf(library: Library, status: Status): Game[] {
  const games = library.games.filter(game => game.status === status)
  if (status === 'playing') {
    const last = lastPlayed(library)
    return [...games].sort((a, b) => {
      const dayA = last.get(a.id)
      const dayB = last.get(b.id)
      if (dayA !== undefined && dayB !== undefined) {
        if (dayA === dayB) return 0
        return dayA < dayB ? 1 : -1
      }
      if (dayA !== undefined) return -1
      if (dayB !== undefined) return 1
      return b.addedAt - a.addedAt
    })
  }
  return [...games].sort((a, b) => b.addedAt - a.addedAt)
}

/** Every game, the one played last first. Sessions on one day go by when they were logged. Unplayed games come last, newest first. */
export function recentlyPlayed(library: Library): Game[] {
  const latest = new Map<GameId, Session>()
  for (const session of library.sessions) {
    const known = latest.get(session.gameId)
    if (known === undefined || isLater(session, known)) latest.set(session.gameId, session)
  }
  return [...library.games].sort((a, b) => {
    const playedA = latest.get(a.id)
    const playedB = latest.get(b.id)
    if (playedA && playedB) return isLater(playedA, playedB) ? -1 : 1
    if (playedA || playedB) return playedA ? -1 : 1
    return b.addedAt - a.addedAt
  })
}

function isLater(a: Session, b: Session): boolean {
  return a.day === b.day ? a.loggedAt > b.loggedAt : a.day > b.day
}
