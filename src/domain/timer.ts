import { toDay } from './day.ts'
import type { Session, Timer } from './types.ts'

const MINUTE_MS = 60_000
/** A timer that ran this long was most likely forgotten, so its time is never logged without asking. */
export const FORGOTTEN_MINUTES = 8 * 60

/** Whole minutes that have passed. Never below 0, because another device's clock may be ahead. */
export function elapsedMinutes(timer: Timer, now: number): number {
  return Math.max(0, Math.floor((now - timer.startedAt) / MINUTE_MS))
}

export function isForgotten(timer: Timer, now: number): boolean {
  return elapsedMinutes(timer, now) >= FORGOTTEN_MINUTES
}

/** The session a timer turns into, on the day it was started. Null when there is nothing worth logging. */
export function sessionOf(timer: Timer, minutes: number, now: number): Session | null {
  if (minutes < 1) return null
  return { id: timer.id, gameId: timer.gameId, day: toDay(new Date(timer.startedAt)), minutes: Math.min(1440, minutes), loggedAt: now }
}
