import type { Library } from './types.ts'

interface ListChange<T> {
  /** New items, and items that differ. */
  put: T[]
  removed: string[]
}

/** What turns one library into another. Logging half an hour sends this instead of years of play. */
export interface Change {
  games: ListChange<Library['games'][number]>
  sessions: ListChange<Library['sessions'][number]>
}

function changedItems<T extends { id: string }>(before: T[], after: T[]): ListChange<T> {
  if (before === after) return { put: [], removed: [] }
  const old = new Map(before.map(item => [item.id, item]))
  const put: T[] = []
  for (const item of after) {
    const known = old.get(item.id)
    old.delete(item.id)
    if (known !== item && (known === undefined || JSON.stringify(known) !== JSON.stringify(item))) put.push(item)
  }
  return { put, removed: [...old.keys()] }
}

function applyTo<T extends { id: string }>(items: T[], change: ListChange<T>): T[] {
  const removed = new Set(change.removed)
  const put = new Map(change.put.map(item => [item.id, item]))
  const kept = items.flatMap(item => {
    if (removed.has(item.id)) return []
    const next = put.get(item.id)
    put.delete(item.id)
    return next ?? item
  })
  return [...kept, ...put.values()]
}

export function changeBetween(before: Library, after: Library): Change {
  return { games: changedItems(before.games, after.games), sessions: changedItems(before.sessions, after.sessions) }
}

export function applyChange(library: Library, change: Change): Library {
  return { version: 1, games: applyTo(library.games, change.games), sessions: applyTo(library.sessions, change.sessions) }
}
