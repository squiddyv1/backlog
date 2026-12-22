import { findNames } from './names.ts'
import { bestMatch, closeness, searchConsoles, searchSteam, searchWikipediaCovers, type ArtResult } from './sources.ts'

export interface ArtResponse {
  /** The one that is safe to use without asking, or null. */
  match: ArtResult | null
  results: ArtResult[]
}

const MOST = 12

/** Console stores return many side games. "ASTRO BOT Rescue Mission" is not "Astro Bot", so a longer title doesn't count. */
export function isSame(wanted: string, found: string): boolean {
  const rank = closeness(wanted, found)
  return rank !== null && rank !== 2
}

async function searchStores(title: string) {
  const steam = await searchSteam(title)
  const match = bestMatch(title, steam)
  if (match) return { match, results: steam, complete: true }
  const consoles = await searchConsoles(title)
  // The list is for picking by hand, so other games are only in the way when a store has the right one.
  const same = consoles.results.filter((result) => isSame(title, result.name))
  return {
    match: bestMatch(title, same),
    results: same.length > 0 ? same : [...steam.slice(0, 4), ...consoles.results],
    complete: consoles.complete,
  }
}

/** Throws when a source fails, so a bad moment is never mistaken for a game without art. */
export async function findArt(title: string): Promise<ArtResponse> {
  const answer = (match: ArtResult | null, results: ArtResult[]) => ({
    match,
    results: [...new Map(results.map((result) => [result.url, result])).values()].slice(0, MOST),
  })

  const direct = await searchStores(title)
  if (direct.match) return answer(direct.match, direct.results)

  // Stores don't know "gta6" or "botw", but Wikipedia does.
  const realName = (await findNames(title, 'wikipedia')).match
  if (realName !== null && closeness(title, realName) !== 0) {
    const named = await searchStores(realName)
    if (named.match) return answer(named.match, named.results)
    direct.complete &&= named.complete
  }

  const covers = await searchWikipediaCovers(realName ?? title)
  const cover = bestMatch(realName ?? title, covers)
  if (!direct.complete) throw new Error('A store did not answer')
  return answer(cover, [...covers, ...direct.results])
}
