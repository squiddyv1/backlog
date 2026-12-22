import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'

export interface ToastAction {
  label: string
  run: () => void
}

export interface ToastOptions {
  message: string
  action?: ToastAction
}

interface ToastContextValue {
  show: (options: ToastOptions) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const value = useContext(ToastContext)
  if (!value) throw new Error('useToast must be used within ToastProvider')
  return value
}

interface ActiveToast extends ToastOptions {
  id: number
}

const DURATION = 6000

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState<ActiveToast | null>(null)
  const [paused, setPaused] = useState(false)
  const nextId = useRef(0)
  const activeId = useRef(0)
  const remaining = useRef(DURATION)
  const [dialogEl, setDialogEl] = useState<HTMLElement | null>(null)

  const show = useCallback((options: ToastOptions) => {
    nextId.current += 1
    activeId.current = nextId.current
    remaining.current = DURATION
    setPaused(false)
    setToast({ ...options, id: nextId.current })
  }, [])

  useEffect(() => {
    if (!toast || paused) return
    const id = toast.id
    const started = Date.now()
    const timeout = window.setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current))
    }, remaining.current)
    return () => {
      window.clearTimeout(timeout)
      if (activeId.current === id) {
        remaining.current = Math.max(0, remaining.current - (Date.now() - started))
      }
    }
  }, [toast, paused])

  useEffect(() => {
    function updateDialog() {
      const next = document.querySelector('dialog[open]')
      setDialogEl(next instanceof HTMLElement ? next : null)
    }
    updateDialog()
    const observer = new MutationObserver(updateDialog)
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['open'],
    })
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    setPaused(false)
  }, [dialogEl])

  function handleAction() {
    if (!toast?.action) return
    const action = toast.action
    setToast(null)
    action.run()
  }

  const layer = (
    <div className="toast-region" role="status" aria-live="polite">
      {toast && (
        <div
          className="toast"
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocus={() => setPaused(true)}
          onBlur={(event) => {
            const next = event.relatedTarget
            if (!(next instanceof Node) || !event.currentTarget.contains(next)) {
              setPaused(false)
            }
          }}
        >
          <span>{toast.message}</span>
          {toast.action && (
            <button type="button" className="button plain" onClick={handleAction}>
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  )

  const value = useMemo(() => ({ show }), [show])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {dialogEl ? createPortal(layer, dialogEl) : layer}
    </ToastContext.Provider>
  )
}
