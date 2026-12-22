import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { findArt } from '../art'
import type { ArtOption } from '../art'
import type { Art, Game } from '../domain/types'
import { dispatch } from '../store'
import { useToast } from './Toast'

interface ArtPickerProps {
  game: Game
  onClose: () => void
}

export function ArtPicker({ game, onClose }: ArtPickerProps) {
  const toast = useToast()
  const dialog = useRef<HTMLDialogElement>(null)
  const [text, setText] = useState(game.title)
  const [query, setQuery] = useState(game.title)
  const [link, setLink] = useState('')
  const [found, setFound] = useState<{ query: string; options: ArtOption[] | null } | null>(null)
  const answer = found?.query === query ? found : null

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])

  useEffect(() => {
    const abort = new AbortController()
    findArt(query, abort.signal).then(
      ({ results }) => setFound({ query, options: results }),
      () => {
        if (!abort.signal.aborted) setFound({ query, options: null })
      },
    )
    return () => abort.abort()
  }, [query])

  function choose(art: Art, message: string) {
    const undo = dispatch({ type: 'edit', id: game.id, patch: { art } })
    dialog.current?.close()
    toast.show({ message, action: { label: 'Undo', run: undo } })
  }

  function search(event: FormEvent) {
    event.preventDefault()
    if (text.trim() !== '') setQuery(text.trim())
  }

  function useLink(event: FormEvent) {
    event.preventDefault()
    if (!URL.canParse(link) || new URL(link).protocol !== 'https:') return
    choose({ kind: 'image', url: link, wide: true, foundFor: null }, 'Changed the picture.')
  }

  return (
    <dialog className="sheet" aria-labelledby="art-heading" ref={dialog} onClose={onClose}>
      <div className="sheet-head">
        <h2 id="art-heading">Change picture</h2>
        <button type="button" className="button plain" onClick={() => dialog.current?.close()}>
          Close
        </button>
      </div>
      <div className="sheet-body">
        <form className="field" onSubmit={search}>
          <label htmlFor="art-search">Search by title</label>
          <div className="field-row">
            <input id="art-search" className="input" value={text} onChange={(event) => setText(event.target.value)} />
            <button type="submit" className="button">Search</button>
          </div>
        </form>
        <div className="art-options" aria-live="polite">
          {answer === null && <p>Looking for pictures.</p>}
          {answer?.options === null && <p>The picture search did not answer. Wait a minute, then search again.</p>}
          {answer?.options?.length === 0 && <p>No pictures for that title. Try its full name, or paste a link below.</p>}
          {answer?.options?.map((option) => (
            <button
              key={option.url}
              type="button"
              className="art-option"
              onClick={() => choose({ kind: 'image', url: option.url, wide: option.wide, foundFor: null }, 'Changed the picture.')}
            >
              <img src={option.url} alt="" referrerPolicy="no-referrer" loading="lazy" />
              <span>{option.name}</span>
            </button>
          ))}
        </div>
        <form className="field" onSubmit={useLink}>
          <label htmlFor="art-link">Or paste a link to an image</label>
          <div className="field-row">
            <input
              id="art-link"
              className="input"
              type="url"
              pattern="https://.+"
              title="A link that starts with https://"
              placeholder="https://"
              required
              value={link}
              onChange={(event) => setLink(event.target.value)}
            />
            <button type="submit" className="button">Use link</button>
          </div>
        </form>
      </div>
      <div className="sheet-foot">
        <button type="button" className="button plain" onClick={() => choose({ kind: 'auto' }, 'Finding the picture again.')}>
          Find automatically
        </button>
        <button type="button" className="button plain" onClick={() => choose({ kind: 'none' }, 'Removed the picture.')}>
          No picture
        </button>
      </div>
    </dialog>
  )
}
