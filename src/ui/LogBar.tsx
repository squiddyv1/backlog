import { Fragment, useEffect, useImperativeHandle, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ChangeEvent, FormEvent, KeyboardEvent as ReactKeyboardEvent, Ref } from 'react'
import { formatDay, formatMinutes } from '../domain/day'
import { shelf } from '../domain/library'
import { matchGames, parseLine, toIntent } from '../domain/parseLog'
import type { Day, Game, Library, Target } from '../domain/types'
import { useNames } from '../names'
import { dispatch } from '../store'
import { useToast } from './Toast'
import { useTimer } from './useTimer'

export interface LogBarHandle {
  startLine: (line: string) => void
}

interface LogBarProps {
  library: Library
  today: Day
  ref: Ref<LogBarHandle>
  onOpenGame: (game: Game) => void
}

/** `typed` is what is in the field. `name` is a real game's name that isn't on the shelf. */
type Option =
  | { kind: 'game'; key: string; game: Game }
  | { kind: 'name'; key: string; title: string }
  | { kind: 'typed'; key: 'typed'; title: string }

const sameTitle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

const TAP_MINUTES = ['15m', '30m', '1h', '2h']

export function LogBar({ library, today, ref, onOpenGame }: LogBarProps) {
  const toast = useToast()
  const { startTimer, stopTimer } = useTimer(today)
  const [text, setText] = useState('')
  // Kept by title and key, not by position, because names arrive while the list is open.
  const [choice, setChoice] = useState<{ title: string; key: string } | null>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const [listOpen, setListOpen] = useState(true)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  const timer = library.timer
  const running = timer === null ? null : library.games.find((game) => game.id === timer.gameId) ?? null

  // Focus moves in the same event as the text, so a fast key press is never dropped.
  function placeText(line: string, caret: 'start' | 'end') {
    flushSync(() => setText(line))
    const input = inputRef.current
    if (!input) return
    const position = caret === 'start' ? 0 : line.length
    input.focus()
    input.setSelectionRange(position, position)
  }

  const parsed = parseLine(text, library.games, today, picked, running)
  const cleanTitle = parsed.title.trim()
  const matches = cleanTitle === '' ? [] : matchGames(parsed.title, library.games)
  const exactMatch = matches.find((game) => sameTitle(game.title, cleanTitle)) ?? null
  const settled = exactMatch !== null || cleanTitle === picked
  const { match, names } = useNames(parsed.command === 'stop' || settled ? '' : cleanTitle)

  const options: Option[] = matches.slice(0, 5).map((game) => ({ kind: 'game', key: game.id, game }))
  const exactName = names.find((name) => sameTitle(name, cleanTitle))
  const typedOption: Option = { kind: 'typed', key: 'typed', title: exactName ?? cleanTitle }
  if (exactName !== undefined) options.push(typedOption)
  for (const name of names) {
    if (name === exactName) continue
    const owned = library.games.find((game) => sameTitle(game.title, name))
    if (owned === undefined) options.push({ kind: 'name', key: name, title: name })
    else if (!matches.includes(owned)) options.push({ kind: 'game', key: owned.id, game: owned })
  }
  if (cleanTitle !== '' && exactMatch === null && exactName === undefined) options.push(typedOption)

  const showList = listOpen && cleanTitle !== '' && options.length > 0 && parsed.command !== 'stop'

  function defaultIndex(): number {
    if (matches.length > 0) return 0
    const same = options.findIndex((option) => match !== null && sameTitle(option.kind === 'game' ? option.game.title : option.title, match))
    return same >= 0 ? same : options.findIndex((option) => option.kind === 'typed')
  }

  // The choice outlives the open list, so leaving the field never changes what gets logged.
  const chosenIndex = choice?.title === cleanTitle ? options.findIndex((option) => option.key === choice.key) : -1
  const activeIndex = chosenIndex >= 0 ? chosenIndex : defaultIndex()
  const activeOption = options[activeIndex]

  let target: Target | null = null
  if (activeOption?.kind === 'game') target = { kind: 'existing', game: activeOption.game }
  else if (activeOption) target = { kind: 'new', title: activeOption.title }

  const intent = toIntent(parsed, target, today)

  let buttonLabel = 'Log'
  if (intent.kind === 'start') {
    buttonLabel = 'Start timer'
  } else if (intent.kind === 'stop') {
    buttonLabel = intent.minutes != null ? `Log ${formatMinutes(intent.minutes)}` : 'Stop timer'
  } else if (intent.kind === 'log') {
    if (intent.minutes != null) {
      buttonLabel = `Log ${formatMinutes(intent.minutes)}`
    } else if (intent.progress != null) {
      buttonLabel = `Set to ${intent.progress}%`
    }
  } else if (intent.kind === 'add') {
    buttonLabel = 'Add to backlog'
  } else if (intent.kind === 'open') {
    buttonLabel = 'Open'
  }

  const chips: { label: string }[] = []
  if (intent.kind === 'stop') {
    if (running !== null) chips.push({ label: running.title })
    if (parsed.minutes != null) chips.push({ label: formatMinutes(parsed.minutes) })
  } else {
    if (target?.kind === 'existing') {
      chips.push({ label: target.game.title })
    } else if (target?.kind === 'new') {
      chips.push({ label: `${target.title} (new)` })
    }
    if (parsed.minutes != null) {
      chips.push({ label: formatMinutes(parsed.minutes) })
    }
    if (parsed.progress != null) {
      chips.push({ label: `${parsed.progress}%` })
    }
    if (parsed.day != null) {
      chips.push({ label: formatDay(parsed.day, today) })
    } else if (intent.kind === 'log') {
      chips.push({ label: formatDay(intent.day, today) })
    }
  }

  useEffect(() => {
    if (window.matchMedia('(pointer: fine)').matches) {
      inputRef.current?.focus()
    }
  }, [])

  useImperativeHandle(ref, () => ({
    startLine(line) {
      setPicked(null)
      setChoice(null)
      setListOpen(false)
      placeText(line, 'start')
    },
  }))

  useEffect(() => {
    function handleKeyDown(event: globalThis.KeyboardEvent) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return
      const eventTarget = event.target
      if (eventTarget instanceof HTMLElement) {
        if (eventTarget.isContentEditable) return
        const tag = eventTarget.tagName
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      }
      if (document.querySelector('dialog[open]')) return
      event.preventDefault()
      inputRef.current?.focus()
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  useEffect(() => {
    if (!listOpen) return
    function handlePointerDown(event: PointerEvent) {
      const eventTarget = event.target
      if (eventTarget instanceof Node && formRef.current?.contains(eventTarget)) return
      setListOpen(false)
    }
    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [listOpen])

  function resetBar() {
    setText('')
    setPicked(null)
    setChoice(null)
    setListOpen(true)
    inputRef.current?.focus()
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    setText(event.target.value)
    setListOpen(true)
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
      document.getElementById(`log-option-${nextIndex}`)?.scrollIntoView({ block: 'nearest' })
    } else if (event.key === 'Escape') {
      if (showList) {
        event.preventDefault()
        setListOpen(false)
      }
    } else if (event.key === 'Tab') {
      setListOpen(false)
    }
  }

  function chooseOption(option: Option) {
    setListOpen(false)
    if (option.kind === 'typed') {
      setChoice({ title: cleanTitle, key: option.key })
      inputRef.current?.focus()
      return
    }
    const title = option.kind === 'game' ? option.game.title : option.title
    const index = text.toLowerCase().indexOf(cleanTitle.toLowerCase())
    const prefix = index >= 0 ? text.slice(0, index) : ''
    const suffix = index >= 0 ? text.slice(index + cleanTitle.length) : ''
    if (option.kind === 'name') {
      setPicked(title)
      setChoice({ title, key: 'typed' })
    }
    placeText(`${prefix}${title}${suffix}`, 'end')
  }

  function addTap(amount: string) {
    placeText(`${text.trimEnd()} ${amount}`, 'end')
  }

  function startTimerNow() {
    if (target === null) return
    if (startTimer(target)) resetBar()
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (intent.kind === 'empty') return
    if (intent.kind === 'start') {
      if (startTimer(intent.target)) resetBar()
      return
    }
    if (intent.kind === 'stop') {
      if (stopTimer(intent.minutes)) resetBar()
      return
    }
    if (intent.kind === 'open') {
      onOpenGame(intent.game)
      resetBar()
      return
    }
    if (intent.kind === 'add') {
      const title = intent.title.trim()
      const exists = library.games.some((game) => game.title.trim().toLowerCase() === title.toLowerCase())
      if (exists) {
        toast.show({ message: 'That game is already in your backlog.' })
      } else {
        const undo = dispatch({ type: 'add', title })
        toast.show({
          message: `Added ${title} to Up next.`,
          action: { label: 'Undo', run: undo },
        })
      }
      resetBar()
      return
    }
    const undo = dispatch({
      type: 'log',
      target: intent.target,
      day: intent.day,
      minutes: intent.minutes,
      progress: intent.progress,
    })
    const title = intent.target.kind === 'existing' ? intent.target.game.title : intent.target.title
    let message = `Updated ${title}.`
    if (intent.minutes != null && intent.progress != null) {
      message = `Logged ${formatMinutes(intent.minutes)} to ${title} and set it to ${intent.progress}%.`
    } else if (intent.minutes != null) {
      const dayNote = intent.day !== today ? ` on ${formatDay(intent.day, today)}` : ''
      message = `Logged ${formatMinutes(intent.minutes)} to ${title}${dayNote}.`
    } else if (intent.progress != null) {
      message = `Set ${title} to ${intent.progress}%.`
    }
    toast.show({
      message,
      action: { label: 'Undo', run: undo },
    })
    resetBar()
  }

  const showTapChips = cleanTitle !== '' && parsed.minutes === null && parsed.command === null
  const playing = library.sessions.length === 0 ? shelf(library, 'playing')[0] : undefined
  const sample = playing?.title ?? 'Hades'

  return (
    <form className="log" onSubmit={handleSubmit} ref={formRef}>
      <h1 className="log-title">
        <label htmlFor="log-input">What did you play?</label>
      </h1>
      <div className="log-field">
        <input
          id="log-input"
          ref={inputRef}
          className="log-input"
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls="log-options"
          aria-activedescendant={showList && activeIndex >= 0 ? `log-option-${activeIndex}` : undefined}
          aria-autocomplete="list"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={handleChange}
          onKeyDown={handleKeyDown}
        />
        <button type="submit" className="button primary" disabled={intent.kind === 'empty'}>
          {buttonLabel}
        </button>
      </div>
      <div className="log-line">
        {chips.length > 0 ? (
          <p className="log-parsed">
            {chips.map((chip, index) => (
              <Fragment key={`${chip.label}-${index}`}>
                {index > 0 && ', '}
                <span>{chip.label}</span>
              </Fragment>
            ))}
          </p>
        ) : (
          <p className="log-hint">
            Type a game and a time, like {sample} 1h 30m.
            {running === null && <span className="log-hint-more"> Or type {sample} start.</span>}
          </p>
        )}
        {showTapChips && (
          <div className="log-taps" role="group" aria-label="Add time">
            {TAP_MINUTES.map((amount) => (
              <button
                key={amount}
                type="button"
                className={`button plain${amount === '2h' ? ' log-tap-2h' : ''}`}
                onClick={() => addTap(amount)}
              >
                {amount}
              </button>
            ))}
            <button type="button" className="button plain" onClick={startTimerNow}>
              Start timer
            </button>
          </div>
        )}
      </div>
      {showList && (
        <ul className="log-options" id="log-options" role="listbox" aria-label="Game suggestions">
          {options.map((option, index) => {
            const selected = index === activeIndex
            return (
              <li
                key={option.key}
                id={`log-option-${index}`}
                role="option"
                aria-selected={selected}
                className={selected ? 'log-option is-active' : 'log-option'}
                // Rows that appear under a resting pointer must not take the choice.
                onMouseMove={(event) => {
                  if (event.movementX !== 0 || event.movementY !== 0) setChoice({ title: cleanTitle, key: option.key })
                }}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseOption(option)}
              >
                {option.kind === 'game' && option.game.title}
                {option.kind === 'typed' && `Add "${option.title}" as a new game`}
                {option.kind === 'name' && (
                  <>
                    <span>{option.title}</span>
                    <span className="log-option-new">New</span>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </form>
  )
}
