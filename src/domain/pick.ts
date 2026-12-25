import { MONTH_NAMES } from './day'
import type { Game, GameId } from './types'

export type Wish = 'any' | 'evening' | 'weekend' | 'long' | 'waiting'

export const WISHES: { wish: Wish; label: string }[] = [
  { wish: 'any', label: 'Anything' },
  { wish: 'evening', label: 'Fits in an evening' },
  { wish: 'weekend', label: 'Fits in a weekend' },
  { wish: 'long', label: 'A long one' },
  { wish: 'waiting', label: 'Waiting longest' },
]

const EVENING_MINUTES = 5 * 60
const WEEKEND_MINUTES = 15 * 60
const LONG_MINUTES = 30 * 60
const DAY_MS = 24 * 60 * 60 * 1000
const MOST_WEIGHT = 12

export function candidates(games: Game[], wish: Wish): Game[] {
  if (wish === 'any' || wish === 'waiting') return [...games]
  return games.filter((game) => {
    if (game.length.kind !== 'known') return false
    const minutes = game.length.minutes
    if (wish === 'evening') return minutes <= EVENING_MINUTES
    if (wish === 'weekend') return minutes <= WEEKEND_MINUTES
    return minutes >= LONG_MINUTES
  })
}

function wholeMonths(from: number, to: number): number {
  const start = new Date(from)
  const end = new Date(to)
  let months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth()
  if (end.getDate() < start.getDate()) months -= 1
  return Math.max(0, months)
}

function weight(game: Game, now: number): number {
  return Math.min(MOST_WEIGHT, 1 + wholeMonths(game.addedAt, now))
}

function pickWaiting(games: Game[], last: GameId | null): Game | null {
  const ordered = [...games].sort((a, b) => a.addedAt - b.addedAt)
  if (ordered.length === 0) return null
  if (ordered.length === 1 || last === null) return ordered[0] ?? null
  const index = ordered.findIndex((game) => game.id === last)
  if (index === -1) return ordered[0] ?? null
  return ordered[(index + 1) % ordered.length] ?? null
}

function pickWeighted(games: Game[], now: number, random: () => number, last: GameId | null): Game | null {
  const pool = games.length > 1 && last !== null ? games.filter((game) => game.id !== last) : games
  if (pool.length === 0) return null
  if (pool.length === 1) return pool[0] ?? null
  const weights = pool.map((game) => weight(game, now))
  const total = weights.reduce((sum, value) => sum + value, 0)
  let target = random() * total
  for (let index = 0; index < pool.length; index += 1) {
    target -= weights[index] ?? 0
    if (target < 0) return pool[index] ?? null
  }
  return pool[pool.length - 1] ?? null
}

export function pickGame(
  games: Game[],
  wish: Wish,
  now: number,
  random: () => number,
  last: GameId | null,
): Game | null {
  const pool = candidates(games, wish)
  if (pool.length === 0) return null
  if (pool.length === 1) return pool[0] ?? null
  if (wish === 'waiting') return pickWaiting(pool, last)
  return pickWeighted(pool, now, random, last)
}

function localDay(ms: number): number {
  const date = new Date(ms)
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS
}

function lengthPart(game: Game): string {
  if (game.length.kind !== 'known') return ''
  if (game.length.minutes < 105) return 'About an hour long'
  return `About ${Math.round(game.length.minutes / 60)} hours long`
}

function waitingPart(addedAt: number, now: number): string {
  const days = Math.max(0, localDay(now) - localDay(addedAt))
  if (days < 7) return 'added this week'
  if (days < 31) {
    const weeks = Math.floor(days / 7)
    return weeks === 1 ? 'waiting for a week' : `waiting for ${weeks} weeks`
  }
  const added = new Date(addedAt)
  const current = new Date(now)
  const month = MONTH_NAMES[added.getMonth()] ?? ''
  const year = added.getFullYear() === current.getFullYear() ? '' : ` ${added.getFullYear()}`
  return `waiting since ${month}${year}`
}

export function pickReason(game: Game, now: number): string {
  const length = lengthPart(game)
  const waiting = waitingPart(game.addedAt, now)
  if (length === '') return `${waiting.charAt(0).toUpperCase()}${waiting.slice(1)}.`
  return `${length}, ${waiting}.`
}
