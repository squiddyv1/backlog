import { useLayoutEffect, useRef } from 'react'
import { motionAllowed } from '../motion'

const DURATION = 450

/** Runs from the old number to the new one. The first number is simply there. */
export function CountUp({ value, format }: { value: number; format: (value: number) => string }) {
  const element = useRef<HTMLSpanElement>(null)
  const shown = useRef(value)

  useLayoutEffect(() => {
    const from = shown.current
    if (from === value || !motionAllowed()) {
      shown.current = value
      return
    }
    const start = performance.now()
    let frame = 0
    const step = (now: number) => {
      const part = Math.min(1, Math.max(0, now - start) / DURATION)
      shown.current = Math.round(from + (value - from) * (1 - (1 - part) ** 3))
      // The text node stays React's own, so the next render still finds it.
      if (element.current?.firstChild) element.current.firstChild.nodeValue = format(shown.current)
      if (part < 1) frame = requestAnimationFrame(step)
    }
    step(start)
    return () => {
      cancelAnimationFrame(frame)
      if (element.current?.firstChild) element.current.firstChild.nodeValue = format(value)
    }
  }, [value, format])

  return <span ref={element}>{format(value)}</span>
}
