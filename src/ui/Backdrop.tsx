import { useEffect, useRef, useState } from 'react'
import type { Art } from '../domain/types'
import { useDrift } from '../motion'
import { backdropShape, Picture } from './Picture'

const FADE_MS = 500
const drift = (box: DOMRect) => Math.max(0, -box.top) * 0.35

/** Art that fades into the page behind whatever comes next, and scrolls slower than the page. */
export function Backdrop({ art }: { art: Art }) {
  const layer = useRef<HTMLDivElement>(null)
  // The old picture stays until the new one has faded in over it.
  const [settled, setSettled] = useState(art)
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null)
  const url = art.kind === 'image' ? art.url : null
  useDrift(layer, drift)

  useEffect(() => {
    if (url !== null && url !== loadedUrl) return
    const timer = window.setTimeout(() => setSettled(art), url === null ? 0 : FADE_MS)
    return () => window.clearTimeout(timer)
  }, [art, url, loadedUrl])

  const pictures = (url === null ? [] : [settled, art]).flatMap((item) => (item.kind === 'image' ? [item] : []))
  return (
    <div className="backdrop" aria-hidden="true">
      <div className="backdrop-layer" ref={layer}>
        {[...new Map(pictures.map((item) => [item.url, item])).values()].map((item) => (
          <Picture key={item.url} art={item} shape={backdropShape()} onLoaded={() => setLoadedUrl(item.url)} />
        ))}
      </div>
    </div>
  )
}
