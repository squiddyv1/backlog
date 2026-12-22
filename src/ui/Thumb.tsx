import type { PlayedGame } from '../domain/feed'
import { Picture } from './Picture'

export function Thumb({ art }: Pick<PlayedGame, 'art'>) {
  return (
    <div className="thumb">
      {art !== null && <Picture art={{ kind: 'image', ...art, foundFor: null }} shape="thumb" lazy />}
    </div>
  )
}
