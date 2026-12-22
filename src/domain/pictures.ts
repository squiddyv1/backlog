/** The only places the server fetches pictures from. A link someone pasted from elsewhere is loaded by the browser itself. */
const STORES = new Set([
  'shared.akamai.steamstatic.com',
  'www.nintendo.com',
  'vulcan.dl.playstation.net',
  'apollo2.dl.playstation.net',
  'store-images.s-microsoft.com',
  'upload.wikimedia.org',
])

/** `wide` goes behind a page, `tall` behind a page on a phone, `band` behind a row, `thumb` beside a line. */
export const SHAPES = {
  wide: { width: 1920, height: 820 },
  tall: { width: 800, height: 900 },
  band: { width: 1000, height: 240 },
  thumb: { width: 320, height: 180 },
}
export type Shape = keyof typeof SHAPES

export const isShape = (value: string | null): value is Shape => value !== null && Object.hasOwn(SHAPES, value)

export function isStorePicture(url: string): boolean {
  if (!URL.canParse(url)) return false
  const { protocol, hostname, port, username } = new URL(url)
  return protocol === 'https:' && port === '' && username === '' && STORES.has(hostname)
}

/** The address of a small copy on our own server, or the picture itself when it isn't from a store. */
export function pictureSrc(url: string, shape: Shape): string {
  return isStorePicture(url) ? `api/picture?shape=${shape}&url=${encodeURIComponent(url)}` : url
}
