import { at, closeness, findSteam, getJson, type SteamItem } from './sources.ts'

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

function bestSteamId(title: string, items: SteamItem[]): number | null {
  let best: { id: number; rank: number } | null = null
  for (const item of items) {
    if (item.id === null) continue
    const rank = closeness(title, item.result.name)
    if (rank !== null && (best === null || rank < best.rank)) best = { id: item.id, rank }
  }
  return best?.id ?? null
}

let spyQueue: Promise<void> = Promise.resolve()
let lastSpyAt: number | null = null

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** One at a time, at least a second apart. A failure still lets the next one run. */
function askSteamSpy(id: number): Promise<unknown> {
  const ask = async (): Promise<unknown> => {
    let now = Date.now()
    if (lastSpyAt !== null && now < lastSpyAt) lastSpyAt = null
    if (lastSpyAt !== null) {
      const gap = lastSpyAt + SPY_GAP_MS - now
      if (gap > 0) {
        await wait(gap)
        now = Date.now()
      }
    }
    lastSpyAt = now
    const url = new URL('https://steamspy.com/api.php')
    url.search = new URLSearchParams({ request: 'appdetails', appid: String(id) }).toString()
    return getJson(url)
  }
  const answer = spyQueue.then(ask)
  spyQueue = answer.then(() => {}, () => {})
  return answer
}

export async function findLength(title: string): Promise<{ minutes: number | null }> {
  const id = bestSteamId(title, await findSteam(title))
  if (id === null) return { minutes: null }
  const spy = await askSteamSpy(id)
  return { minutes: estimate(at(spy, 'average_forever'), at(spy, 'median_forever')) }
}
