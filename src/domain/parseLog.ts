import { MONTH_NAMES, WEEKDAY_NAMES, addDays, pad, parseDay, weekday } from './day'
import type { Day, Game, Intent, Target } from './types'

export interface ParsedLine {
  title: string
  day: Day | null
  minutes: number | null
  progress: number | null
  command: 'start' | 'stop' | null
}

type TailMatch = { match: RegExpExecArray; rest: string }
/** Something read from the end of a line, and what is left in front of it. */
type Found<T> = { rest: string; value: T }

const MAX_DAYS_AGO = 3660

/** `monday` and `mon`, each with its place in `names`. */
const placesOf = (names: string[]) => new Map(names.flatMap((name, index) => [name, name.slice(0, 3)].map(word => [word.toLowerCase(), index] as const)))
const WEEKDAY_NUMBERS = placesOf(WEEKDAY_NAMES)
const MONTH_NUMBERS = placesOf(MONTH_NAMES)

function matchTail(text: string, pattern: RegExp): TailMatch | null {
  const match = pattern.exec(text)
  if (!match) return null
  return { match, rest: text.slice(0, match.index).trim() }
}

function recentMonthDay(month: number, date: number, today: Day): Day | null {
  const todayYear = Number(today.slice(0, 4))
  for (let year = todayYear; year >= todayYear - 8; year -= 1) {
    const candidate = parseDay(`${pad(year, 4)}-${pad(month + 1, 2)}-${pad(date, 2)}`)
    if (candidate !== null && candidate <= today) return candidate
  }
  return null
}

function matchDay(text: string, today: Day): Found<Day> | null {
  const iso = matchTail(text, /(?:^|\s+)(\d{4}-\d{2}-\d{2})$/)
  if (iso) {
    const value = parseDay(iso.match[1] ?? '')
    if (value === null || value > today) return null
    return { rest: iso.rest, value }
  }

  const relativeWord = matchTail(text, /(?:^|\s+)(today|yesterday)$/i)
  if (relativeWord) {
    const word = (relativeWord.match[1] ?? '').toLowerCase()
    return { rest: relativeWord.rest, value: word === 'today' ? today : addDays(today, -1) }
  }

  const daysAgo = matchTail(text, /(?:^|\s+)(\d+)\s*d(?:ays?)?\s+ago$/i)
  if (daysAgo) {
    const count = Number(daysAgo.match[1])
    if (count > MAX_DAYS_AGO) return null
    return { rest: daysAgo.rest, value: addDays(today, -count) }
  }

  const wordTail = matchTail(text, /(?:^|\s+)([a-zA-Z]+)$/)
  if (wordTail) {
    const number = WEEKDAY_NUMBERS.get((wordTail.match[1] ?? '').toLowerCase())
    if (number !== undefined) {
      let delta = (weekday(today) - number + 7) % 7
      if (delta === 0) delta = 7
      return { rest: wordTail.rest, value: addDays(today, -delta) }
    }
  }

  const dayMonth = matchTail(text, /(?:^|\s+)(?:(\d{1,2})\s+([a-zA-Z]+)|([a-zA-Z]+)\s+(\d{1,2}))$/)
  if (dayMonth) {
    const [, dateFirst, monthLast, monthFirst, dateLast] = dayMonth.match
    const month = MONTH_NUMBERS.get((monthLast ?? monthFirst ?? '').toLowerCase())
    const value = month === undefined ? null : recentMonthDay(month, Number(dateFirst ?? dateLast), today)
    return value === null ? null : { rest: dayMonth.rest, value }
  }

  return null
}

function matchDuration(text: string): Found<number> | null {
  const pattern = /(?:^|\s+)(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?(?:\s*(\d+)\s*(?:minutes?|mins?|m)?)?|(\d+)\s*(?:minutes?|mins?|m))$/i
  const found = matchTail(text, pattern)
  if (!found) return null
  const [, hours, extra, alone] = found.match
  const minutes = Math.round(Number(hours ?? 0) * 60 + Number(extra ?? alone ?? 0))
  return minutes < 1 || minutes > 1440 ? null : { rest: found.rest, value: minutes }
}

function matchProgress(text: string): Found<number> | null {
  const found = matchTail(text, /(?:^|\s+)(\d{1,3})%$/)
  if (!found) return null
  const value = Number(found.match[1])
  return value > 100 ? null : { rest: found.rest, value }
}

function readCommand(
  text: string,
  rest: string,
  existing: Set<string>,
  running: Game | null,
  hasTime: boolean,
): { command: 'start' | 'stop'; title: string } | null {
  if (existing.has(text.trim().toLowerCase())) return null
  const start = hasTime ? null : /^(.*\S)\s+start$/i.exec(rest) ?? /^start\s+(\S.*)$/i.exec(rest)
  if (start) return { command: 'start', title: start[1] ?? '' }
  const stop = running === null ? null : /^(?:(.*\S)\s+)?stop$/i.exec(rest)
  if (running === null || stop === null) return null
  const title = stop[1] ?? ''
  return title === '' || matchGames(title, [running]).length > 0 ? { command: 'stop', title } : null
}

/** `picked` is a name chosen from the suggestions. Like a title on the shelf, it is never read as a time or a day. */
export function parseLine(
  text: string,
  games: Game[],
  today: Day,
  picked: string | null = null,
  running: Game | null = null,
): ParsedLine {
  const existing = new Set(games.map(game => game.title.trim().toLowerCase()))
  if (picked !== null) existing.add(picked.toLowerCase())
  let rest = text.trim()
  let day: Day | null = null
  let minutes: number | null = null
  let progress: number | null = null

  // Each kind counts once, from the end of the line to the front.
  while (rest !== '' && !existing.has(rest.toLowerCase())) {
    const foundDay: Found<Day> | null = day === null ? matchDay(rest, today) : null
    const foundMinutes: Found<number> | null = foundDay === null && minutes === null ? matchDuration(rest) : null
    const foundProgress: Found<number> | null = foundDay === null && foundMinutes === null && progress === null ? matchProgress(rest) : null
    const found = foundDay ?? foundMinutes ?? foundProgress
    if (found === null) break
    day = foundDay?.value ?? day
    minutes = foundMinutes?.value ?? minutes
    progress = foundProgress?.value ?? progress
    rest = found.rest
  }

  if (progress === null && day === null) {
    const found = readCommand(text, rest, existing, running, minutes !== null)
    if (found !== null) {
      return {
        title: found.title,
        day: null,
        minutes: found.command === 'stop' ? minutes : null,
        progress: null,
        command: found.command,
      }
    }
  }

  // "Black Friday" typed as a new game is a title, not a day.
  const lastWord = text.trim().split(/\s+/).at(-1)?.toLowerCase() ?? ''
  const onlyWeekday = minutes === null && progress === null && WEEKDAY_NUMBERS.has(lastWord)
  if (onlyWeekday && rest !== '' && matchGames(rest, games).length === 0) {
    return { title: text.trim(), day: null, minutes, progress, command: null }
  }

  return { title: rest.trim(), day, minutes, progress, command: null }
}

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Games never change in place, so a title is worked out once and not on every key press. */
const normalTitles = new WeakMap<Game, string>()

function normalTitle(game: Game): string {
  const known = normalTitles.get(game)
  if (known !== undefined) return known
  const title = normalize(game.title)
  normalTitles.set(game, title)
  return title
}

function matchRank(query: string, title: string): number | null {
  if (title === query) return 0
  if (title.startsWith(query)) return 1
  const words = title.split(' ')
  if (words.slice(1).some(word => word.startsWith(query))) return 2
  if (title.includes(query)) return 3
  const compact = query.replaceAll(' ', '')
  if (compact.length >= 4 && title.replaceAll(' ', '').includes(compact)) return 3
  const initials = words.map(word => word.charAt(0)).join('')
  if (initials === compact) return 4
  for (let start = 1; start < words.length; start += 1) {
    const suffixInitials = words.slice(start).map(word => word.charAt(0)).join('')
    if (suffixInitials === compact) return 4
  }
  return null
}

export function matchGames(title: string, games: Game[]): Game[] {
  const query = normalize(title)
  if (query === '') return []
  const ranked: { game: Game; rank: number; length: number; index: number }[] = []
  games.forEach((game, index) => {
    const normalizedTitle = normalTitle(game)
    const rank = matchRank(query, normalizedTitle)
    if (rank !== null) ranked.push({ game, rank, length: normalizedTitle.length, index })
  })
  ranked.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    const playingA = a.game.status === 'playing' ? 0 : 1
    const playingB = b.game.status === 'playing' ? 0 : 1
    if (playingA !== playingB) return playingA - playingB
    if (a.length !== b.length) return a.length - b.length
    return a.index - b.index
  })
  return ranked.map(entry => entry.game)
}

export function toIntent(line: ParsedLine, target: Target | null, today: Day): Intent {
  if (line.command === 'stop') return { kind: 'stop', minutes: line.minutes }
  if (line.command === 'start') return target === null ? { kind: 'empty' } : { kind: 'start', target }
  if (target === null) return { kind: 'empty' }
  if (line.minutes !== null || line.progress !== null) {
    return {
      kind: 'log',
      target,
      day: line.day ?? today,
      minutes: line.minutes,
      progress: line.progress,
    }
  }
  if (target.kind === 'existing') return { kind: 'open', game: target.game }
  return { kind: 'add', title: target.title }
}
