import { useSyncExternalStore } from 'react'
import type { Account, AuthProblem } from './domain/account'
import { cachedRevision, closeLibrary, flush, openLibrary, receive, refresh } from './store'

/** `unknown` until the server or this browser's memory says who is here. */
export type AccountState = { kind: 'unknown' } | { kind: 'unreachable' } | { kind: 'out' } | { kind: 'in'; account: Account }

declare global {
  interface Window {
    /** index.html asks who is here before this code has even arrived. */
    firstAnswer?: Promise<Response> | undefined
  }
}

const KEY = 'backlog.account'
const listeners = new Set<() => void>()
let state: AccountState = { kind: 'unknown' }

function isAccount(value: unknown): value is Account {
  return typeof value === 'object' && value !== null
    && 'id' in value && typeof value.id === 'string'
    && 'name' in value && typeof value.name === 'string'
    && 'onboarded' in value && typeof value.onboarded === 'boolean'
    && 'shared' in value && typeof value.shared === 'boolean'
}

function remembered(): Account | null {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return isAccount(value) ? value : null
  } catch {
    return null
  }
}

function enter(account: Account): void {
  localStorage.setItem(KEY, JSON.stringify(account))
  if (state.kind !== 'in' || state.account.id !== account.id) openLibrary(account.id, leave)
  state = { kind: 'in', account }
  notify()
}

/** The server no longer knows this sign-in. Unsaved changes stay in the browser until the same person is back. */
function leave(): void {
  localStorage.removeItem(KEY)
  closeLibrary()
  state = { kind: 'out' }
  notify()
}

function notify(): void {
  for (const listener of [...listeners]) listener()
}

function post(path: string, body: object): Promise<Response> {
  return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
}

/** Finds out who is signed in. A person this browser knows gets in at once, and offline too. */
export async function checkAccount(): Promise<void> {
  const known = remembered()
  if (known) enter(known)
  else {
    state = { kind: 'unknown' }
    notify()
  }
  try {
    const response = await (window.firstAnswer ?? fetch(`api/session?since=${known ? `${known.id}.${cachedRevision(known.id)}` : ''}`))
    window.firstAnswer = undefined
    if (!response.ok) throw new Error(`Session check answered ${response.status}`)
    const body: unknown = await response.json()
    const account = typeof body === 'object' && body !== null && 'account' in body ? body.account : undefined
    if (isAccount(account)) {
      enter(account)
      if (typeof body === 'object' && body !== null && 'saved' in body && body.saved !== null) receive(account.id, body.saved)
      void flush()
    } else leave()
  } catch {
    window.firstAnswer = undefined
    if (known) return void refresh()
    state = { kind: 'unreachable' }
    notify()
  }
}

async function authenticate(path: string, name: string, password: string): Promise<AuthProblem | null> {
  try {
    const response = await post(path, { name, password })
    const body: unknown = await response.json()
    if (typeof body !== 'object' || body === null) return { error: 'unreachable' }
    if ('account' in body && isAccount(body.account)) {
      enter(body.account)
      void refresh()
      return null
    }
    const error = 'error' in body ? body.error : null
    if (error === 'wait') return { error, seconds: 'seconds' in body && typeof body.seconds === 'number' ? body.seconds : 30 }
    if (error === 'bad-name' || error === 'bad-password' || error === 'name-taken' || error === 'wrong') return { error }
  } catch {
    // Handled below, like any answer that makes no sense.
  }
  return { error: 'unreachable' }
}

/** Both sign the person in when they work, and give the problem when they don't. */
export const register = (name: string, password: string) => authenticate('api/register', name, password)
export const signIn = (name: string, password: string) => authenticate('api/sign-in', name, password)

/** Gives false, and changes nothing, when there are changes the server doesn't have yet. */
export async function signOut(): Promise<boolean> {
  if (!(await flush())) return false
  try {
    if (!(await post('api/sign-out', {})).ok) return false
  } catch {
    return false
  }
  leave()
  return true
}

/** Saves whether others can see this person's activity. Changes nothing when the server refuses. */
export async function setSharing(shared: boolean): Promise<boolean> {
  if (state.kind !== 'in') return false
  const accountId = state.account.id
  try {
    if (!(await post('api/sharing', { shared })).ok) return false
  } catch {
    return false
  }
  if (state.kind === 'in' && state.account.id === accountId) {
    enter({ ...state.account, shared })
  }
  return true
}

/** If the server can't be reached the first steps come back next time, which does no harm. */
export function finishOnboarding(): void {
  if (state.kind !== 'in') return
  enter({ ...state.account, onboarded: true })
  post('api/onboarded', {}).catch(() => {})
}

export function useAccount(): AccountState {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => state,
  )
}
