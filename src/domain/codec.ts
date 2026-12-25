import { parseDay } from './day.ts'
import { STATUSES, type Art, type Game, type GameId, type Length, type Library, type Session, type SessionId, type Status, type Timer } from './types.ts'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isStatusValue(value: unknown): value is Status {
  if (typeof value !== 'string') return false
  return STATUSES.some(status => status === value)
}

function isProgress(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= 100
}

function isMinutes(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 1440
}

/** Whole minutes over any number of days. */
function isAmount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** Libraries saved before games had pictures have no `art`. */
function decodeArt(value: unknown): Art | null {
  if (value === undefined) return { kind: 'auto' }
  if (!isRecord(value)) return null
  if (value.kind === 'auto' || value.kind === 'none') return { kind: value.kind }
  const { kind, url, wide, foundFor } = value
  if (kind !== 'image' || typeof url !== 'string' || !url.startsWith('https://') || typeof wide !== 'boolean') return null
  if (foundFor !== null && typeof foundFor !== 'string') return null
  return { kind, url, wide, foundFor }
}

/** Libraries saved before games had a length have no `length`. */
function decodeLength(value: unknown): Length | null {
  if (value === undefined) return { kind: 'auto' }
  if (!isRecord(value)) return null
  if (value.kind === 'auto') return { kind: 'auto' }
  const { kind, minutes, foundFor } = value
  if (kind !== 'known' || !isAmount(minutes) || minutes < 1) return null
  if (foundFor !== null && typeof foundFor !== 'string') return null
  return { kind, minutes, foundFor }
}

/** Gives undefined for a bad one, because null is a timer that isn't running. */
function decodeTimer(value: unknown, gameIds: Set<string>): Timer | null | undefined {
  if (value === undefined || value === null) return null
  if (!isRecord(value)) return undefined
  const { id, gameId, startedAt } = value
  if (!isNonEmptyString(id) || typeof gameId !== 'string' || !gameIds.has(gameId) || !isTimestamp(startedAt)) return undefined
  return { id: id as SessionId, gameId: gameId as GameId, startedAt }
}

export function encode(library: Library): string {
  return JSON.stringify(library, null, 2) ?? 'null'
}

export function decode(text: string): Library | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  return decodeValue(data)
}

/** `decode` for something that is parsed already. */
export function decodeValue(data: unknown): Library | null {
  if (!isRecord(data)) return null
  if (data.version !== 1) return null
  const gamesField = data.games
  const sessionsField = data.sessions
  if (!Array.isArray(gamesField) || !Array.isArray(sessionsField)) return null
  const rawGames: unknown[] = gamesField
  const rawSessions: unknown[] = sessionsField

  const games: Game[] = []
  const gameIds = new Set<string>()
  for (const raw of rawGames) {
    if (!isRecord(raw)) return null
    const rawId = raw.id
    if (!isNonEmptyString(rawId)) return null
    if (gameIds.has(rawId)) return null
    const rawTitle = raw.title
    if (!isNonEmptyString(rawTitle)) return null
    const rawPlatform = raw.platform
    if (typeof rawPlatform !== 'string') return null
    const rawStatus = raw.status
    if (!isStatusValue(rawStatus)) return null
    const rawProgress = raw.progress
    if (!isProgress(rawProgress)) return null
    const rawNote = raw.note
    if (typeof rawNote !== 'string') return null
    const art = decodeArt(raw.art)
    if (art === null) return null
    const rawAddedAt = raw.addedAt
    if (!isTimestamp(rawAddedAt)) return null
    const rawBeatenAt = raw.beatenAt
    let beatenAt: number | null
    if (rawBeatenAt === undefined || rawBeatenAt === null) beatenAt = null
    else if (isTimestamp(rawBeatenAt) && Number.isInteger(rawBeatenAt)) beatenAt = rawBeatenAt
    else return null
    const playedBefore = raw.playedBefore ?? 0
    if (!isAmount(playedBefore)) return null
    const length = decodeLength(raw.length)
    if (length === null) return null
    const game: Game = {
      id: rawId as GameId,
      title: rawTitle,
      platform: rawPlatform,
      status: rawStatus,
      progress: rawProgress,
      note: rawNote,
      art,
      addedAt: rawAddedAt,
      beatenAt,
      playedBefore,
      length,
    }
    gameIds.add(rawId)
    games.push(game)
  }

  const sessions: Session[] = []
  const sessionIds = new Set<string>()
  for (const raw of rawSessions) {
    if (!isRecord(raw)) return null
    const rawId = raw.id
    if (!isNonEmptyString(rawId)) return null
    if (sessionIds.has(rawId)) return null
    const rawGameId = raw.gameId
    if (typeof rawGameId !== 'string' || !gameIds.has(rawGameId)) return null
    const rawDay = raw.day
    if (typeof rawDay !== 'string') return null
    const day = parseDay(rawDay)
    if (day === null) return null
    const rawMinutes = raw.minutes
    if (!isMinutes(rawMinutes)) return null
    const rawLoggedAt = raw.loggedAt
    if (!isTimestamp(rawLoggedAt)) return null
    const session: Session = {
      id: rawId as SessionId,
      gameId: rawGameId as GameId,
      day,
      minutes: rawMinutes,
      loggedAt: rawLoggedAt,
    }
    sessionIds.add(rawId)
    sessions.push(session)
  }

  const timer = decodeTimer(data.timer, gameIds)
  if (timer === undefined) return null
  return { version: 1, games, sessions, timer }
}
