import { addDays, parseDay, weekday } from './day'
import type { Day, Game, Intent, Target } from './types'

export interface ParsedLine {
  title: string
  day: Day | null
  minutes: number | null
  progress: number | null
  command: 'start' | 'stop' | null
}

type TokenKind = 'day' | 'minutes' | 'progress'

type TokenMatch =
  | { kind: 'day'; rest: string; value: Day }
  | { kind: 'minutes'; rest: string; value: number }
  | { kind: 'progress'; rest: string; value: number }

type TailMatch = { match: RegExpExecArray; rest: string }

type Matcher = {
  kind: TokenKind
  match: (rest: string, today: Day) => TokenMatch | null
}

const MAX_DAYS_AGO = 3660

const WEEKDAY_NUMBERS = new Map(Object.entries({
  sunday: 0,
  sun: 0,
  monday: 1,
  mon: 1,
  tuesday: 2,
  tue: 2,
  wednesday: 3,
  wed: 3,
  thursday: 4,
  thu: 4,
  friday: 5,
  fri: 5,
  saturday: 6,
  sat: 6,
}))

const MONTH_NUMBERS = new Map(Object.entries({
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
}))

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0')
}

function matchTail(text: string, pattern: RegExp): TailMatch | null {
  const match = pattern.exec(text)
  if (!match) return null
  return { match, rest: text.slice(0, match.index).trim() }
}

function recentMonthDay(month: number, date: number, today: Day): Day | null {
  const todayYear = Number(today.slice(0, 4))
  for (let year = todayYear; year >= todayYear - 8; year -= 1) {
    const candidate = parseDay(`${pad(year, 4)}-${pad(month, 2)}-${pad(date, 2)}`)
    if (candidate !== null && candidate <= today) return candidate
  }
  return null
}

function matchDay(text: string, today: Day): { rest: string; value: Day } | null {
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

  const dayMonth = matchTail(text, /(?:^|\s+)(\d{1,2})\s+([a-zA-Z]+)$/)
  if (dayMonth) {
    const date = Number(dayMonth.match[1])
    const month = MONTH_NUMBERS.get((dayMonth.match[2] ?? '').toLowerCase())
    if (month === undefined) return null
    const value = recentMonthDay(month, date, today)
    if (value === null) return null
    return { rest: dayMonth.rest, value }
  }

  const monthDay = matchTail(text, /(?:^|\s+)([a-zA-Z]+)\s+(\d{1,2})$/)
  if (monthDay) {
    const month = MONTH_NUMBERS.get((monthDay.match[1] ?? '').toLowerCase())
    const date = Number(monthDay.match[2])
    if (month === undefined) return null
    const value = recentMonthDay(month, date, today)
    if (value === null) return null
    return { rest: monthDay.rest, value }
  }

  return null
}

function matchDuration(text: string): { rest: string; value: number } | null {
  const pattern = /(?:^|\s+)(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?(?:\s*(\d+)\s*(?:minutes?|mins?|m)?)?|(\d+)\s*(?:minutes?|mins?|m))$/i
  const found = matchTail(text, pattern)
  if (!found) return null
  const hourPart = found.match[1]
  const extraMinutes = found.match[2]
  const minutePart = found.match[3]
  let raw: number
  if (hourPart !== undefined) {
    raw = Number(hourPart) * 60 + (extraMinutes !== undefined ? Number(extraMinutes) : 0)
  } else if (minutePart !== undefined) {
    raw = Number(minutePart)
  } else {
    return null
  }
  const minutes = Math.round(raw)
  if (!Number.isFinite(raw) || minutes < 1 || minutes > 1440) return null
  return { rest: found.rest, value: minutes }
}

function matchProgress(text: string): { rest: string; value: number } | null {
  const found = matchTail(text, /(?:^|\s+)(\d{1,3})%$/)
  if (!found) return null
  const value = Number(found.match[1])
  if (value < 0 || value > 100) return null
  return { rest: found.rest, value }
}

const MATCHERS: Matcher[] = [
  {
    kind: 'day',
    match: (rest, today) => {
      const found = matchDay(rest, today)
      return found ? { kind: 'day', rest: found.rest, value: found.value } : null
    },
  },
  {
    kind: 'minutes',
    match: rest => {
      const found = matchDuration(rest)
      return found ? { kind: 'minutes', rest: found.rest, value: found.value } : null
    },
  },
  {
    kind: 'progress',
    match: rest => {
      const found = matchProgress(rest)
      return found ? { kind: 'progress', rest: found.rest, value: found.value } : null
    },
  },
]

function readCommand(
  text: string,
  rest: string,
  existing: Set<string>,
  running: Game | null,
  hasTime: boolean,
): { command: 'start' | 'stop'; title: string } | null {
  if (existing.has(text.trim().toLowerCase())) return null
  if (!hasTime) {
    const suffixStart = /^(.*\S)\s+start$/i.exec(rest)
    if (suffixStart) {
      const title = (suffixStart[1] ?? '').trim()
      if (title !== '') return { command: 'start', title }
    }
    const prefixStart = /^start\s+(\S.*)$/i.exec(rest)
    if (prefixStart) {
      const title = (prefixStart[1] ?? '').trim()
      if (title !== '') return { command: 'start', title }
    }
  }
  if (running !== null) {
    if (/^stop$/i.test(rest)) return { command: 'stop', title: '' }
    const suffixStop = /^(.*\S)\s+stop$/i.exec(rest)
    if (suffixStop) {
      const title = (suffixStop[1] ?? '').trim()
      if (title !== '' && matchGames(title, [running]).length > 0) return { command: 'stop', title }
    }
  }
  return null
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
  const taken = new Set<TokenKind>()
  let rest = text.trim()
  let day: Day | null = null
  let minutes: number | null = null
  let progress: number | null = null

  while (rest.length > 0) {
    if (existing.has(rest.toLowerCase())) break
    let result: TokenMatch | null = null
    for (const matcher of MATCHERS) {
      if (taken.has(matcher.kind)) continue
      const found = matcher.match(rest, today)
      if (found) {
        result = found
        break
      }
    }
    if (!result) break
    taken.add(result.kind)
    if (result.kind === 'day') day = result.value
    else if (result.kind === 'minutes') minutes = result.value
    else progress = result.value
    rest = result.rest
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
