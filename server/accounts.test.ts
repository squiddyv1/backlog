import { mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { decode } from '../src/domain/codec.ts'
import type { Library } from '../src/domain/types.ts'
import type { Accounts } from './accounts.ts'
import { openAccounts } from './accounts.ts'

const EMPTY: Library = { version: 1, games: [], sessions: [], timer: null }

function libraryWith(title: string): Library {
  const library = decode(JSON.stringify({
    version: 1,
    games: [{
      id: 'game-1',
      title,
      platform: 'PC',
      status: 'playing',
      progress: 0,
      note: '',
      art: { kind: 'auto' },
      addedAt: 1,
    }],
    sessions: [],
  }))
  if (library === null) throw new Error('Test library did not decode')
  return library
}

describe('accounts', () => {
  let dir: string
  let path: string
  let now: number
  let accounts: Accounts

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'backlog-accounts-'))
    path = join(dir, 'data', 'backlog.db')
    now = 1_000_000
    accounts = openAccounts(path, () => now)
  })

  afterEach(() => {
    accounts.close()
    rmSync(dir, { recursive: true, force: true })
  })

  it('creates the data folder and file with private permissions', () => {
    expect(statSync(join(dir, 'data')).mode & 0o777).toBe(0o700)
    expect(statSync(path).mode & 0o777).toBe(0o600)
  })

  it('registers trimmed names and refuses duplicates ignoring case and form', async () => {
    const first = await accounts.register('  Alice  ', 'password1')
    expect(first.ok).toBe(true)
    if (!first.ok) return
    expect(first.account.name).toBe('Alice')
    expect(first.account.onboarded).toBe(false)
    expect(accounts.accountFor(first.token)?.name).toBe('Alice')
    expect(accounts.accountFor(first.token)?.shared).toBe(true)

    expect(await accounts.register('alice', 'password2')).toEqual({ ok: false, error: 'name-taken' })
    expect(await accounts.register('ALICE', 'password2')).toEqual({ ok: false, error: 'name-taken' })

    const composed = await accounts.register('Café', 'password1')
    expect(composed.ok).toBe(true)
    expect(await accounts.register('Cafe\u0301', 'password1')).toEqual({ ok: false, error: 'name-taken' })
  })

  it('refuses bad names and passwords', async () => {
    expect(await accounts.register('', 'password1')).toEqual({ ok: false, error: 'bad-name' })
    expect(await accounts.register('   ', 'password1')).toEqual({ ok: false, error: 'bad-name' })
    expect(await accounts.register('a'.repeat(41), 'password1')).toEqual({ ok: false, error: 'bad-name' })
    expect(await accounts.register('Alice', 'short')).toEqual({ ok: false, error: 'bad-password' })
    expect(await accounts.register('Alice', 'p'.repeat(201))).toEqual({ ok: false, error: 'bad-password' })
  })

  it('signs in and out', async () => {
    const registered = await accounts.register('Alice', 'password1')
    if (!registered.ok) throw new Error('Register failed')
    accounts.signOut(registered.token)
    expect(accounts.accountFor(registered.token)).toBeNull()

    expect(await accounts.signIn('alice', 'wrong-password')).toEqual({ ok: false, error: 'wrong' })
    expect(await accounts.signIn('nobody', 'password1')).toEqual({ ok: false, error: 'wrong' })

    const signedIn = await accounts.signIn('  ALICE ', 'password1')
    expect(signedIn.ok).toBe(true)
    if (!signedIn.ok) return
    expect(signedIn.account.id).toBe(registered.account.id)
    expect(accounts.accountFor(signedIn.token)?.name).toBe('Alice')
  })

  it('ends sign-ins after 90 days and drops them on open', async () => {
    const registered = await accounts.register('Alice', 'password1')
    if (!registered.ok) throw new Error('Register failed')
    now += 90 * 24 * 60 * 60 * 1000 - 1
    expect(accounts.accountFor(registered.token)).not.toBeNull()
    now += 1
    expect(accounts.accountFor(registered.token)).toBeNull()

    const second = await accounts.register('Bob', 'password1')
    if (!second.ok) throw new Error('Register failed')
    accounts.close()
    now += 91 * 24 * 60 * 60 * 1000
    accounts = openAccounts(path, () => now)
    expect(accounts.accountFor(second.token)).toBeNull()
  })

  it('makes a name wait 30 seconds after 5 wrong tries', async () => {
    await accounts.register('Alice', 'password1')
    for (let i = 0; i < 5; i += 1) {
      expect(await accounts.signIn('Alice', 'wrong-password')).toEqual({ ok: false, error: 'wrong' })
    }
    expect(await accounts.signIn('Alice', 'wrong-password')).toEqual({ ok: false, error: 'wait', seconds: 30 })
    now += 10_000
    expect(await accounts.signIn('Alice', 'wrong-password')).toEqual({ ok: false, error: 'wait', seconds: 20 })
    now += 21_000
    const ok = await accounts.signIn('Alice', 'password1')
    expect(ok.ok).toBe(true)
  })

  it('counts guesses that arrive at the same time', async () => {
    await accounts.register('Alice', 'password1')
    const tries = await Promise.all(Array.from({ length: 12 }, () => accounts.signIn('Alice', 'wrong-password')))
    expect(tries.filter((result) => !result.ok && result.error === 'wrong')).toHaveLength(5)
  })

  it('keeps each person’s library separate and saves with compare-and-set', async () => {
    const alice = await accounts.register('Alice', 'password1')
    const bob = await accounts.register('Bob', 'password1')
    if (!alice.ok || !bob.ok) throw new Error('Register failed')

    expect(accounts.readLibrary(alice.account.id)).toEqual({ revision: 0, library: EMPTY })

    const first = libraryWith('Hades')
    expect(accounts.saveLibrary(alice.account.id, 0, first)).toEqual({ ok: true, revision: 1 })
    expect(accounts.saveLibrary(alice.account.id, 0, libraryWith('Celeste'))).toEqual({
      ok: false,
      saved: { revision: 1, library: first },
    })
    expect(accounts.saveLibrary(alice.account.id, 1, libraryWith('Celeste'))).toEqual({ ok: true, revision: 2 })
    expect(accounts.readLibrary(alice.account.id).library.games[0]?.title).toBe('Celeste')
    expect(accounts.readLibrary(bob.account.id)).toEqual({ revision: 0, library: EMPTY })
  })

  it('marks an account as onboarded', async () => {
    const registered = await accounts.register('Alice', 'password1')
    if (!registered.ok) throw new Error('Register failed')
    accounts.markOnboarded(registered.account.id)
    expect(accounts.accountFor(registered.token)?.onboarded).toBe(true)
  })

  it('shares new accounts by default and lets them hide and share again', async () => {
    const alice = await accounts.register('Alice', 'password1')
    if (!alice.ok) throw new Error('Register failed')
    expect(alice.account.shared).toBe(true)
    expect(accounts.sharedAccounts()).toEqual([{ id: alice.account.id, name: 'Alice', revision: 0 }])

    accounts.setShared(alice.account.id, false)
    expect(accounts.accountFor(alice.token)?.shared).toBe(false)
    expect(accounts.sharedAccounts()).toEqual([])
    const hiddenSignIn = await accounts.signIn('Alice', 'password1')
    if (!hiddenSignIn.ok) throw new Error('Sign in failed')
    expect(hiddenSignIn.account.shared).toBe(false)

    accounts.setShared(alice.account.id, true)
    expect(accounts.accountFor(alice.token)?.shared).toBe(true)
    expect(accounts.sharedAccounts()).toEqual([{ id: alice.account.id, name: 'Alice', revision: 0 }])
  })

  it('adds shared to an old database without losing data', async () => {
    accounts.close()
    const oldPath = join(dir, 'old.db')
    const db = new DatabaseSync(oldPath)
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL UNIQUE,
        password_hash TEXT NOT NULL,
        password_salt TEXT NOT NULL,
        onboarded INTEGER NOT NULL DEFAULT 0,
        revision INTEGER NOT NULL DEFAULT 0,
        library TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE sessions (
        token_hash TEXT PRIMARY KEY,
        user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
        expires_at INTEGER NOT NULL
      );
    `)
    db.prepare(
      'INSERT INTO users (id, name, name_key, password_hash, password_salt, onboarded, revision, library, created_at) VALUES (?, ?, ?, ?, ?, 1, 2, ?, ?)',
    ).run('old-id', 'Old', 'old', 'hash', 'salt', JSON.stringify(EMPTY), 5)
    db.close()

    accounts = openAccounts(oldPath, () => now)
    expect(accounts.sharedAccounts()).toEqual([{ id: 'old-id', name: 'Old', revision: 2 }])
    expect(accounts.readLibrary('old-id')).toEqual({ revision: 2, library: EMPTY })
    accounts.setShared('old-id', false)
    expect(accounts.sharedAccounts()).toEqual([])
    accounts.setShared('old-id', true)
    expect(accounts.sharedAccounts()).toEqual([{ id: 'old-id', name: 'Old', revision: 2 }])
  })

  it('sets a new password and ends every sign-in of that person', async () => {
    const first = await accounts.register('Alice', 'password1')
    if (!first.ok) throw new Error('Register failed')
    const second = await accounts.signIn('Alice', 'password1')
    if (!second.ok) throw new Error('Sign in failed')

    expect(await accounts.setPassword('Nobody', 'password2')).toEqual({ ok: false, error: 'unknown' })
    expect(await accounts.setPassword('Alice', 'short')).toEqual({ ok: false, error: 'bad-password' })
    expect(await accounts.setPassword('  ALICE ', 'password2')).toEqual({ ok: true })

    expect(accounts.accountFor(first.token)).toBeNull()
    expect(accounts.accountFor(second.token)).toBeNull()
    expect(await accounts.signIn('Alice', 'password1')).toEqual({ ok: false, error: 'wrong' })
    const again = await accounts.signIn('Alice', 'password2')
    expect(again.ok).toBe(true)
  })
})
