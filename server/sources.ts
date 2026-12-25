/** A picture for behind a page. `wide` is key art. The rest are small covers, shown blurred. */
export interface ArtResult {
  name: string
  url: string
  wide: boolean
  source: 'Steam' | 'Nintendo' | 'PlayStation' | 'Xbox' | 'Wikipedia'
}

const TIMEOUT_MS = 6000
const LONGEST_WAIT_S = 5
const AGENT = 'BacklogApp/0.1 (personal game tracker)'

export async function getJson(url: URL): Promise<unknown> {
  const ask = () => fetch(url, { headers: { 'User-Agent': AGENT }, signal: AbortSignal.timeout(TIMEOUT_MS) })
  let response = await ask()
  // Wikipedia allows short bursts, then says how many seconds to wait.
  const wait = Number(response.headers.get('retry-after') ?? NaN)
  if (response.status === 429 && wait <= LONGEST_WAIT_S) {
    await new Promise((resolve) => setTimeout(resolve, wait * 1000))
    response = await ask()
  }
  if (!response.ok) throw new Error(`${url.host} answered ${response.status}`)
  return response.json()
}

/** Walks untrusted JSON. Anything missing along the way gives undefined. */
export function at(value: unknown, ...path: string[]): unknown {
  let current = value
  for (const key of path) {
    if (typeof current !== 'object' || current === null) return undefined
    current = Object.getOwnPropertyDescriptor(current, key)?.value
  }
  return current
}

export function list(value: unknown): unknown[] {
  if (Array.isArray(value)) return value
  return typeof value === 'object' && value !== null ? Object.values(value) : []
}

const ROMAN = new Map(Object.entries({ ii: '2', iii: '3', iv: '4', v: '5', vi: '6', vii: '7', viii: '8', ix: '9' }))

export function words(title: string): string[] {
  return title
    .normalize('NFD')
    .replace(/\p{M}|['’®™©]/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((word) => word !== '' && word !== 'the')
    .map((word) => ROMAN.get(word) ?? word)
}

const EDITION = new Set([
  'remastered', 'remaster', 'definitive', 'edition', 'complete', 'enhanced', 'goty', 'game', 'of', 'year', 'ultimate',
  'special', 'directors', 'cut', 'royal', 'deluxe', 'video', 'classic', 'hd', 'version',
])

/**
 * 0 is the same title, 1 another edition, 2 a longer title that starts the same,
 * 3 a series name in front, as in "The Elder Scrolls V: Skyrim". Null is another game.
 */
export function closeness(wanted: string, found: string): 0 | 1 | 2 | 3 | null {
  const direct = startCloseness(wanted, found)
  if (direct !== null) return direct
  const subtitle = /: (.+)$/.exec(found)?.[1]
  const rank = subtitle === undefined ? null : startCloseness(wanted, subtitle)
  return rank === 0 || rank === 1 ? 3 : null
}

function startCloseness(wanted: string, found: string): 0 | 1 | 2 | null {
  const a = words(wanted)
  const b = words(found)
  if (a.length === 0 || a.some((word, index) => b[index] !== word)) return null
  const extra = b.slice(a.length)
  if (extra.length === 0) return 0
  if (extra.every((word) => EDITION.has(word) || /^\d{4}$/.test(word))) return 1
  // "Hades 2" is not "Hades", but "Witcher 3 Wild Hunt" is "Witcher 3".
  return /^\d+$/.test(extra[0] ?? '') || a.length === 1 ? null : 2
}

export function bestMatch(wanted: string, results: ArtResult[]): ArtResult | null {
  let best: { result: ArtResult; rank: number } | null = null
  for (const result of results) {
    const rank = closeness(wanted, result.name)
    if (rank !== null && (best === null || rank < best.rank)) best = { result, rank }
  }
  return best?.result ?? null
}

/** One Steam app that the store search found, with its app number when Steam gives one. */
export interface SteamItem {
  id: number | null
  result: ArtResult
}

export async function findSteam(title: string): Promise<SteamItem[]> {
  const search = new URL('https://store.steampowered.com/api/storesearch/')
  // Steam finds nothing for a title with a dash between spaces, even its own.
  const term = title.replace(/\s+[-–—]+\s+/g, ' ')
  search.search = new URLSearchParams({ term, cc: 'us', l: 'english' }).toString()
  const ids = list(at(await getJson(search), 'items'))
    .map((item) => at(item, 'id'))
    .filter((id): id is number => typeof id === 'number')
  if (ids.length === 0) return []

  const items = new URL('https://api.steampowered.com/IStoreBrowseService/GetItems/v1/')
  items.searchParams.set('input_json', JSON.stringify({
    ids: ids.map((appid) => ({ appid })),
    context: { language: 'english', country_code: 'US' },
    data_request: { include_assets: true },
  }))
  return list(at(await getJson(items), 'response', 'store_items')).flatMap((item): SteamItem[] => {
    const rawId = at(item, 'appid') ?? at(item, 'id')
    const id = typeof rawId === 'number' ? rawId : null
    const name = at(item, 'name')
    const format = at(item, 'assets', 'asset_url_format')
    const file = at(item, 'assets', 'library_hero_2x') ?? at(item, 'assets', 'library_hero')
    // Type 0 is a game. The rest are soundtracks, tools and add-ons.
    if (at(item, 'type') !== 0 || typeof name !== 'string' || typeof format !== 'string' || typeof file !== 'string') return []
    const url = `https://shared.akamai.steamstatic.com/store_item_assets/${format.replace('${FILENAME}', file)}`
    return [{ id, result: { name, url, wide: true, source: 'Steam' } }]
  })
}

export async function searchSteam(title: string): Promise<ArtResult[]> {
  return (await findSteam(title)).map((item) => item.result)
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value !== '' ? value : null
}

async function searchNintendo(title: string): Promise<ArtResult[]> {
  const url = new URL('https://searching.nintendo-europe.com/en/select')
  url.search = new URLSearchParams({
    q: title, fq: 'type:GAME', rows: '8', wt: 'json', fl: 'title,image_url_h2x1_s,image_url_h16x9_s',
  }).toString()
  return list(at(await getJson(url), 'response', 'docs')).flatMap((game): ArtResult[] => {
    const name = text(at(game, 'title'))
    const image = text(at(game, 'image_url_h2x1_s')) ?? text(at(game, 'image_url_h16x9_s'))
    if (name === null || image === null) return []
    return [{ name, url: image.replace(/_image500w(?=\.\w+$)/, '_image1600w'), wide: true, source: 'Nintendo' }]
  })
}

/** The PlayStation store's number for its wide key art. */
const PLAYSTATION_WIDE = 12

async function searchPlayStation(title: string): Promise<ArtResult[]> {
  // An apostrophe makes this search find nothing.
  const term = encodeURIComponent(title.replace(/['’]/g, ''))
  const url = new URL(`https://store.playstation.com/store/api/chihiro/00_09_000/tumbler/US/en/999/${term}?suggested_size=12&mode=game`)
  return list(at(await getJson(url), 'links')).flatMap((item): ArtResult[] => {
    const name = text(at(item, 'name'))
    const image = text(at(list(at(item, 'images')).find((one) => at(one, 'type') === PLAYSTATION_WIDE), 'url'))
    if (at(item, 'top_category') !== 'downloadable_game' || name === null || image === null) return []
    return [{ name, url: `${image}?w=1600`, wide: true, source: 'PlayStation' }]
  })
}

async function searchXbox(title: string): Promise<ArtResult[]> {
  const search = new URL('https://www.microsoft.com/msstoreapiprod/api/autosuggest')
  search.search = new URLSearchParams({
    market: 'en-us', sources: 'DCatAll-Products', filter: '+ClientType:StoreWeb', query: title,
  }).toString()
  const ids = list(at(await getJson(search), 'ResultSets'))
    .flatMap((set) => list(at(set, 'Suggests')))
    .filter((item) => at(item, 'Source') === 'Game')
    .flatMap((item) => list(at(item, 'Metas')).filter((meta) => at(meta, 'Key') === 'BigCatalogId'))
    .flatMap((meta) => text(at(meta, 'Value')) ?? [])
  if (ids.length === 0) return []

  const catalog = new URL('https://displaycatalog.mp.microsoft.com/v7.0/products')
  catalog.search = new URLSearchParams({ bigIds: ids.slice(0, 8).join(), market: 'US', languages: 'en-US' }).toString()
  return list(at(await getJson(catalog), 'Products')).flatMap((product): ArtResult[] => {
    const details = list(at(product, 'LocalizedProperties'))[0]
    const name = text(at(details, 'ProductTitle'))
    const image = text(at(list(at(details, 'Images')).find((one) => at(one, 'ImagePurpose') === 'SuperHeroArt'), 'Uri'))
    if (name === null || image === null) return []
    return [{ name, url: `https:${image}?w=1920`, wide: true, source: 'Xbox' }]
  })
}

/** Games that Steam doesn't sell. `complete` is false when a store didn't answer. */
export async function searchConsoles(title: string): Promise<{ results: ArtResult[]; complete: boolean }> {
  const answers = await Promise.allSettled([searchNintendo(title), searchPlayStation(title), searchXbox(title)])
  return {
    results: answers.flatMap((answer) => (answer.status === 'fulfilled' ? answer.value : [])),
    complete: answers.every((answer) => answer.status === 'fulfilled'),
  }
}

export async function searchWikipediaCovers(title: string): Promise<ArtResult[]> {
  const url = new URL('https://en.wikipedia.org/w/api.php')
  url.search = new URLSearchParams({
    action: 'query', format: 'json', generator: 'search', gsrsearch: `${title} video game`, gsrlimit: '4',
    prop: 'pageimages', piprop: 'original', pilicense: 'any',
  }).toString()
  return list(at(await getJson(url), 'query', 'pages'))
    .sort((a, b) => Number(at(a, 'index')) - Number(at(b, 'index')))
    .flatMap((page): ArtResult[] => {
      const name = at(page, 'title')
      const image = at(page, 'original', 'source')
      if (typeof name !== 'string' || typeof image !== 'string' || !/\.(jpe?g|png|webp)(\?|$)/i.test(image)) return []
      const bare = name.replace(/ \([^)]*\)$/, '')
      // The search also returns actors and consoles.
      return closeness(title, bare) === null ? [] : [{ name: bare, url: image, wide: false, source: 'Wikipedia' }]
    })
}
