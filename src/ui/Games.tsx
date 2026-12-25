import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { KeyboardEvent as ReactKeyboardEvent } from 'react'
import { STATUSES, STATUS_LABEL } from '../domain/types'
import type { Day, Game, GameId, Library, Status } from '../domain/types'
import { useListArt } from '../art'
import { candidates, pickGame, pickReason, WISHES } from '../domain/pick'
import type { Wish } from '../domain/pick'
import { shelf } from '../domain/library'
import { statsOf } from '../domain/stats'
import { useLengths } from '../length'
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

const NO_GAMES: Game[] = []

const WISH_VALUES = new Set<string>(WISHES.map((item) => item.wish))

const NOTHING_FITS: Record<Wish, string> = {
  any: 'Nothing here to pick. Add a game to Up next.',
  evening: "Nothing here is known to fit in an evening. You can set a game's length on its page.",
  weekend: "Nothing here is known to fit in a weekend. You can set a game's length on its page.",
  long: "Nothing here is known to be long enough. You can set a game's length on its page.",
  waiting: 'Nothing here to pick. Add a game to Up next.',
}

function loadWish(): Wish {
  try {
    const value = localStorage.getItem('backlog.wish')
    return value !== null && WISH_VALUES.has(value) ? (value as Wish) : 'any'
  } catch {
    return 'any'
  }
}

function saveWish(wish: Wish): void {
  try {
    localStorage.setItem('backlog.wish', wish)
  } catch {
    // The choice just doesn't survive the session.
  }
}

export function Games({ library, today, onOpenGame }: GamesProps) {
  const toast = useToast()
  const [tab, setTab] = useState<Status>('playing')
  const [wish, setWish] = useState<Wish>(loadWish)
  const [picking, setPicking] = useState(false)
  const [pickHighlight, setPickHighlight] = useState<string | null>(null)
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [emptyWish, setEmptyWish] = useState<Wish | null>(null)
  const pickTimer = useRef<number | null>(null)
  const lastPick = useRef<GameId | null>(null)
  const gamesRef = useRef<HTMLElement>(null)

  const games = useMemo(() => shelf(library, tab), [library, tab])
  const pool = useMemo(() => candidates(games, wish), [games, wish])
  const { byGame } = statsOf(library)
  // The open list first, then the rest, so other tabs and the activity page have art too.
  useListArt(useMemo(() => [...games, ...library.games], [games, library]))
  useLengths(tab === 'next' ? games : NO_GAMES)
  useListMotion(gamesRef, tab, games)
  const counts: Record<Status, number> = { playing: 0, next: 0, beaten: 0, shelved: 0 }
  for (const game of library.games) {
    counts[game.status] += 1
  }

  function stopPicking(): void {
    if (pickTimer.current != null) window.clearTimeout(pickTimer.current)
    pickTimer.current = null
  }

  useEffect(() => {
    stopPicking()
    lastPick.current = null
    setPicking(false)
    setPickHighlight(null)
    setPickedId(null)
    setEmptyWish(null)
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
    stopPicking()
    setPicking(false)
    setPickHighlight(null)
    setPickedId(null)
    setEmptyWish(null)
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

  function chooseWish(next: Wish) {
    setWish(next)
    saveWish(next)
    stopPicking()
    setPicking(false)
    setPickHighlight(null)
    setPickedId(null)
    setEmptyWish(null)
  }

  function pickOne() {
    if (picking) return
    if (pool.length === 0) {
      setPickedId(null)
      setPickHighlight(null)
      setEmptyWish(wish)
      return
    }
    const chosen = pickGame(games, wish, Date.now(), Math.random, lastPick.current)
    if (chosen === null) return
    setEmptyWish(null)
    setPickedId(null)
    setPickHighlight(null)
    if (pool.length === 1 || !motionAllowed()) {
      lastPick.current = chosen.id
      setPickedId(chosen.id)
      return
    }
    setPicking(true)
    let step = 0
    const totalShown = 11
    const tick = () => {
      if (step >= totalShown) {
        pickTimer.current = null
        setPickHighlight(null)
        setPickedId(chosen.id)
        setPicking(false)
        lastPick.current = chosen.id
        return
      }
      const next = pool[step % pool.length]
      if (next !== undefined) setPickHighlight(next.id)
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
      ? picking && pickHighlight !== null
        ? pickHighlight
        : pickedId
      : null
  const activePicked = picked && !picking ? picked : null
  const absentWish = emptyWish !== null && pool.length === 0 ? emptyWish : null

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
          <div className="picker">
            <label className="visually-hidden" htmlFor="pick-wish">What kind of game</label>
            <select
              id="pick-wish"
              className="select"
              value={wish}
              onChange={(event) => chooseWish(event.target.value as Wish)}
            >
              {WISHES.map(({ wish: value, label }) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
            <button type="button" className="button" onClick={pickOne} disabled={picking}>
              {picking ? 'Picking…' : picked !== null ? 'Pick another' : 'Pick one for me'}
            </button>
          </div>
        )}
      </div>
      {activePicked && (
        <div className="picked" aria-live="polite">
          <p>
            Try <strong>{activePicked.title}</strong>.
            <span className="picked-reason">{pickReason(activePicked, Date.now())}</span>
          </p>
          <button type="button" className="button primary" onClick={() => startPlaying(activePicked)}>
            Start playing
          </button>
        </div>
      )}
      {!activePicked && absentWish !== null && (
        <div className="picked" aria-live="polite">
          <p>{NOTHING_FITS[absentWish]}</p>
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
