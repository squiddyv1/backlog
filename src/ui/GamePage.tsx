import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useArt } from '../art'
import type { ArtStatus } from '../art'
import { formatDay, formatMinutes } from '../domain/day'
import { statsOf } from '../domain/stats'
import { STATUSES, STATUS_LABEL } from '../domain/types'
import type { Day, Game, Library, Session } from '../domain/types'
import { homeHref } from '../route'
import { dispatch } from '../store'
import { ArtPicker } from './ArtPicker'
import { Backdrop } from './Backdrop'
import { Heatmap } from './Heatmap'
import { ProgressMeter } from './ProgressMeter'
import { useToast } from './Toast'
import { useGameActions } from './useGameActions'

const SHORT_LIST = 8

const ART_NOTE: Record<ArtStatus, string> = {
  ready: '',
  looking: '',
  missing: 'No picture found for this title.',
  failed: 'The picture search did not answer. It will try again next time.',
}

/** A text field that saves on blur, and when the page closes under it (such as with the Back button). */
function useDraft(value: string, save: (next: string) => void) {
  const [draft, setDraft] = useState(value)
  const flush = useRef(() => {})
  useEffect(() => setDraft(value), [value])
  // Not useEffect: that one can come too late when someone types and goes back at once.
  useLayoutEffect(() => {
    flush.current = () => {
      if (draft !== value) save(draft)
    }
  })
  useEffect(() => () => flush.current(), [])
  return {
    value: draft,
    onChange: (event: { target: { value: string } }) => setDraft(event.target.value),
    onBlur: () => flush.current(),
  }
}

interface GamePageProps {
  game: Game
  library: Library
  today: Day
}

export function GamePage({ game, library, today }: GamePageProps) {
  const toast = useToast()
  const artStatus = useArt(game)
  const { setStatus, setProgress, logMinutes, takeOffMinutes } = useGameActions(game, today)
  const [shownProgress, setShownProgress] = useState(game.progress)
  const [pickingArt, setPickingArt] = useState(false)
  const [allSessions, setAllSessions] = useState(false)
  const heading = useRef<HTMLHeadingElement>(null)

  const title = useDraft(game.title, (next) => dispatch({ type: 'edit', id: game.id, patch: { title: next } }))
  const platform = useDraft(game.platform, (next) => dispatch({ type: 'edit', id: game.id, patch: { platform: next.trim() } }))
  const note = useDraft(game.note, (next) => dispatch({ type: 'edit', id: game.id, patch: { note: next } }))

  useEffect(() => setShownProgress(game.progress), [game.progress])

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [])

  useEffect(() => {
    document.title = `${game.title} - Backlog`
    return () => {
      document.title = 'Backlog'
    }
  }, [game.title])

  function removeSession(session: Session) {
    const undo = dispatch({ type: 'removeSession', id: session.id })
    toast.show({
      message: `Removed ${formatMinutes(session.minutes)} on ${formatDay(session.day, today)}.`,
      action: { label: 'Undo', run: undo },
    })
  }

  function removeGame() {
    const undo = dispatch({ type: 'removeGame', id: game.id })
    window.location.hash = homeHref()
    toast.show({ message: `Removed ${game.title}.`, action: { label: 'Undo', run: undo } })
  }

  const stats = statsOf(library).byGame.get(game.id)
  const total = stats?.minutes ?? 0
  const last = stats?.last
  const facts = [
    game.platform,
    total > 0 ? `${formatMinutes(total)} in total` : 'not played yet',
    last ? `last played ${formatDay(last, today).replace(/^(Today|Yesterday)$/, (day) => day.toLowerCase())}` : '',
  ].filter((part) => part !== '')
  const platforms = [...new Set(library.games.map((item) => item.platform).filter((item) => item !== ''))].sort()
  const sessions = [...(stats?.sessions ?? [])]
    .sort((a, b) => b.day.localeCompare(a.day) || b.loggedAt - a.loggedAt)

  return (
    <main className="game-page">
      <Backdrop art={game.art} />
      <div className="app">
        <div className="top">
          <a className="button solid" href={homeHref()}>All games</a>
          <button type="button" className="button solid" onClick={() => setPickingArt(true)}>Change picture</button>
        </div>

        <div className="hero">
          <h1 tabIndex={-1} ref={heading}>{game.title}</h1>
          <p>{facts.join(', ').replace(/^n/, 'N')}</p>
          <div className="hero-actions">
            <button type="button" className="button primary" onClick={() => logMinutes(30)}>+30m</button>
            <button type="button" className="button primary" onClick={() => logMinutes(60)}>+1h</button>
            <button type="button" className="button primary" onClick={() => logMinutes(120)}>+2h</button>
            <button type="button" className="button solid" disabled={total === 0} onClick={() => takeOffMinutes(30)}>−30m</button>
          </div>
          {ART_NOTE[artStatus] !== '' && <p className="art-note">{ART_NOTE[artStatus]}</p>}
        </div>

        <Heatmap library={library} today={today} gameId={game.id} />

        <div className="page-columns">
          <div className="page-main">
            <div className="field">
              <label htmlFor="game-note">Where you left off</label>
              <textarea id="game-note" className="input" rows={3} {...note} />
            </div>
            <section>
              <h2>Sessions</h2>
              {sessions.length === 0 ? (
                <p className="page-empty">Nothing logged yet. The buttons above add time to today.</p>
              ) : (
                <ul className="sessions">
                  {(allSessions ? sessions : sessions.slice(0, SHORT_LIST)).map((session) => (
                    <li key={session.id}>
                      <span className="session-name">{formatDay(session.day, today)}</span>
                      <span className="session-time">{formatMinutes(session.minutes)}</span>
                      <button type="button" className="button plain" onClick={() => removeSession(session)}>Remove</button>
                    </li>
                  ))}
                </ul>
              )}
              {!allSessions && sessions.length > SHORT_LIST && (
                <button type="button" className="button" onClick={() => setAllSessions(true)}>
                  Show all {sessions.length} sessions
                </button>
              )}
            </section>
          </div>

          <div className="page-side">
            <fieldset className="field">
              <legend>Status</legend>
              <div className="segments">
                {STATUSES.map((status) => (
                  <label key={status} className="segment">
                    <input
                      type="radio"
                      name="game-status"
                      value={status}
                      checked={game.status === status}
                      onChange={() => setStatus(status)}
                    />
                    <span>{STATUS_LABEL[status]}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <div className="field">
              <label htmlFor="game-progress">Progress</label>
              <div className="game-progress">
                <ProgressMeter
                  id="game-progress"
                  value={game.progress}
                  label={`${game.title} progress`}
                  onCommit={setProgress}
                  onDraftChange={setShownProgress}
                />
                <span className="game-percent">{shownProgress}%</span>
              </div>
            </div>
            <div className="field">
              <label htmlFor="game-title">Title</label>
              <input id="game-title" className="input" {...title} />
            </div>
            <div className="field">
              <label htmlFor="game-platform">Platform</label>
              <input id="game-platform" className="input" list="platforms" {...platform} />
              <datalist id="platforms">
                {platforms.map((item) => <option key={item} value={item} />)}
              </datalist>
            </div>
            <button type="button" className="button danger" onClick={removeGame}>Remove game</button>
          </div>
        </div>
      </div>
      {pickingArt && <ArtPicker game={game} onClose={() => setPickingArt(false)} />}
    </main>
  )
}
