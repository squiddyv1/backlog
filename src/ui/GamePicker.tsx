import { useEffect, useId, useRef, useState } from 'react'
import type { ChangeEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Game, Library, Status } from '../domain/types'
import { useNames } from '../names'
import { dispatch } from '../store'

type Option =
  | { kind: 'name'; key: string; title: string }
  | { kind: 'typed'; key: 'typed'; title: string }

interface GamePickerProps {
  library: Library
  status: Status
  label: string
}

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function GamePicker({ library, status, label }: GamePickerProps) {
  const id = useId()
  const [text, setText] = useState('')
  // Kept by title and key, not by position, because names arrive while the list is open.
  const [choice, setChoice] = useState<{ title: string; key: string } | null>(null)
  const [listOpen, setListOpen] = useState(true)
  const [duplicate, setDuplicate] = useState<string | null>(null)
  const [focusAfterRemove, setFocusAfterRemove] = useState<string | null>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const removeRefs = useRef(new Map<string, HTMLButtonElement>())

  const cleanTitle = text.trim()
  const { match, names } = useNames(cleanTitle)
  const options: Option[] = names.map((name) => ({ kind: 'name', key: name, title: name }))
  if (cleanTitle !== '') options.push({ kind: 'typed', key: 'typed', title: cleanTitle })
  const showList = listOpen && cleanTitle !== '' && options.length > 0
  const existing = cleanTitle === '' ? null : library.games.find((game) => sameTitle(game.title, cleanTitle)) ?? null
  const alreadyTitle = existing?.title ?? duplicate
  const listGames = library.games
    .map((game, index) => ({ game, index }))
    .filter(({ game }) => game.status === status)
    .sort((a, b) => b.game.addedAt - a.game.addedAt || b.index - a.index)
    .map(({ game }) => game)

  function defaultIndex(): number {
    const same = options.findIndex((option) => match !== null && sameTitle(option.title, match))
    return same >= 0 ? same : options.findIndex((option) => option.kind === 'typed')
  }

  const chosenIndex = choice?.title === cleanTitle ? options.findIndex((option) => option.key === choice.key) : -1
  const activeIndex = chosenIndex >= 0 ? chosenIndex : defaultIndex()
  const activeOption = options[activeIndex]

  useEffect(() => {
    if (!listOpen) return
    function handlePointerDown(event: PointerEvent) {
      const target = event.target
      if (target instanceof Node && formRef.current?.contains(target)) return
      setListOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [listOpen])

  useEffect(() => {
    if (focusAfterRemove === null) return
    const target =
      focusAfterRemove === '' ? inputRef.current : removeRefs.current.get(focusAfterRemove) ?? inputRef.current
    target?.focus()
    setFocusAfterRemove(null)
  }, [focusAfterRemove])

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setText(event.target.value)
    setListOpen(true)
    setDuplicate(null)
  }

  function addTitle(title: string) {
    const clean = title.trim()
    if (clean === '') return
    const found = library.games.find((game) => sameTitle(game.title, clean))
    if (found) {
      setDuplicate(found.title)
      inputRef.current?.focus()
      return
    }
    dispatch({ type: 'add', title: clean, status })
    setText('')
    setChoice(null)
    setDuplicate(null)
    setListOpen(true)
    inputRef.current?.focus()
  }

  function chooseOption(option: Option) {
    addTitle(option.title)
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    addTitle(activeOption?.title ?? cleanTitle)
  }

  function handleKeyDown(event: ReactKeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      if (options.length === 0) return
      event.preventDefault()
      if (!showList) {
        setListOpen(true)
        return
      }
      const step = event.key === 'ArrowDown' ? 1 : -1
      const nextIndex = (activeIndex + step + options.length) % options.length
      const next = options[nextIndex]
      if (next) setChoice({ title: cleanTitle, key: next.key })
      document.getElementById(`${id}-option-${nextIndex}`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Escape') {
      if (showList) {
        event.preventDefault()
        setListOpen(false)
      }
    } else if (event.key === 'Tab') {
      setListOpen(false)
    }
  }

  function removeGame(game: Game) {
    const index = listGames.findIndex((item) => item.id === game.id)
    const remaining = listGames.filter((item) => item.id !== game.id)
    const next = remaining[index] ?? remaining[index - 1] ?? null
    dispatch({ type: 'removeGame', id: game.id })
    setDuplicate(null)
    setFocusAfterRemove(next ? next.id : '')
  }

  return (
    <div className="picker">
      <form className="picker-form" onSubmit={handleSubmit} ref={formRef}>
        <label htmlFor={`${id}-input`} className="visually-hidden">
          {label}
        </label>
        <div className="picker-field">
          <div className="log-field">
            <input
              id={`${id}-input`}
              ref={inputRef}
              className="log-input"
              type="text"
              role="combobox"
              aria-expanded={showList}
              aria-controls={`${id}-options`}
              aria-activedescendant={showList && activeIndex >= 0 ? `${id}-option-${activeIndex}` : undefined}
              aria-autocomplete="list"
              autoComplete="off"
              spellCheck={false}
              value={text}
              onChange={handleChange}
              onKeyDown={handleKeyDown}
            />
            <button type="submit" className="button primary" disabled={cleanTitle === ''}>
              Add
            </button>
          </div>
          <p className={alreadyTitle === null ? 'picker-note is-empty' : 'picker-note'} role="status">
            {alreadyTitle !== null ? `${alreadyTitle} is already on your list.` : null}
          </p>
          {showList && (
            <ul className="log-options" id={`${id}-options`} role="listbox" aria-label="Game suggestions">
              {options.map((option, index) => {
                const selected = index === activeIndex
                return (
                  <li
                    key={option.key}
                    id={`${id}-option-${index}`}
                    role="option"
                    aria-selected={selected}
                    className={selected ? 'log-option is-active' : 'log-option'}
                    // Rows that appear under a resting pointer must not take the choice.
                    onMouseMove={(event) => {
                      if (event.movementX !== 0 || event.movementY !== 0) {
                        setChoice({ title: cleanTitle, key: option.key })
                      }
                    }}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseOption(option)}
                  >
                    {option.kind === 'name' ? (
                      <>
                        <span>{option.title}</span>
                        <span className="log-option-new">New</span>
                      </>
                    ) : (
                      `Add "${option.title}" as a new game`
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </form>
      {listGames.length > 0 && (
        <ul className="picker-list">
          {listGames.map((game) => (
            <li key={game.id} className="picker-game">
              <span className="picker-game-title">{game.title}</span>
              <button
                type="button"
                className="button plain"
                ref={(element) => {
                  if (element) removeRefs.current.set(game.id, element)
                  else removeRefs.current.delete(game.id)
                }}
                onClick={() => removeGame(game)}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
