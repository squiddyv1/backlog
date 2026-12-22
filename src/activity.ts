import { useCallback, useEffect, useState } from 'react'
import { decode } from './domain/codec'
import { parseDay } from './domain/day'
import type { Activity, FeedItem, Person, PlayedGame } from './domain/feed'
import type { Library } from './domain/types'

export interface PersonActivity {
  person: Person
  items: FeedItem[]
  library: Library
}

export type Loaded<T> =
  | { kind: 'loading'; retry: () => void }
  | { kind: 'failed'; retry: () => void }
  | { kind: 'ready'; data: T; retry: () => void }

type Load<T> =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; data: T }

type Fetched<T> = { ok: true; data: T | null } | { ok: false }

const REFRESH_MS = 30_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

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

function readPlayedGames(value: unknown): PlayedGame[] | null {
  if (!Array.isArray(value) || value.length === 0) return null
  const games: PlayedGame[] = []
  for (const raw of value) {
    const game = readPlayedGame(raw)
    if (game === null) return null
    games.push(game)
  }
  return games
}

function readPerson(value: unknown): Person | null {
  if (!isRecord(value)) return null
  const { id, name, weekMinutes } = value
  if (typeof id !== 'string' || id === '') return null
  if (typeof name !== 'string' || name.trim() === '') return null
  if (!isWholeNonNegative(weekMinutes)) return null
  let latest: PlayedGame | null
  if (value.latest === null) {
    latest = null
  } else {
    const game = readPlayedGame(value.latest)
    if (game === null) return null
    latest = game
  }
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

function readFeedItems(value: unknown): FeedItem[] | null {
  if (!Array.isArray(value)) return null
  const items: FeedItem[] = []
  for (const raw of value) {
    const item = readFeedItem(raw)
    if (item === null) return null
    items.push(item)
  }
  return items
}

export function parseActivityResponse(value: unknown): Activity | null {
  if (!isRecord(value)) return null
  if (!Array.isArray(value.people) || !Array.isArray(value.items)) return null
  const people: Person[] = []
  for (const raw of value.people) {
    const person = readPerson(raw)
    if (person === null) return null
    people.push(person)
  }
  const items = readFeedItems(value.items)
  if (items === null) return null
  return { people, items }
}

export function parsePersonResponse(value: unknown): PersonActivity | null {
  if (!isRecord(value)) return null
  const person = readPerson(value.person)
  if (person === null) return null
  const items = readFeedItems(value.items)
  if (items === null) return null
  if (!('library' in value)) return null
  let text: string | undefined
  try {
    text = JSON.stringify(value.library)
  } catch {
    return null
  }
  if (typeof text !== 'string') return null
  const library = decode(text)
  if (library === null) return null
  return { person, items, library }
}

async function fetchChecked<T>(
  path: string,
  parse: (value: unknown) => T | null,
  allowMissing: boolean,
  signal: AbortSignal,
): Promise<Fetched<T>> {
  try {
    const response = await fetch(path, { signal })
    if (allowMissing && response.status === 404) return { ok: true, data: null }
    if (!response.ok) return { ok: false }
    let value: unknown
    try {
      value = await response.json()
    } catch {
      return { ok: false }
    }
    const data = parse(value)
    return data === null ? { ok: false } : { ok: true, data }
  } catch {
    return { ok: false }
  }
}

function useLoaded<T>(
  path: string,
  parse: (value: unknown) => T | null,
  allowMissing: boolean,
): Loaded<T | null> {
  const [state, setState] = useState<Load<T | null>>({ kind: 'loading' })
  const [attempt, setAttempt] = useState(0)
  const retry = useCallback(() => setAttempt((value) => value + 1), [])

  useEffect(() => {
    let cancelled = false
    let controller: AbortController | null = null
    let timer: number | undefined
    setState({ kind: 'loading' })

    async function refresh(initial: boolean) {
      controller?.abort()
      const current = new AbortController()
      controller = current
      const result = await fetchChecked(path, parse, allowMissing, current.signal)
      if (cancelled || current.signal.aborted) return
      if (result.ok) {
        setState({ kind: 'ready', data: result.data })
      } else {
        setState((previous) => (initial || previous.kind !== 'ready' ? { kind: 'failed' } : previous))
      }
    }

    void refresh(true)
    timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh(false)
    }, REFRESH_MS)
    function handleVisibility() {
      if (document.visibilityState === 'visible') void refresh(false)
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      cancelled = true
      controller?.abort()
      if (timer !== undefined) window.clearInterval(timer)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [path, parse, allowMissing, attempt])

  if (state.kind === 'ready') return { kind: 'ready', data: state.data, retry }
  if (state.kind === 'failed') return { kind: 'failed', retry }
  return { kind: 'loading', retry }
}

export function useActivity(): Loaded<Activity> {
  const result = useLoaded('api/activity', parseActivityResponse, false)
  if (result.kind === 'ready' && result.data !== null) {
    return { kind: 'ready', data: result.data, retry: result.retry }
  }
  if (result.kind === 'ready') return { kind: 'failed', retry: result.retry }
  return result
}

export function usePerson(id: string): Loaded<PersonActivity | null> {
  const path = `api/people/${encodeURIComponent(id)}`
  return useLoaded(path, parsePersonResponse, true)
}
