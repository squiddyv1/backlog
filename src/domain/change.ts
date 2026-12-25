import type { Library, Timer } from './types.ts'

interface ListChange<T> {
  /** New items, and items that differ. */
  put: T[]
  removed: string[]
}

/** What turns one library into another. Logging half an hour sends this instead of years of play. */
export interface Change {
  games: ListChange<Library['games'][number]>
  sessions: ListChange<Library['sessions'][number]>
  /** Left out when it stays as it is. */
  timer?: Timer | null
}

function changedItems<T extends { id: string }>(before: T[], after: T[]): ListChange<T> {
  if (before === after) return { put: [], removed: [] }
  // Most changes add something at the end, so what comes before it needs no closer look.
  let same = 0
  while (same < before.length && before[same] === after[same]) same += 1
  const old = new Map(before.slice(same).map(item => [item.id, item]))
  const put: T[] = []
  for (const item of after.slice(same)) {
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
    // A device that still runs an older version leaves out what it doesn't know, and that must stay.
    return next === undefined ? item : { ...item, ...next }
  })
  return [...kept, ...put.values()]
}

export function changeBetween(before: Library, after: Library): Change {
  return {
    games: changedItems(before.games, after.games),
    sessions: changedItems(before.sessions, after.sessions),
    ...(before.timer?.id === after.timer?.id ? {} : { timer: after.timer }),
  }
}

export function applyChange(library: Library, change: Change): Library {
  const games = applyTo(library.games, change.games)
  const timer = change.timer === undefined ? library.timer : change.timer
  return {
    version: 1,
    games,
    sessions: applyTo(library.sessions, change.sessions),
    // The game may have been removed by a device that doesn't know about timers.
    timer: change.timer === undefined && !games.some(game => game.id === timer?.gameId) ? null : timer,
  }
}
