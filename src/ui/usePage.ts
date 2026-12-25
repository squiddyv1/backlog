import { useEffect, useLayoutEffect, useRef } from 'react'

/** Starts a page at its top, with the focus on its heading. Again when `page` changes. */
export function useHeadingFocus(page?: number) {
  const heading = useRef<HTMLHeadingElement>(null)
  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [page])
  return heading
}

/** Names the browser tab for as long as a page is open. */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = `${title} - Backlog`
    return () => {
      document.title = 'Backlog'
    }
  }, [title])
}
