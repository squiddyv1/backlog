import { useRef } from 'react'
import type { ChangeEvent } from 'react'
import { setSharing, signOut, useAccount } from '../account'
import { decode, encode } from '../domain/codec'
import type { Day, Library } from '../domain/types'
import { dispatch, useMode } from '../store'
import { useToast } from './Toast'

interface DataMenuProps {
  library: Library
  today: Day
}

export function DataMenu({ library, today }: DataMenuProps) {
  const toast = useToast()
  const account = useAccount()
  const mode = useMode()
  const menuRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const title = mode === 'sample' ? 'Your data' : account.kind === 'in' ? account.account.name : 'Your data'

  function closeMenu() {
    menuRef.current?.hidePopover()
  }

  async function handleSignOut() {
    closeMenu()
    if (!(await signOut())) {
      toast.show({ message: "Some changes aren't saved yet. Try again when the server is back." })
    }
  }

  async function handleSharing() {
    closeMenu()
    if (account.kind !== 'in') return
    const shared = !account.account.shared
    if (!(await setSharing(shared))) {
      toast.show({ message: "Couldn't change sharing. Try again when the server is back." })
      return
    }
    toast.show({ message: shared ? 'Others can see what you play.' : 'Others no longer see what you play.' })
  }

  function saveBackup() {
    closeMenu()
    const blob = new Blob([encode(library)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `backlog-${today}.json`
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
    URL.revokeObjectURL(url)
  }

  function openLoader() {
    closeMenu()
    const input = fileRef.current
    if (!input) return
    input.value = ''
    input.click()
  }

  async function loadFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    if (!file) return
    let restored: Library | null = null
    try {
      restored = decode(await file.text())
    } catch {
      restored = null
    }
    if (!restored) {
      toast.show({ message: 'That file is not a Backlog backup. Nothing changed.' })
      return
    }
    const undo = dispatch({ type: 'replace', library: restored })
    toast.show({
      message: 'Backup loaded.',
      action: { label: 'Undo', run: undo },
    })
  }

  return (
    <div className="menu-wrap">
      <button type="button" className="button solid" popoverTarget="data-menu">
        <span className="account-name">{title}</span>
      </button>
      <div id="data-menu" className="menu" popover="auto" ref={menuRef}>
        <button type="button" className="menu-item" onClick={saveBackup}>
          Save a backup
        </button>
        <button type="button" className="menu-item" onClick={openLoader}>
          Load a backup
        </button>
        {mode !== 'sample' && account.kind === 'in' && (
          <button type="button" className="menu-item" onClick={handleSharing}>
            {account.account.shared ? 'Hide my activity' : 'Share my activity'}
          </button>
        )}
        {mode !== 'sample' && (
          <button type="button" className="menu-item menu-signout" onClick={handleSignOut}>
            Sign out
          </button>
        )}
      </div>
      <input
        ref={fileRef}
        type="file"
        accept=".json,application/json"
        className="file-input"
        tabIndex={-1}
        aria-hidden="true"
        onChange={loadFile}
      />
    </div>
  )
}
