import { useRef } from 'react'
import type { Art } from '../domain/types'
import { useDrift } from '../motion'
import { Picture } from './Picture'

const drift = (box: DOMRect, viewport: number) => 36 - 72 * Math.min(1, Math.max(0, box.bottom / (viewport + box.height)))

/** A faint band of the game's art behind its row, seen as if through a window. */
export function RowArt({ art }: { art: Extract<Art, { kind: 'image' }> }) {
  const layer = useRef<HTMLDivElement>(null)
  useDrift(layer, drift)
  return (
    <div className="game-art" aria-hidden="true">
      <div className="game-art-layer" ref={layer}>
        <Picture key={art.url} art={art} shape="band" lazy />
      </div>
    </div>
  )
}
