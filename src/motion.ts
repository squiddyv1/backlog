import { useEffect, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { RefObject } from 'react'
import type { Game } from './domain/types'

const EASE = 'cubic-bezier(0.2, 0.8, 0.2, 1)'
const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')

export const motionAllowed = (): boolean => !reduced.matches

/** Plays once and leaves nothing behind. Does nothing for people who asked for less motion. */
export function play(element: Element, frames: Keyframe[], duration: number, delay = 0): void {
  if (motionAllowed()) element.animate(frames, { duration, delay, easing: EASE, fill: 'backwards' })
}

let changingPage = false
let latestChange: ViewTransition | null = null

/** True while another page is put in place. Its own entrance animations would only fight with that. */
export const isChangingPage = (): boolean => changingPage

function oneLine(element: HTMLElement): boolean {
  return element.offsetHeight < 1.6 * parseFloat(getComputedStyle(element).fontSize)
}

function clearNames(): void {
  for (const old of document.querySelectorAll<HTMLElement>('[style*="view-transition-name"]')) old.style.viewTransitionName = ''
}

/**
 * Names what is on screen now. The two pages get different names, because parts that share one also share a place,
 * and a page that was scrolled down would jump. The title does share one, so it glides between a row and its page.
 * A title that is out of view or wraps stays where it is.
 */
function nameParts(page: 'old-page' | 'new-page', gameId: string | null): void {
  clearNames()
  const root = document.querySelector<HTMLElement>('.game-page, .feed-page, .home:not([hidden])')
  const text = root?.querySelector<HTMLElement>(':scope > .app')
  if (!root || !text) return
  text.style.viewTransitionName = page
  // The large title of a year page is no game's title.
  const isYear = root.classList.contains('year-page')
  const title = gameId === null || isYear ? null : root.querySelector<HTMLElement>(`.hero h1, [data-game-id="${CSS.escape(gameId)}"] .game-title`)
  if (!title) return
  const { top, bottom } = title.getBoundingClientRect()
  if (bottom > 0 && top < window.innerHeight && oneLine(title)) title.style.viewTransitionName = 'game-title'
}

/** Draws another page. `gameId` is the game that a list and its own page have in common. */
export function changePage(gameId: string | null, opening: boolean, show: () => void): void {
  if (!motionAllowed() || typeof document.startViewTransition !== 'function') {
    show()
    return
  }
  document.documentElement.dataset.change = opening ? 'open' : 'close'
  nameParts('old-page', gameId)
  const change = document.startViewTransition(() => {
    changingPage = true
    flushSync(show)
    changingPage = false
    nameParts('new-page', gameId)
  })
  latestChange = change
  const clear = () => {
    // A quick second click has its own names by now.
    if (latestChange === change) clearNames()
  }
  change.finished.then(clear, clear)
  change.ready.catch(() => {})
}

const MOST_STAGGERED = 10

/** Rows slide to their new place when the order of `games` changes, and come in one after another when `list` changes. */
export function useListMotion(ref: RefObject<HTMLElement | null>, list: string, games: Game[]): void {
  const before = useRef<{ list: string; tops: Map<string, number> } | null>(null)

  useLayoutEffect(() => {
    // Nothing has a place while the page is hidden behind another one.
    if (!ref.current?.offsetParent) return
    // Everything is measured before anything moves, because a look after a change makes the browser lay it all out again.
    const rows = [...ref.current.querySelectorAll<HTMLElement>('[data-game-id]')].map((row) => {
      const { top, bottom } = row.getBoundingClientRect()
      return { row, id: row.dataset.gameId ?? '', top: row.offsetTop, onScreen: bottom > 0 && top < window.innerHeight }
    })
    const old = before.current
    before.current = { list, tops: new Map(rows.map(({ id, top }) => [id, top])) }
    if (old === null) return
    rows.forEach(({ row, id, top, onScreen }, index) => {
      if (!onScreen) return
      const oldTop = old.list === list ? old.tops.get(id) : undefined
      if (oldTop === undefined) {
        play(row, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 320, Math.min(index, MOST_STAGGERED) * 30)
      } else if (oldTop !== top) {
        play(row, [{ transform: `translateY(${oldTop - top}px)` }, { transform: 'none' }], 360)
      }
    })
  }, [ref, list, games])
}

const scrollTimelines = CSS.supports('animation-timeline: scroll()')

/** Browsers without scroll timelines get the same drift from this. Others do it in CSS, away from the main thread. */
export function useDrift(ref: RefObject<HTMLElement | null>, place: (box: DOMRect, viewport: number) => number): void {
  useEffect(() => {
    if (scrollTimelines || !motionAllowed()) return
    let frame = 0
    const move = () => {
      frame = 0
      const parent = ref.current?.parentElement
      if (ref.current && parent) ref.current.style.translate = `0 ${place(parent.getBoundingClientRect(), window.innerHeight).toFixed(1)}px`
    }
    const queue = () => {
      if (frame === 0) frame = requestAnimationFrame(move)
    }
    queue()
    window.addEventListener('scroll', queue, { passive: true })
    window.addEventListener('resize', queue)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('scroll', queue)
      window.removeEventListener('resize', queue)
    }
  }, [ref, place])
}
