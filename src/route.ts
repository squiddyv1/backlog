import { useMemo, useSyncExternalStore } from 'react'
import type { GameId } from './domain/types'
import { changePage } from './motion'

export type ActivityRoute = { kind: 'feed' } | { kind: 'person'; id: string }

/** `#game/<id>` in your own library, `#sample/game/<id>` in the sample. */
export function gameHref(id: GameId): string {
  return `${homeHref() === '#sample' ? '#sample/' : '#'}game/${encodeURIComponent(id)}`
}

export function homeHref(): string {
  return window.location.hash.startsWith('#sample') ? '#sample' : '#'
}

export function activityHref(): string {
  return '#activity'
}

/** `#year/<year>` in your own library, `#sample/year/<year>` in the sample. */
export function yearHref(year: number): string {
  return `${homeHref() === '#sample' ? '#sample/' : '#'}year/${year}`
}

export function personHref(id: string): string {
  return `#activity/${encodeURIComponent(id)}`
}

function gameIdIn(hash: string): string | null {
  const id = /^#(?:sample\/)?game\/(.+)$/.exec(hash)?.[1]
  if (id === undefined) return null
  try {
    return decodeURIComponent(id)
  } catch {
    return null
  }
}

const listeners = new Set<() => void>()
/** What is on screen. It follows the address, one page change behind while the change is drawn. */
let shown = window.location.hash
let browserMovedIt = false

// Some browsers slide the page themselves on a swipe back. A second animation would only be in the way.
window.addEventListener('popstate', (event) => {
  browserMovedIt = event.hasUAVisualTransition
})
window.addEventListener('hashchange', () => {
  const next = window.location.hash
  if (next === shown) return
  const show = () => {
    shown = next
    for (const listener of [...listeners]) listener()
  }
  if (browserMovedIt) show()
  else changePage(gameIdIn(next) ?? gameIdIn(shown), gameIdIn(next) !== null, show)
})

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const useHash = () => useSyncExternalStore(subscribe, () => shown)

/** The id of the game whose page is open, or null on the main page. */
export function useRouteGameId(): string | null {
  return gameIdIn(useHash())
}

function yearIn(hash: string): number | null {
  const digits = /^#(?:sample\/)?year\/(\d{4})$/.exec(hash)?.[1]
  return digits === undefined ? null : Number(digits)
}

/** The year whose review is open, or null on the main page. */
export function useRouteYear(): number | null {
  return yearIn(useHash())
}

function parseActivityHash(hash: string): ActivityRoute | null {
  if (hash === '#activity') return { kind: 'feed' }
  const raw = /^#activity\/(.+)$/.exec(hash)?.[1]
  if (raw === undefined) return null
  try {
    return { kind: 'person', id: decodeURIComponent(raw) }
  } catch {
    return null
  }
}

export function useActivityRoute(): ActivityRoute | null {
  const hash = useHash()
  return useMemo(() => parseActivityHash(hash), [hash])
}
