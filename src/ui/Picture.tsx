import { useLayoutEffect, useRef, useState } from 'react'
import { pictureSrc } from '../domain/pictures'
import type { Shape } from '../domain/pictures'
import type { Art } from '../domain/types'

const TRIES = 3
const RETRY_MS = 1500

type Image = Extract<Art, { kind: 'image' }>

// Covers are about 300px wide and get blurred, so a larger copy adds nothing.
const srcOf = (art: Image, shape: Shape) => pictureSrc(art.url, art.wide ? shape : 'thumb')

interface PictureProps {
  art: Image
  shape: Shape
  lazy?: boolean
  onLoaded?: () => void
}

/** A game's picture, small copy first. If our server can't get it, the last try goes to the store itself. */
export function Picture({ art, shape, lazy, onLoaded }: PictureProps) {
  const image = useRef<HTMLImageElement>(null)
  // `ready` was there from the start and simply shows. Anything later fades in.
  const [state, setState] = useState<'loading' | 'loaded' | 'ready'>('loading')
  const [tries, setTries] = useState(1)

  useLayoutEffect(() => {
    if (!image.current?.complete || image.current.naturalWidth === 0) return
    setState('ready')
    onLoaded?.()
  }, [])

  return (
    <img
      key={tries}
      ref={image}
      src={tries === TRIES ? art.url : srcOf(art, shape)}
      alt=""
      referrerPolicy="no-referrer"
      decoding={lazy ? 'async' : 'sync'}
      loading={lazy ? 'lazy' : undefined}
      className={`${art.wide ? 'is-wide' : 'is-cover'}${state === 'loading' ? '' : ' is-loaded'}${state === 'ready' ? ' is-ready' : ''}`}
      onLoad={() => {
        setState((now) => (now === 'loading' ? 'loaded' : now))
        onLoaded?.()
      }}
      onError={() => {
        if (tries < TRIES) window.setTimeout(() => setTries(tries + 1), RETRY_MS)
      }}
    />
  )
}

const phone = window.matchMedia('(max-width: 600px)')
export const backdropShape = (): Shape => (phone.matches ? 'tall' : 'wide')

/** Held on to, so the browser keeps them decoded and a page can open with its art in place. */
const prepared = new Map<string, { image: HTMLImageElement; ready: Promise<void> }>()
const MOST_PREPARED = 8

/** Fetches the large picture of a game that is likely to be opened next. */
export function prepareBackdrop(art: Art): Promise<void> {
  if (art.kind !== 'image') return Promise.resolve()
  const src = srcOf(art, backdropShape())
  const known = prepared.get(src)
  if (known) return known.ready
  const image = new Image()
  image.referrerPolicy = 'no-referrer'
  image.src = src
  const ready = image.decode().catch(() => {
    prepared.delete(src)
  })
  prepared.set(src, { image, ready })
  const [oldest] = prepared.keys()
  if (prepared.size > MOST_PREPARED && oldest !== undefined) prepared.delete(oldest)
  return ready
}

/** For a link to a game. Its large picture is on the way before the click is done. */
export function prepareOnHover(art: Art) {
  const prepare = () => void prepareBackdrop(art)
  return { onPointerEnter: prepare, onPointerDown: prepare, onFocus: prepare }
}
