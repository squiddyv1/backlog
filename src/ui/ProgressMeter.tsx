import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import type { CSSProperties, Ref } from 'react'

export interface ProgressMeterHandle {
  commit: () => void
}

interface ProgressMeterProps {
  value: number
  label: string
  id?: string
  ref?: Ref<ProgressMeterHandle>
  onCommit: (value: number) => void
  onDraftChange?: (value: number) => void
}

export function ProgressMeter({ value, label, id, ref, onCommit, onDraftChange }: ProgressMeterProps) {
  const [draft, setDraft] = useState(value)
  const latest = useRef(value)
  const dirty = useRef(false)

  useEffect(() => {
    setDraft(value)
    latest.current = value
    dirty.current = false
  }, [value])

  function commit() {
    if (!dirty.current) return
    dirty.current = false
    if (latest.current !== value) onCommit(latest.current)
  }

  useImperativeHandle(ref, () => ({ commit }))

  const style = { '--value': `${draft}%` } as CSSProperties

  return (
    <div className="meter" style={style}>
      <span className="meter-fill" />
      <input
        id={id}
        type="range"
        min="0"
        max="100"
        step="5"
        value={draft}
        aria-label={label}
        aria-valuetext={`${draft}%`}
        onChange={(event) => {
          const next = Number(event.currentTarget.value)
          latest.current = next
          dirty.current = true
          setDraft(next)
          onDraftChange?.(next)
        }}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
    </div>
  )
}
