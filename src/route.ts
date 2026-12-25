import { useMemo, useSyncExternalStore } from 'react'
import type { GameId } from './domain/types'
import { changePage } from './motion'

export type ActivityRoute = { kind: 'feed' } | { kind: 'person'; id: string }

const inLibrary = () => (homeHref() === '#sample' ? '#sample/' : '#')

/** `#game/<id>` in your own library, `#sample/game/<id>` in the sample. */
export function gameHref(id: GameId): string {
  return `${inLibrary()}game/${encodeURIComponent(id)}`
}

export function homeHref(): string {
  return window.location.hash.startsWith('#sample') ? '#sample' : '#'
}

export function activityHref(): string {
  return '#activity'
}

/** `#year/<year>` in your own library, `#sample/year/<year>` in the sample. */
export function yearHref(year: number): string {
  return `${inLibrary()}year/${year}`
}

export function personHref(id: string): string {
  return `#activity/${encodeURIComponent(id)}`
}

/** The part of an address that `pattern` holds, or null when it doesn't fit or can't be read. */
function partOf(hash: string, pattern: RegExp): string | null {
  const part = pattern.exec(hash)?.[1]
  try {
    return part === undefined ? null : decodeURIComponent(part)
  } catch {
    return null
  }
}

const gameIdIn = (hash: string) => partOf(hash, /^#(?:sample\/)?game\/(.+)$/)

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

/** The year whose review is open, or null on the main page. */
export function useRouteYear(): number | null {
  const year = partOf(useHash(), /^#(?:sample\/)?year\/(\d{4})$/)
  return year === null ? null : Number(year)
}

function parseActivityHash(hash: string): ActivityRoute | null {
  if (hash === '#activity') return { kind: 'feed' }
  const id = partOf(hash, /^#activity\/(.+)$/)
  return id === null ? null : { kind: 'person', id }
}

export function useActivityRoute(): ActivityRoute | null {
  const hash = useHash()
  return useMemo(() => parseActivityHash(hash), [hash])
}
