import { useCallback, useEffect, useState } from 'react'
import { decodeValue, isRecord } from './domain/codec'
import { parseDay } from './domain/day'
import type { Activity, FeedItem, Person, PlayedGame } from './domain/feed'
import type { Library } from './domain/types'

export interface PersonActivity {
  person: Person
  items: FeedItem[]
  library: Library
}

type State<T> = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; data: T }
type Loaded<T> = State<T> & { retry: () => void }

const REFRESH_MS = 30_000

function isTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

function isWholeNonNegative(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function readArt(value: unknown): PlayedGame['art'] | undefined {
  if (value === null) return null
  if (!isRecord(value)) return undefined
  const { url, wide } = value
  if (typeof url !== 'string' || typeof wide !== 'boolean') return undefined
  return { url, wide }
}

function readPlayedGame(value: unknown): PlayedGame | null {
  if (!isRecord(value)) return null
  const { title, minutes } = value
  if (typeof title !== 'string' || title.trim() === '') return null
  if (!isWholeNonNegative(minutes)) return null
  const art = readArt(value.art)
  if (art === undefined) return null
  return { title, minutes, art }
}

/** Null when any of them can't be read. */
function readList<T>(value: unknown, read: (item: unknown) => T | null): T[] | null {
  if (!Array.isArray(value)) return null
  const items = value.map(read)
  return items.every((item) => item !== null) ? items : null
}

function readPlayedGames(value: unknown): PlayedGame[] | null {
  const games = readList(value, readPlayedGame)
  return games === null || games.length === 0 ? null : games
}

function readPerson(value: unknown): Person | null {
  if (!isRecord(value)) return null
  const { id, name, weekMinutes } = value
  if (typeof id !== 'string' || id === '') return null
  if (typeof name !== 'string' || name.trim() === '') return null
  if (!isWholeNonNegative(weekMinutes)) return null
  const latest = value.latest === null ? null : readPlayedGame(value.latest)
  if (latest === null && value.latest !== null) return null
  return { id, name, weekMinutes, latest }
}

function readFeedItem(value: unknown): FeedItem | null {
  if (!isRecord(value)) return null
  const { kind, personId, at } = value
  if (typeof personId !== 'string' || personId === '') return null
  if (!isTimestamp(at)) return null
  if (kind === 'played') {
    const day = typeof value.day === 'string' ? parseDay(value.day) : null
    if (day === null) return null
    const games = readPlayedGames(value.games)
    if (games === null) return null
    return { kind: 'played', personId, day, at, games }
  }
  if (kind === 'beaten') {
    const game = readPlayedGame(value.game)
    if (game === null) return null
    return { kind: 'beaten', personId, at, game }
  }
  if (kind === 'added') {
    const games = readPlayedGames(value.games)
    if (games === null) return null
    return { kind: 'added', personId, at, games }
  }
  return null
}

async function readActivity(response: Response): Promise<Activity> {
  const body: unknown = response.ok ? await response.json() : null
  const people = isRecord(body) ? readList(body.people, readPerson) : null
  const items = isRecord(body) ? readList(body.items, readFeedItem) : null
  if (people === null || items === null) throw new Error('The activity can\'t be read')
  return { people, items }
}

/** Null for someone who isn't there, or doesn't share. */
async function readPersonActivity(response: Response): Promise<PersonActivity | null> {
  if (response.status === 404) return null
  const body: unknown = response.ok ? await response.json() : null
  const person = isRecord(body) ? readPerson(body.person) : null
  const items = isRecord(body) ? readList(body.items, readFeedItem) : null
  const library = isRecord(body) ? decodeValue(body.library) : null
  if (person === null || items === null || library === null) throw new Error('The person can\'t be read')
  return { person, items, library }
}

/** `read` throws when an answer is no good. Looks again every half minute and when the page comes back in view. */
function useLoaded<T>(path: string, read: (response: Response) => Promise<T>): Loaded<T> {
  const [state, setState] = useState<State<T>>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  useEffect(() => {
    let abort = new AbortController()
    setState({ kind: 'loading' })

    async function refresh() {
      abort.abort()
      abort = new AbortController()
      const { signal } = abort
      try {
        const data = await read(await fetch(path, { signal }))
        if (!signal.aborted) setState({ kind: 'ready', data })
      } catch {
        // What is on screen stays up when a later look fails.
        if (!signal.aborted) setState((now) => (now.kind === 'ready' ? now : { kind: 'failed' }))
      }
    }
    function refreshInView() {
      if (document.visibilityState === 'visible') void refresh()
    }

    void refresh()
    const timer = window.setInterval(refreshInView, REFRESH_MS)
    document.addEventListener('visibilitychange', refreshInView)
    return () => {
      abort.abort()
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshInView)
    }
  }, [path, read, attempt])

  return { ...state, retry }
}

export const useActivity = (): Loaded<Activity> => useLoaded('api/activity', readActivity)
export const usePerson = (id: string): Loaded<PersonActivity | null> => useLoaded(`api/people/${encodeURIComponent(id)}`, readPersonActivity)
