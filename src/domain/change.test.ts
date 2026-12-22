import { describe, expect, it } from 'vitest'
import { applyChange, changeBetween } from './change'
import { toDay } from './day'
import { reduce } from './library'
import { sampleLibrary } from './sample'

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
})
