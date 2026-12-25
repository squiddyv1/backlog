import { describe, expect, it } from 'vitest'
import { applyChange, changeBetween } from './change'
import type { Change } from './change'
import { toDay } from './day'
import { reduce } from './library'
import { sampleLibrary } from './sample'
import type { Game, Library } from './types'

const today = toDay(new Date(2026, 11, 22))
const base = sampleLibrary(today)
const [first, second] = base.games
if (!first || !second) throw new Error('The sample needs games')

describe('change', () => {
  it('is small for one more session, whatever the size of the library', () => {
    const after = reduce(base, { type: 'log', target: { kind: 'existing', game: first }, day: today, minutes: 30, progress: null }, 5, () => 'new')
    const change = changeBetween(base, after)
    expect(JSON.stringify(change).length).toBeLessThan(500)
    expect(applyChange(base, change)).toEqual(after)
  })

  it('carries edits and removals', () => {
    const edited = reduce(base, { type: 'edit', id: first.id, patch: { note: 'Here' } }, 5, () => 'x')
    const after = reduce(edited, { type: 'removeGame', id: second.id }, 6, () => 'x')
    expect(applyChange(base, changeBetween(base, after))).toEqual(after)
  })

  it('is empty when nothing changed', () => {
    expect(changeBetween(base, structuredClone(base))).toEqual({ games: { put: [], removed: [] }, sessions: { put: [], removed: [] } })
  })

  it('leaves out a timer that stays the same', () => {
    const started = reduce(base, { type: 'startTimer', target: { kind: 'existing', game: first } }, 1000, () => 't1')
    const change = changeBetween(started, structuredClone(started))
    expect(change).toEqual({ games: { put: [], removed: [] }, sessions: { put: [], removed: [] } })
    expect('timer' in change).toBe(false)
  })

  it('sends the timer when it is started, stopped or switched', () => {
    const started = reduce(base, { type: 'startTimer', target: { kind: 'existing', game: first } }, 1000, () => 't1')
    expect(changeBetween(base, started).timer).toEqual(started.timer)

    const stopped = reduce(started, { type: 'stopTimer', minutes: 30 }, 2000, () => 'unused')
    const stopChange = changeBetween(started, stopped)
    expect('timer' in stopChange).toBe(true)
    expect(stopChange.timer).toBeNull()

    const switched = reduce(started, { type: 'startTimer', target: { kind: 'existing', game: second } }, 3000, () => 't2')
    const switchChange = changeBetween(started, switched)
    expect(switchChange.timer).toEqual(switched.timer)
    expect(switchChange.timer?.id).not.toBe(started.timer?.id)
  })

  it('applies a change with a timer directly and through JSON', () => {
    let after = reduce(
      base,
      { type: 'log', target: { kind: 'existing', game: second }, day: today, minutes: 30, progress: null },
      5,
      () => 's1',
    )
    after = reduce(after, { type: 'startTimer', target: { kind: 'existing', game: first } }, 1000, () => 'timer-1')
    after = reduce(
      after,
      {
        type: 'edit',
        id: first.id,
        patch: { playedBefore: 45, length: { kind: 'known', minutes: 90, foundFor: null } },
      },
      2000,
      () => 'x',
    )
    const change = changeBetween(base, after)
    expect(applyChange(base, change)).toEqual(after)
    expect(applyChange(base, JSON.parse(JSON.stringify(change)) as Change)).toEqual(after)
  })

  it('keeps stored playedBefore and length when an old client leaves them out', () => {
    const [game] = base.games
    if (!game) throw new Error('The sample needs a game')
    const stored: Library = {
      ...base,
      games: [
        { ...game, playedBefore: 120, length: { kind: 'known', minutes: 600, foundFor: 'Hades' } },
        ...base.games.slice(1),
      ],
    }
    const oldGame: Partial<Game> = { ...game, note: 'Old client' }
    delete oldGame.playedBefore
    delete oldGame.length
    const change = {
      games: { put: [oldGame], removed: [] },
      sessions: { put: [], removed: [] },
    } as unknown as Change
    const applied = applyChange(stored, change)
    expect(applied.games[0]).toEqual({ ...stored.games[0], note: 'Old client' })
    expect(applied.games[0]?.playedBefore).toBe(120)
    expect(applied.games[0]?.length).toEqual({ kind: 'known', minutes: 600, foundFor: 'Hades' })
  })

  it('clears the timer when a change without a timer removes its game', () => {
    const started = reduce(base, { type: 'startTimer', target: { kind: 'existing', game: first } }, 1000, () => 't1')
    const change = {
      games: { put: [], removed: [first.id] },
      sessions: { put: [], removed: [] },
    } as unknown as Change
    const applied = applyChange(started, change)
    expect(applied.timer).toBeNull()
    expect(applied.games.some(game => game.id === first.id)).toBe(false)
  })
})
