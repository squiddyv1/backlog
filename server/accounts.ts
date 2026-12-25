import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { chmodSync, closeSync, existsSync, mkdirSync, openSync } from 'node:fs'
import { dirname } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { NAME_LENGTH, PASSWORD_LENGTH } from '../src/domain/account.ts'
import type { Account, Saved } from '../src/domain/account.ts'
import { decode } from '../src/domain/codec.ts'
import type { Library } from '../src/domain/types.ts'

export type RegisterResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; error: 'bad-name' | 'bad-password' | 'name-taken' }

export type SignInResult =
  | { ok: true; account: Account; token: string }
  | { ok: false; error: 'wrong' }
  | { ok: false; error: 'wait'; seconds: number }

export type SaveResult =
  | { ok: true; revision: number }
  | { ok: false; saved: Saved }

export type SetPasswordResult =
  | { ok: true }
  | { ok: false; error: 'unknown' | 'bad-password' }

export interface SharedAccount {
  id: string
  name: string
  revision: number
}

export interface Accounts {
  register(name: string, password: string): Promise<RegisterResult>
  signIn(name: string, password: string): Promise<SignInResult>
  signOut(token: string): void
  accountFor(token: string): Account | null
  markOnboarded(userId: string): void
  revisionOf(userId: string): number
  readLibrary(userId: string): Saved
  saveLibrary(userId: string, revision: number, library: Library): SaveResult
  setPassword(name: string, password: string): Promise<SetPasswordResult>
  setShared(userId: string, shared: boolean): void
  sharedAccounts(): SharedAccount[]
  close(): void
}

const SCRYPT = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }
const KEY_LENGTH = 64
const SALT_LENGTH = 16
const TOKEN_LENGTH = 32
export const SESSION_MS = 90 * 24 * 60 * 60 * 1000
const MAX_TRIES = 5
const WAIT_MS = 30_000
const MAX_WATCHED_NAMES = 1000
const EMPTY_LIBRARY: Library = { version: 1, games: [], sessions: [], timer: null }

// A real scrypt output for a fixed salt, used to spend the same time on unknown names.
const DUMMY_SALT = Buffer.from('eecf37101fc67f151e7a07bac74b2815', 'hex')
const DUMMY_HASH = Buffer.from(
  '296a4970ba7bd7a4e667950968a7c32ecca6ffa105c11335bfe5f07f03f7a633' +
    '63368771a77faeac88a874a3bd8b15a633391356f7827d743f5c222c82f10198',
  'hex',
)

interface Attempt {
  failures: number
  waitUntil: number
}

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password, salt, KEY_LENGTH, SCRYPT, (error, key) => {
      if (error) reject(error)
      else resolve(key)
    })
  })
}

async function makeHash(password: string): Promise<{ hash: string; salt: string }> {
  const salt = randomBytes(SALT_LENGTH)
  const key = await derive(password, salt)
  return { hash: key.toString('hex'), salt: salt.toString('hex') }
}

async function checkHash(password: string, hashHex: string, saltHex: string): Promise<boolean> {
  const expected = Buffer.from(hashHex, 'hex')
  const salt = Buffer.from(saltHex, 'hex')
  const key = await derive(password, salt)
  return expected.length === key.length && timingSafeEqual(expected, key)
}

async function burnTime(password: string): Promise<void> {
  const key = await derive(password, DUMMY_SALT)
  timingSafeEqual(key, DUMMY_HASH)
}

function nameKey(name: string): string {
  return name.trim().normalize('NFKC').toLowerCase()
}

function validName(name: string): string | null {
  const trimmed = name.trim()
  if (trimmed.length < NAME_LENGTH.min || trimmed.length > NAME_LENGTH.max) return null
  return trimmed
}

function validPassword(password: string): boolean {
  return password.length >= PASSWORD_LENGTH.min && password.length <= PASSWORD_LENGTH.max
}

function newToken(): string {
  return randomBytes(TOKEN_LENGTH).toString('base64url')
}

function tokenHash(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

function toAccount(row: Record<string, unknown>): Account {
  const id = row.id
  const name = row.name
  if (typeof id !== 'string' || typeof name !== 'string') throw new Error('Account row is malformed')
  return {
    id,
    name,
    onboarded: Number(row.onboarded) === 1,
    shared: Number(row.shared) === 1,
  }
}

export function openAccounts(path: string, clock: () => number = Date.now): Accounts {
  if (path !== ':memory:') {
    const dir = dirname(path)
    const freshDir = !existsSync(dir)
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    if (freshDir) chmodSync(dir, 0o700)
    if (!existsSync(path)) {
      closeSync(openSync(path, 'a', 0o600))
      chmodSync(path, 0o600)
    }
  }

  const db = new DatabaseSync(path)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      name_key TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      onboarded INTEGER NOT NULL DEFAULT 0,
      shared INTEGER NOT NULL DEFAULT 1,
      revision INTEGER NOT NULL DEFAULT 0,
      library TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS sessions_expires ON sessions(expires_at);
  `)
  const columns = db.prepare('PRAGMA table_info(users)').all()
  if (!columns.some(column => String(column.name) === 'shared')) {
    db.exec('ALTER TABLE users ADD COLUMN shared INTEGER NOT NULL DEFAULT 1')
  }

  const insertUser = db.prepare(
    'INSERT INTO users (id, name, name_key, password_hash, password_salt, onboarded, revision, library, created_at) VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?)',
  )
  const selectUserByNameKey = db.prepare(
    'SELECT id, name, password_hash, password_salt, onboarded, shared FROM users WHERE name_key = ?',
  )
  const insertSession = db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)')
  const selectSession = db.prepare(
    'SELECT users.id AS id, users.name AS name, users.onboarded AS onboarded, users.shared AS shared FROM sessions JOIN users ON users.id = sessions.user_id WHERE sessions.token_hash = ? AND sessions.expires_at > ?',
  )
  const deleteSession = db.prepare('DELETE FROM sessions WHERE token_hash = ?')
  const deleteExpiredSessions = db.prepare('DELETE FROM sessions WHERE expires_at <= ?')
  const deleteUserSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?')
  const updateOnboarded = db.prepare('UPDATE users SET onboarded = 1 WHERE id = ?')
  const updateShared = db.prepare('UPDATE users SET shared = ? WHERE id = ?')
  const selectLibrary = db.prepare('SELECT revision, library FROM users WHERE id = ?')
  const selectRevision = db.prepare('SELECT revision FROM users WHERE id = ?')
  const updateLibrary = db.prepare(
    'UPDATE users SET library = ?, revision = revision + 1 WHERE id = ? AND revision = ? RETURNING revision',
  )
  const updatePassword = db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?')
  const selectShared = db.prepare('SELECT id, name, revision FROM users WHERE shared = 1 ORDER BY name_key')

  /** The library each account has now, so it isn't unpacked again for every request. The revision tells whether it still holds. */
  const unpacked = new Map<string, Saved>()
  const attempts = new Map<string, Attempt>()
  const now = () => clock()
  deleteExpiredSessions.run(now())

  function waitSeconds(key: string, current: number): number | null {
    const attempt = attempts.get(key)
    if (attempt === undefined) return null
    if (attempt.waitUntil > current) return Math.max(1, Math.ceil((attempt.waitUntil - current) / 1000))
    if (attempt.waitUntil > 0) attempts.delete(key)
    return null
  }

  /** Counts a try before its password is checked, so tries sent together can't slip past the limit. */
  function countTry(key: string, current: number): void {
    const oldest = attempts.keys().next().value
    if (attempts.size >= MAX_WATCHED_NAMES && oldest !== undefined) attempts.delete(oldest)
    const failures = (attempts.get(key)?.failures ?? 0) + 1
    if (failures >= MAX_TRIES) attempts.set(key, { failures, waitUntil: current + WAIT_MS })
    else attempts.set(key, { failures, waitUntil: 0 })
  }

  async function register(name: string, password: string): Promise<RegisterResult> {
    const trimmed = validName(name)
    if (trimmed === null) return { ok: false, error: 'bad-name' }
    if (!validPassword(password)) return { ok: false, error: 'bad-password' }
    const key = nameKey(trimmed)
    if (selectUserByNameKey.get(key) !== undefined) return { ok: false, error: 'name-taken' }
    const { hash, salt } = await makeHash(password)
    if (selectUserByNameKey.get(key) !== undefined) return { ok: false, error: 'name-taken' }

    const id = randomUUID()
    const token = newToken()
    const created = now()
    db.exec('BEGIN IMMEDIATE')
    try {
      insertUser.run(id, trimmed, key, hash, salt, JSON.stringify(EMPTY_LIBRARY), created)
      insertSession.run(tokenHash(token), id, created + SESSION_MS)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      if (error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
        return { ok: false, error: 'name-taken' }
      }
      throw error
    }
    attempts.delete(key)
    return { ok: true, account: { id, name: trimmed, onboarded: false, shared: true }, token }
  }

  async function signIn(name: string, password: string): Promise<SignInResult> {
    if (validName(name) === null || !validPassword(password)) return { ok: false, error: 'wrong' }
    const key = nameKey(name)
    const current = now()
    const wait = waitSeconds(key, current)
    if (wait !== null) return { ok: false, error: 'wait', seconds: wait }
    countTry(key, current)

    const row = selectUserByNameKey.get(key)
    if (row === undefined) {
      await burnTime(password)
      return { ok: false, error: 'wrong' }
    }

    const hash = row.password_hash
    const salt = row.password_salt
    const matches =
      typeof hash === 'string' && typeof salt === 'string' ? await checkHash(password, hash, salt) : false
    if (!matches) return { ok: false, error: 'wrong' }

    attempts.delete(key)
    const account = toAccount(row)
    const token = newToken()
    const created = now()
    deleteExpiredSessions.run(created)
    insertSession.run(tokenHash(token), account.id, created + SESSION_MS)
    return { ok: true, account, token }
  }

  function signOut(token: string): void {
    if (token !== '') deleteSession.run(tokenHash(token))
  }

  function accountFor(token: string): Account | null {
    if (token === '') return null
    const row = selectSession.get(tokenHash(token), now())
    return row === undefined ? null : toAccount(row)
  }

  function markOnboarded(userId: string): void {
    updateOnboarded.run(userId)
  }

  function readLibrary(userId: string): Saved {
    const ready = unpacked.get(userId)
    if (ready !== undefined && ready.revision === revisionOf(userId)) return ready
    const row = selectLibrary.get(userId)
    if (row === undefined) throw new Error('Account not found')
    const revision = Number(row.revision)
    const text = row.library
    if (!Number.isInteger(revision) || typeof text !== 'string') throw new Error('Library row is malformed')
    const library = decode(text)
    if (library === null) throw new Error('Stored library is invalid')
    const saved = { revision, library }
    unpacked.set(userId, saved)
    return saved
  }

  function revisionOf(userId: string): number {
    return Number(selectRevision.get(userId)?.revision)
  }

  function saveLibrary(userId: string, revision: number, library: Library): SaveResult {
    const row = updateLibrary.get(JSON.stringify(library), userId, revision)
    if (row === undefined) return { ok: false, saved: readLibrary(userId) }
    const next = Number(row.revision)
    unpacked.set(userId, { revision: next, library })
    return { ok: true, revision: next }
  }

  async function setPassword(name: string, password: string): Promise<SetPasswordResult> {
    if (!validPassword(password)) return { ok: false, error: 'bad-password' }
    const key = nameKey(name)
    const row = selectUserByNameKey.get(key)
    if (row === undefined) return { ok: false, error: 'unknown' }
    const id = row.id
    if (typeof id !== 'string') throw new Error('Account row is malformed')
    const { hash, salt } = await makeHash(password)
    db.exec('BEGIN IMMEDIATE')
    try {
      updatePassword.run(hash, salt, id)
      deleteUserSessions.run(id)
      db.exec('COMMIT')
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
    attempts.delete(key)
    return { ok: true }
  }

  function setShared(userId: string, shared: boolean): void {
    updateShared.run(shared ? 1 : 0, userId)
  }

  function sharedAccounts(): SharedAccount[] {
    return selectShared.all().map((row) => {
      const id = row.id
      const name = row.name
      const revision = Number(row.revision)
      if (typeof id !== 'string' || typeof name !== 'string' || !Number.isInteger(revision)) {
        throw new Error('Account row is malformed')
      }
      return { id, name, revision }
    })
  }

  let closed = false
  function close(): void {
    if (closed) return
    closed = true
    db.close()
  }

  return {
    register,
    signIn,
    signOut,
    accountFor,
    markOnboarded,
    revisionOf,
    readLibrary,
    saveLibrary,
    setPassword,
    setShared,
    sharedAccounts,
    close,
  }
}
