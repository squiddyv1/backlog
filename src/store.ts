import { useSyncExternalStore } from 'react'
import type { Saved } from './domain/account'
import { changeBetween } from './domain/change'
import { decode, decodeValue, encode } from './domain/codec'
import { toDay } from './domain/day'
import { combine, emptyLibrary, rebase, reduce, revert } from './domain/library'
import { sampleLibrary } from './domain/sample'
import type { Action, Library } from './domain/types'

/** Where the library lived before there were accounts. */
const OLD_KEY = 'backlog.library'
const OLD_TAKEN_KEY = 'backlog.library.moved'
const cacheKey = (accountId: string) => `backlog.library.${accountId}`
const declinedKey = (accountId: string) => `backlog.declined.${accountId}`
const RETRY_MS = 5000
const WRITE_MS = 150

type Mode = 'own' | 'sample'

/** `base` is what the server had at `revision`. Any difference to `library` still has to be sent. */
interface Own {
  accountId: string
  revision: number
  base: Library
  library: Library
  onSignedOut: () => void
}

const listeners = new Set<() => void>()
let own: Own | null = null
let ready = false
let unsent = false
let sending: Promise<boolean> | null = null
let retry: number | undefined
let writing: number | undefined
let sample: Library | null = window.location.hash.startsWith('#sample') ? sampleLibrary(toDay(new Date())) : null

function notify(): void {
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function newId(): string {
  // randomUUID is missing when the page is opened over plain http from another device.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function readSaved(value: unknown): Saved | null {
  if (typeof value !== 'object' || value === null || !('revision' in value) || !('library' in value)) return null
  const library = decodeValue(value.library)
  return typeof value.revision === 'number' && library !== null ? { revision: value.revision, library } : null
}

/** The revision in this browser, read without unpacking years of play. index.html does the same. */
export function cachedRevision(accountId: string): string {
  return /^{"revision":(\d+)/.exec(localStorage.getItem(cacheKey(accountId)) ?? '')?.[1] ?? ''
}

function readCache(accountId: string): Omit<Own, 'accountId' | 'onSignedOut'> | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(cacheKey(accountId)) ?? 'null')
    const saved = readSaved(value)
    if (saved === null) return null
    const base = typeof value === 'object' && value !== null && 'base' in value ? decodeValue(value.base) : null
    return { ...saved, base: base ?? saved.library }
  } catch {
    return null
  }
}

function update(change: Partial<Pick<Own, 'revision' | 'base' | 'library'>>): void {
  if (own === null) return
  own = { ...own, ...change }
  writing ??= window.setTimeout(writeCache, WRITE_MS)
  notify()
}

/** Writing years of play takes a moment, so it waits until the change is on screen. */
function writeCache(): void {
  window.clearTimeout(writing)
  writing = undefined
  if (own === null) return
  const { accountId, revision, base, library } = own
  try {
    localStorage.setItem(cacheKey(accountId), JSON.stringify({ revision, library, ...(base === library ? {} : { base }) }))
  } catch {
    // The copy only helps offline. The server still gets the change.
  }
}

function setUnsent(next: boolean): void {
  if (unsent === next) return
  unsent = next
  notify()
}

/** Takes the server's copy and puts this browser's unsent changes on top. */
function accept(saved: Saved): void {
  if (own === null) return
  ready = true
  const library = own.library === own.base ? saved.library : rebase(saved.library, own.base, own.library)
  update({ revision: saved.revision, base: saved.library, library })
}

async function sendAll(): Promise<boolean> {
  const accountId = own?.accountId
  while (own !== null && own.accountId === accountId && own.library !== own.base) {
    const { revision, library } = own
    let response: Response
    let body: unknown
    try {
      response = await fetch('api/library', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ revision, change: changeBetween(own.base, library) }),
      })
      body = await response.json()
    } catch {
      return false
    }
    if (own === null || own.accountId !== accountId) return false
    if (response.status === 401) {
      own.onSignedOut()
      return false
    }
    const theirs = response.status === 409 ? readSaved(body) : null
    if (theirs !== null) accept(theirs)
    else if (response.ok) update({ revision: revision + 1, base: library })
    else return false
  }
  return own !== null
}

/** Sends unsent changes, and gives whether the server now has everything. */
export function flush(): Promise<boolean> {
  window.clearTimeout(retry)
  sending ??= sendAll().then((done) => {
    sending = null
    setUnsent(!done && own !== null)
    if (!done && own !== null) retry = window.setTimeout(flush, RETRY_MS)
    return done
  })
  return sending
}

/** Fetches what other devices saved. */
export async function refresh(): Promise<void> {
  if (own === null) return
  const { accountId } = own
  if (!(await flush())) return
  try {
    const response = await fetch(`api/library${ready ? `?since=${own.revision}` : ''}`)
    if (own?.accountId !== accountId) return
    if (response.status === 401) return own.onSignedOut()
    if (response.status === 204) return
    receive(accountId, await response.json())
  } catch {
    // The copy in this browser stays up. The next look tries again.
  }
  if (!ready) window.setTimeout(refresh, RETRY_MS)
}

/** Takes a library the server sent, unless this browser already has something newer. */
export function receive(accountId: string, value: unknown): void {
  const saved = readSaved(value)
  if (own?.accountId !== accountId || saved === null) return
  if (!ready || saved.revision > own.revision) accept(saved)
}

/** Shows the copy in this browser, if there is one. The server's copy comes with `receive` or `refresh`. */
export function openLibrary(accountId: string, onSignedOut: () => void): void {
  if (writing !== undefined) writeCache()
  const cache = readCache(accountId)
  own = { accountId, onSignedOut, ...(cache ?? { revision: 0, base: emptyLibrary, library: emptyLibrary }) }
  ready = cache !== null
  notify()
}

/** Forgets the copy in this browser, unless it holds changes that were never sent. */
export function closeLibrary(): void {
  if (writing !== undefined) writeCache()
  if (own !== null && own.library === own.base) localStorage.removeItem(cacheKey(own.accountId))
  own = null
  ready = false
  unsent = false
  window.clearTimeout(retry)
  notify()
}

window.addEventListener('online', () => void refresh())
window.addEventListener('pagehide', () => {
  if (writing !== undefined) writeCache()
})
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') void refresh()
  else if (writing !== undefined) writeCache()
})

export const currentLibrary = (): Library => sample ?? own?.library ?? emptyLibrary

/** Applies an action at once, sends it in the background, and gives its undo. */
export function dispatch(action: Action): () => void {
  const inSample = sample !== null
  const accountId = own?.accountId
  const before = currentLibrary()
  const after = reduce(before, action, Date.now(), newId)

  function show(library: Library): void {
    if (inSample) {
      sample = library
      notify()
    } else if (library !== own?.library) {
      update({ library })
      void flush()
    }
  }

  show(after)
  return () => {
    if ((sample !== null) !== inSample || own?.accountId !== accountId) return
    show(revert(currentLibrary(), before, after))
  }
}

export const useLibrary = (): Library => useSyncExternalStore(subscribe, currentLibrary)
export const useMode = (): Mode => useSyncExternalStore(subscribe, () => (sample !== null ? 'sample' : 'own'))
/** True when the last try to save failed. This browser then holds changes the server doesn't have. */
export const useUnsent = (): boolean => useSyncExternalStore(subscribe, () => unsent)
/** False until this browser has some copy of the library, so an unread one is never shown as empty. */
export const useLibraryReady = (): boolean => useSyncExternalStore(subscribe, () => ready)

export function enterSample(): void {
  sample = sampleLibrary(toDay(new Date()))
  notify()
}

export function leaveSample(): void {
  sample = null
  notify()
}

/** The games this browser had before accounts, unless there are none, someone took them, or this person said no. */
export function readOldLibrary(): Library | null {
  if (own === null || localStorage.getItem(declinedKey(own.accountId)) !== null) return null
  const library = decode(localStorage.getItem(OLD_KEY) ?? 'null')
  return library !== null && library.games.length > 0 ? library : null
}

/** Puts the old games in the open account. The old copy is kept under another name, and offered to nobody else. */
export function takeOldLibrary(): void {
  const old = readOldLibrary()
  if (old === null) return
  dispatch({ type: 'replace', library: combine(currentLibrary(), old) })
  localStorage.setItem(OLD_TAKEN_KEY, encode(old))
  localStorage.removeItem(OLD_KEY)
}

/** Leaves the old games for someone else, and stops offering them to this person. */
export function declineOldLibrary(): void {
  if (own !== null) localStorage.setItem(declinedKey(own.accountId), '1')
}
