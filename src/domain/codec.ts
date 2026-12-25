import { parseDay } from './day.ts'
import { STATUSES, type Art, type Game, type GameId, type Length, type Library, type Session, type SessionId, type Status, type Timer } from './types.ts'

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isStatusValue(value: unknown): value is Status {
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
  if (!isRecord(data) || data.version !== 1 || !Array.isArray(data.games) || !Array.isArray(data.sessions)) return null
  const rawGames: unknown[] = data.games
  const rawSessions: unknown[] = data.sessions

  const games: Game[] = []
  const gameIds = new Set<string>()
  for (const raw of rawGames) {
    if (!isRecord(raw)) return null
    const { id, title, platform, status, progress, note, addedAt } = raw
    const art = decodeArt(raw.art)
    const length = decodeLength(raw.length)
    const beatenAt = raw.beatenAt ?? null
    const playedBefore = raw.playedBefore ?? 0
    if (!isNonEmptyString(id) || gameIds.has(id)) return null
    if (!isNonEmptyString(title) || typeof platform !== 'string' || typeof note !== 'string') return null
    if (!isStatusValue(status) || !isProgress(progress) || art === null || length === null || !isAmount(playedBefore)) return null
    if (!isTimestamp(addedAt) || (beatenAt !== null && !(isTimestamp(beatenAt) && Number.isInteger(beatenAt)))) return null
    gameIds.add(id)
    games.push({ id: id as GameId, title, platform, status, progress, note, art, addedAt, beatenAt, playedBefore, length })
  }

  const sessions: Session[] = []
  const sessionIds = new Set<string>()
  for (const raw of rawSessions) {
    if (!isRecord(raw)) return null
    const { id, gameId, minutes, loggedAt } = raw
    const day = typeof raw.day === 'string' ? parseDay(raw.day) : null
    if (!isNonEmptyString(id) || sessionIds.has(id) || typeof gameId !== 'string' || !gameIds.has(gameId)) return null
    if (day === null || !isMinutes(minutes) || !isTimestamp(loggedAt)) return null
    sessionIds.add(id)
    sessions.push({ id: id as SessionId, gameId: gameId as GameId, day, minutes, loggedAt })
  }

  const timer = decodeTimer(data.timer, gameIds)
  if (timer === undefined) return null
  return { version: 1, games, sessions, timer }
}
