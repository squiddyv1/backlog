import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { STATUSES, STATUS_LABEL } from '../domain/types'
import type { Day, Game, Library, Status } from '../domain/types'
import { useListArt } from '../art'
import { shelf } from '../domain/library'
import { statsOf } from '../domain/stats'
import { motionAllowed, useListMotion } from '../motion'
import { dispatch } from '../store'
import { GameRow } from './GameRow'
import { useToast } from './Toast'

interface GamesProps {
  library: Library
  today: Day
  onOpenGame: (game: Game) => void
}

const EMPTY_TEXT: Record<Status, string> = {
  playing: 'Nothing is playing yet. Press Start playing on an Up next game, or log one above.',
  next: 'Nothing is up next yet. Type a game above and press Enter to add it.',
  beaten: 'Nothing is beaten yet. Mark a game as beaten on its page when you finish it.',
  shelved: 'Nothing is shelved yet. Change a game\'s status on its page to shelve it.',
}

export function Games({ library, today, onOpenGame }: GamesProps) {
  const toast = useToast()
  const [tab, setTab] = useState<Status>('playing')
  const [picking, setPicking] = useState(false)
  const [pickIndex, setPickIndex] = useState<number | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const pickTimer = useRef<number | null>(null)
  const gamesRef = useRef<HTMLElement>(null)

  const games = useMemo(() => shelf(library, tab), [library, tab])
  const { byGame } = statsOf(library)
  // The open list first, then the rest, so other tabs and the activity page have art too.
  useListArt(useMemo(() => [...games, ...library.games], [games, library]))
  useListMotion(gamesRef, tab)
  const counts: Record<Status, number> = { playing: 0, next: 0, beaten: 0, shelved: 0 }
  for (const game of library.games) {
    counts[game.status] += 1
  }

  useEffect(() => {
    if (pickTimer.current != null) window.clearTimeout(pickTimer.current)
    pickTimer.current = null
    setPicking(false)
    setPickIndex(null)
    setPickedId(null)
  }, [tab])

  useEffect(() => {
    return () => {
      if (pickTimer.current != null) window.clearTimeout(pickTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!pickedId) return
    const element = gamesRef.current?.querySelector('[data-highlighted="true"]')
    if (element instanceof HTMLElement) {
      element.scrollIntoView({ block: 'nearest', behavior: motionAllowed() ? 'smooth' : 'auto' })
    }
  }, [pickedId])

  const startPlaying = useCallback((game: Game) => {
    if (pickTimer.current != null) window.clearTimeout(pickTimer.current)
    pickTimer.current = null
    setPicking(false)
    setPickIndex(null)
    setPickedId(null)
    const undo = dispatch({
      type: 'log',
      target: { kind: 'existing', game },
      day: today,
      minutes: null,
      progress: null,
    })
    toast.show({
      message: `Moved ${game.title} to Playing.`,
      action: { label: 'Undo', run: undo },
    })
  }, [today, toast])

  function pickOne() {
    if (picking) return
    const candidates = shelf(library, 'next')
    if (candidates.length < 2) return
    const targetIndex = Math.floor(Math.random() * candidates.length)
    const chosen = candidates[targetIndex]
    if (!chosen) return
    setPickedId(null)
    if (!motionAllowed()) {
      setPickedId(chosen.id)
      return
    }
    setPicking(true)
    let step = 0
    const totalShown = 11
    const tick = () => {
      if (step >= totalShown) {
        pickTimer.current = null
        setPickIndex(null)
        setPickedId(chosen.id)
        setPicking(false)
        return
      }
      setPickIndex(step % candidates.length)
      step += 1
      pickTimer.current = window.setTimeout(tick, 80)
    }
    pickTimer.current = window.setTimeout(tick, 60)
  }

  function handleTabKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>, status: Status) {
    const index = STATUSES.indexOf(status)
    let nextIndex: number | null = null
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % STATUSES.length
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + STATUSES.length) % STATUSES.length
    else if (event.key === 'Home') nextIndex = 0
    else if (event.key === 'End') nextIndex = STATUSES.length - 1
    if (nextIndex == null) return
    event.preventDefault()
    const nextStatus = STATUSES[nextIndex]
    if (!nextStatus) return
    setTab(nextStatus)
    document.getElementById(`games-tab-${nextStatus}`)?.focus()
  }

  const picked = pickedId ? games.find((game) => game.id === pickedId) ?? null : null
  const highlightId =
    tab === 'next'
      ? picking && pickIndex != null
        ? games[pickIndex]?.id ?? null
        : pickedId
      : null
  const activePicked = picked && !picking ? picked : null

  return (
    <section className="games" aria-label="Games" ref={gamesRef}>
      <div className="games-head">
        <div className="tabs" role="tablist" aria-label="Game status">
          {STATUSES.map((status) => {
            const selected = tab === status
            return (
              <button
                key={status}
                id={`games-tab-${status}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls="games-panel"
                tabIndex={selected ? 0 : -1}
                className="tab"
                onClick={() => setTab(status)}
                onKeyDown={(event) => handleTabKeyDown(event, status)}
              >
                {STATUS_LABEL[status]}
                <span className="tab-count">{counts[status]}</span>
              </button>
            )
          })}
        </div>
        {tab === 'next' && games.length >= 2 && (
          <button type="button" className="button" onClick={pickOne} disabled={picking}>
            {picking ? 'Picking…' : 'Pick one for me'}
          </button>
        )}
      </div>
      {activePicked && (
        <div className="picked" aria-live="polite">
          <p>
            Try <strong>{activePicked.title}</strong>.
          </p>
          <button type="button" className="button primary" onClick={() => startPlaying(activePicked)}>
            Start playing
          </button>
        </div>
      )}
      <div id="games-panel" role="tabpanel" aria-labelledby={`games-tab-${tab}`}>
        {games.length === 0 ? (
          <p className="games-empty">{EMPTY_TEXT[tab]}</p>
        ) : (
          <>
            {tab === 'playing' && (
              <div className="game-cols" aria-hidden="true">
                <span>Game</span>
                <span>Last 4 weeks</span>
                <span>Progress</span>
                <span>Played</span>
                <span />
              </div>
            )}
            <ul className="game-list">
              {games.map((game) => (
                <GameRow
                  key={game.id}
                  game={game}
                  stats={byGame.get(game.id)}
                  today={today}
                  highlighted={highlightId === game.id}
                  onOpen={onOpenGame}
                  onStartPlaying={startPlaying}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    </section>
  )
}
