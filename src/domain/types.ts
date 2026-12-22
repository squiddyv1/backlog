declare const brand: unique symbol

/** A local calendar date, `YYYY-MM-DD`. Never derived from toISOString(). */
export type Day = string & { readonly [brand]: 'Day' }
export type GameId = string & { readonly [brand]: 'GameId' }
export type SessionId = string & { readonly [brand]: 'SessionId' }

export const STATUSES = ['playing', 'next', 'beaten', 'shelved'] as const
export type Status = (typeof STATUSES)[number]

export const STATUS_LABEL: Record<Status, string> = {
  playing: 'Playing',
  next: 'Up next',
  beaten: 'Beaten',
  shelved: 'Shelved',
}

/** The picture behind a game's page. */
export type Art =
  | { kind: 'auto' }
  | { kind: 'none' }
  /** `foundFor` is the title it was looked up by, or null when the person chose it. Small covers are not `wide`. */
  | { kind: 'image'; url: string; wide: boolean; foundFor: string | null }

export interface Game {
  id: GameId
  title: string
  platform: string
  status: Status
  /** Whole percent, 0 to 100. */
  progress: number
  /** Where you left off. */
  note: string
  art: Art
  /** Epoch ms. */
  addedAt: number
  /** Epoch ms when marked beaten, or null. */
  beatenAt: number | null
}

export interface Session {
  id: SessionId
  gameId: GameId
  day: Day
  /** Whole minutes, 1 to 1440. */
  minutes: number
  /** Epoch ms. */
  loggedAt: number
}

/** Everything the app persists. Invariant: every session's gameId exists in games. */
export interface Library {
  version: 1
  games: Game[]
  sessions: Session[]
}

/** The game a log line points at: one on the shelf, or a new title. */
export type Target = { kind: 'existing'; game: Game } | { kind: 'new'; title: string }

/** What pressing Enter in the log bar will do. */
export type Intent =
  | { kind: 'empty' }
  | { kind: 'open'; game: Game }
  | { kind: 'add'; title: string }
  | { kind: 'log'; target: Target; day: Day; minutes: number | null; progress: number | null }

export type Action =
  | { type: 'add'; title: string; status?: Status }
  | { type: 'log'; target: Target; day: Day; minutes: number | null; progress: number | null }
  | { type: 'takeOff'; id: GameId; minutes: number }
  | { type: 'edit'; id: GameId; patch: Partial<Pick<Game, 'title' | 'platform' | 'status' | 'progress' | 'note' | 'art'>> }
  | { type: 'removeGame'; id: GameId }
  | { type: 'removeSession'; id: SessionId }
  | { type: 'replace'; library: Library }
