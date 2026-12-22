import { at, bestMatch, closeness, getJson, list, searchSteam, words } from './sources.ts'

export type NameSource = 'steam' | 'wikipedia'

export interface NamesResponse {
  /** The one that is the same game as what was typed, or null. */
  match: string | null
  names: string[]
}

export interface WikipediaPage {
  title: string
  /** The other name that matched, as in "BotW". */
  alias: string | null
  description: string
}

const GAME = /^(upcoming|\d{4})\b.*\bgames?\b/i
const NOT_VIDEO_GAME = /\b(board|card|tabletop|television|tv)\b/i

const cleanSteamName = (name: string) => name.replace(/[®™©]/g, '').replace(/\s+/g, ' ').trim()

/** Whether every word typed starts a word of the name. Both searches also return near misses, such as "Star Wars" for "stardew". */
export function fits(typed: string, name: string): boolean {
  const found = words(name)
  return words(typed).every((word) => found.some((other) => other.startsWith(word))) || found.join('').startsWith(words(typed).join(''))
}

/** "Final Fantasy VII" for "ff7", because Wikipedia lists "FF-7" as another name for it. */
export function pickNames(typed: string, pages: WikipediaPage[]): NamesResponse {
  const compact = (text: string) => words(text).join('')
  const games = pages
    .filter((page) => GAME.test(page.description) && !NOT_VIDEO_GAME.test(page.description))
    .map((page) => ({ name: page.title.replace(/ \([^)]*\)$/, ''), alias: page.alias }))
    .filter((game) => fits(typed, game.name) || (game.alias !== null && fits(typed, game.alias)))
  const wanted = compact(typed)
  const same = games.find((game) => compact(game.name) === wanted)
    ?? games.find((game) => game.alias !== null && compact(game.alias) === wanted)
    ?? games.find((game) => closeness(typed, game.name) !== null)
  return { match: same?.name ?? null, names: [...new Set(games.map((game) => game.name))] }
}

async function steamNames(typed: string): Promise<NamesResponse> {
  const found = await searchSteam(typed)
  const match = bestMatch(typed, found)
  const all = [...new Set(found.map((item) => cleanSteamName(item.name)))]
  const close = all.filter((name) => fits(typed, name))
  // Steam knows some short forms itself, such as "gta 5". Nothing fits those word by word.
  return { match: match ? cleanSteamName(match.name) : null, names: close.length > 0 ? close : all }
}

async function wikipediaNames(typed: string): Promise<NamesResponse> {
  const url = new URL('https://en.wikipedia.org/w/rest.php/v1/search/title')
  url.search = new URLSearchParams({ q: typed, limit: '50' }).toString()
  const pages = list(at(await getJson(url), 'pages')).flatMap((page): WikipediaPage[] => {
    const title = at(page, 'title')
    const alias = at(page, 'matched_title')
    const description = at(page, 'description')
    if (typeof title !== 'string' || typeof description !== 'string') return []
    return [{ title, alias: typeof alias === 'string' ? alias : null, description }]
  })
  return pickNames(typed, pages)
}

/** Real game names for something half typed. */
export function findNames(typed: string, source: NameSource): Promise<NamesResponse> {
  return source === 'steam' ? steamNames(typed) : wikipediaNames(typed)
}
