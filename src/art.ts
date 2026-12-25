import { useEffect, useMemo, useState } from 'react'
import { recentlyPlayed } from './domain/library'
import type { Art, Game, Library } from './domain/types'
import { dispatch } from './store'

export interface ArtOption {
  name: string
  url: string
  wide: boolean
  source: string
}

interface Found {
  match: ArtOption | null
  results: ArtOption[]
}

function isOption(value: unknown): value is ArtOption {
  return typeof value === 'object' && value !== null
    && 'name' in value && typeof value.name === 'string'
    && 'url' in value && typeof value.url === 'string' && value.url.startsWith('https://')
    && 'wide' in value && typeof value.wide === 'boolean'
    && 'source' in value && typeof value.source === 'string'
}

/** Asks the helper that runs next to the app. See server/art.ts. */
export async function findArt(title: string, signal: AbortSignal): Promise<Found> {
  const response = await fetch(`api/art?title=${encodeURIComponent(title)}`, { signal })
  if (!response.ok) throw new Error(`Art lookup answered ${response.status}`)
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('results' in body) || !Array.isArray(body.results)) {
    throw new Error('Art lookup gave an unexpected answer')
  }
  return {
    match: 'match' in body && isOption(body.match) ? body.match : null,
    results: body.results.filter(isOption),
  }
}

/** A small cover is looked up again, because a store may have wide art by now. */
function needsLookup(art: Art, title: string): boolean {
  return art.kind === 'auto' || (art.kind === 'image' && art.foundFor !== null && (art.foundFor !== title || !art.wide))
}

export type ArtStatus = 'ready' | 'looking' | 'missing' | 'failed'

/** Finds the picture for a game the first time its page opens, and again when its title changes. */
export function useArt(game: Game | null): ArtStatus {
  const id = game?.id
  const title = game?.title ?? ''
  const [answer, setAnswer] = useState<{ title: string; status: 'ready' | 'missing' | 'failed' } | null>(null)
  const wanted = game !== null && needsLookup(game.art, title)
  const oldImage = game?.art.kind === 'image' ? game.art : null
  const isCover = oldImage !== null && oldImage.foundFor === title
  const oldUrl = oldImage?.url

  useEffect(() => {
    if (!wanted || id === undefined) return
    const abort = new AbortController()
    findArt(title, abort.signal).then(
      ({ match }) => {
        if (abort.signal.aborted) return
        if (match) {
          setAnswer({ title, status: 'ready' })
          if (match.url !== oldUrl) dispatch({ type: 'edit', id, patch: { art: { kind: 'image', url: match.url, wide: match.wide, foundFor: title } } })
        } else {
          setAnswer({ title, status: isCover ? 'ready' : 'missing' })
          if (oldUrl !== undefined && !isCover) dispatch({ type: 'edit', id, patch: { art: { kind: 'auto' } } })
        }
      },
      () => {
        if (!abort.signal.aborted) setAnswer({ title, status: isCover ? 'ready' : 'failed' })
      },
    )
    return () => abort.abort()
  }, [id, title, wanted, oldUrl, isCover])

  if (!wanted) return 'ready'
  if (answer?.title === title) return answer.status
  return isCover ? 'ready' : 'looking'
}

const hasNoArt = (game: Game) =>
  game.art.kind === 'auto' || (game.art.kind === 'image' && game.art.foundFor !== null && game.art.foundFor !== game.title)

/** Finds pictures for a whole list, one game at a time so the stores don't turn us away. */
export function useListArt(games: Game[]): void {
  const [given, setGiven] = useState<ReadonlySet<string>>(new Set())
  const candidate = games.find((game) => hasNoArt(game) && !given.has(game.title)) ?? null
  const status = useArt(candidate)
  const title = candidate?.title

  useEffect(() => {
    if (title !== undefined && (status === 'missing' || status === 'failed')) setGiven((known) => new Set(known).add(title))
  }, [status, title])
}

/** How many games to look up before settling for one that already has a picture. */
const HOME_TRIES = 5

/** The picture for the main page: the game played last, or the next one back that has one. */
export function useHomeArt(library: Library, visible: boolean): Art {
  const [missing, setMissing] = useState<ReadonlySet<string>>(new Set())
  const games = useMemo(() => recentlyPlayed(library).filter((game) => game.art.kind !== 'none'), [library])
  const candidate = games.slice(0, HOME_TRIES).find((game) => !missing.has(game.title)) ?? null
  const status = useArt(visible ? candidate : null)
  const title = candidate?.title

  useEffect(() => {
    if (status === 'missing' && title !== undefined) setMissing((known) => new Set(known).add(title))
  }, [status, title])

  if (candidate?.art.kind === 'image') return candidate.art
  return games.find((game) => game.art.kind === 'image')?.art ?? { kind: 'none' }
}
