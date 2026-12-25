import { at, bestMatch, findSteam, getJson } from './sources.ts'

/** The gap SteamSpy asks for between requests. */
const SPY_GAP_MS = 1000

/** The middle between the average (too high) and the median (too low) for story games. */
export function estimate(average: unknown, median: unknown): number | null {
  if (!isPositive(average) || !isPositive(median)) return null
  const minutes = Math.sqrt(average * median)
  return Number.isFinite(minutes) ? Math.round(minutes) : null
}

function isPositive(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

let spyQueue: Promise<unknown> = Promise.resolve()
let lastSpyAt = 0

/** One at a time, at least a second apart. A failure still lets the next one run. */
function askSteamSpy(id: number): Promise<unknown> {
  const url = new URL('https://steamspy.com/api.php')
  url.search = new URLSearchParams({ request: 'appdetails', appid: String(id) }).toString()
  const answer = spyQueue.then(async () => {
    const wait = lastSpyAt + SPY_GAP_MS - Date.now()
    // A longer wait only means that the clock was set back.
    if (wait > 0 && wait <= SPY_GAP_MS) await new Promise((resolve) => setTimeout(resolve, wait))
    lastSpyAt = Date.now()
    return getJson(url)
  })
  spyQueue = answer.catch(() => {})
  return answer
}

export async function findLength(title: string): Promise<{ minutes: number | null }> {
  const game = bestMatch(title, await findSteam(title))
  if (game === null) return { minutes: null }
  const spy = await askSteamSpy(game.id)
  return { minutes: estimate(at(spy, 'average_forever'), at(spy, 'median_forever')) }
}
