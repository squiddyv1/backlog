import { describe, expect, it } from 'vitest'
import { parseDay } from './day'
import { elapsedMinutes, isForgotten, sessionOf } from './timer'
import type { Day, GameId, SessionId, Timer } from './types'

function day(text: string): Day {
  const parsed = parseDay(text)
  if (parsed === null) throw new Error(`Bad test day: ${text}`)
  return parsed
}

function timer(startedAt: number): Timer {
  return {
    id: 's1' as SessionId,
    gameId: 'g1' as GameId,
    startedAt,
  }
}

describe('timer', () => {
  it('counts elapsed whole minutes and never goes below zero', () => {
    const started = Date.UTC(2026, 11, 22, 10, 0, 0)
    const running = timer(started)
    expect(elapsedMinutes(running, started)).toBe(0)
    expect(elapsedMinutes(running, started + 42 * 60_000)).toBe(42)
    expect(elapsedMinutes(running, started + 42 * 60_000 + 40_000)).toBe(42)
    expect(elapsedMinutes(running, started + 43 * 60_000)).toBe(43)
    expect(elapsedMinutes(running, started - 5 * 60_000)).toBe(0)
  })

  it('is forgotten from eight hours on', () => {
    const started = Date.UTC(2026, 11, 22, 10, 0, 0)
    const running = timer(started)
    expect(isForgotten(running, started + 479 * 60_000)).toBe(false)
    expect(isForgotten(running, started + 8 * 60 * 60_000)).toBe(true)
    expect(isForgotten(running, started + 9 * 60 * 60_000)).toBe(true)
  })

  it('turns a timer into a session on the day it started', () => {
    const started = new Date(2026, 11, 22, 23, 30).getTime()
    const now = new Date(2026, 11, 23, 0, 45).getTime()
    const session = sessionOf(timer(started), 42, now)
    expect(session).toEqual({
      id: 's1',
      gameId: 'g1',
      day: day('2026-12-22'),
      minutes: 42,
      loggedAt: now,
    })
  })

  it('logs nothing under a minute and caps a session at one day', () => {
    const started = new Date(2026, 11, 22, 10, 0).getTime()
    expect(sessionOf(timer(started), 0, started)).toBeNull()
    expect(sessionOf(timer(started), -5, started)).toBeNull()
    expect(sessionOf(timer(started), 1, started)?.minutes).toBe(1)
    expect(sessionOf(timer(started), 2000, started)?.minutes).toBe(1440)
  })
})
