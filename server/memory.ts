import { DatabaseSync } from 'node:sqlite'

const DAY_MS = 24 * 60 * 60 * 1000
/** Answers are used this long, and refreshed in the background once they are older than a week. */
const KEEP_MS = 90 * DAY_MS
const FRESH_MS = 7 * DAY_MS

/** Remembers what the stores answered, also after a restart. Losing the file only costs time. */
export function openMemory(path: string, clock: () => number = Date.now) {
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = OFF')
  db.exec('CREATE TABLE IF NOT EXISTS answers (kind TEXT, title TEXT, answer TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (kind, title)) WITHOUT ROWID')
  db.prepare('DELETE FROM answers WHERE at < ?').run(clock() - KEEP_MS)
  const select = db.prepare('SELECT answer, at FROM answers WHERE kind = ? AND title = ?')
  const insert = db.prepare('INSERT OR REPLACE INTO answers (kind, title, answer, at) VALUES (?, ?, ?, ?)')

  return {
    /** `find`, but asked once per title. Gives JSON text, ready to send. A failure is not remembered. */
    remember(kind: string, find: (title: string) => Promise<unknown>): (title: string) => Promise<string> {
      const asking = new Map<string, Promise<string>>()

      function ask(title: string, key: string): Promise<string> {
        const running = asking.get(key)
        if (running) return running
        const answer = find(title).then((found) => {
          const text = JSON.stringify(found)
          insert.run(kind, key, text, clock())
          return text
        })
        asking.set(key, answer)
        const done = () => asking.delete(key)
        answer.then(done, done)
        return answer
      }

      return async (title) => {
        const key = title.toLowerCase()
        const known = select.get(kind, key)
        if (known === undefined || typeof known.answer !== 'string') return ask(title, key)
        if (Number(known.at) < clock() - FRESH_MS) ask(title, key).catch(() => {})
        return known.answer
      }
    },
    close: () => db.close(),
  }
}
