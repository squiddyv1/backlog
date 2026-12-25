import { useEffect, useRef, useState } from 'react'
import type { Game, Length } from './domain/types'
import { dispatch } from './store'

async function findLength(title: string, signal: AbortSignal): Promise<number | null> {
  const response = await fetch(`api/length?title=${encodeURIComponent(title)}`, { signal })
  if (!response.ok) throw new Error(`Length lookup answered ${response.status}`)
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('minutes' in body)) {
    throw new Error('Length lookup gave an unexpected answer')
  }
  const minutes = body.minutes
  if (minutes === null) return null
  if (typeof minutes !== 'number' || !Number.isFinite(minutes) || minutes <= 0) {
    throw new Error('Length lookup gave an unexpected answer')
  }
  return Math.round(minutes)
}

/** A length the person set is never replaced, but one found for an old title is. */
function needsLookup(length: Length, title: string): boolean {
  return length.kind === 'auto' || (length.foundFor !== null && length.foundFor !== title)
}

/** Finds lengths for a whole list, one game at a time so SteamSpy isn't asked too quickly. */
export function useLengths(games: Game[]): void {
  const [given, setGiven] = useState<ReadonlySet<string>>(() => new Set())
  const givenRef = useRef(given)
  const candidate = games.find((game) => needsLookup(game.length, game.title)
    && !given.has(game.title) && !givenRef.current.has(game.title)) ?? null
  const id = candidate?.id
  const title = candidate?.title
  const kind = candidate?.length.kind
  const foundFor = candidate?.length.kind === 'known' ? candidate.length.foundFor : null

  function remember(value: string): void {
    givenRef.current = new Set(givenRef.current).add(value)
    setGiven(givenRef.current)
  }

  useEffect(() => {
    if (id === undefined || title === undefined || kind === undefined) return
    const abort = new AbortController()
    const changed = kind === 'known' && foundFor !== null && foundFor !== title
    findLength(title, abort.signal).then(
      (minutes) => {
        if (abort.signal.aborted) return
        if (minutes === null) {
          remember(title)
          if (changed) dispatch({ type: 'edit', id, patch: { length: { kind: 'auto' } } })
        } else {
          dispatch({ type: 'edit', id, patch: { length: { kind: 'known', minutes, foundFor: title } } })
        }
      },
      () => {
        if (!abort.signal.aborted) remember(title)
      },
    )
    return () => abort.abort()
  }, [id, title, kind, foundFor])
}
