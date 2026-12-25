import { useEffect, useState } from 'react'
import { formatMinutes } from '../domain/day'
import { elapsedMinutes, isForgotten } from '../domain/timer'
import type { Day, Game, Library, Timer } from '../domain/types'
import { gameHref } from '../route'
import { useTimer } from './useTimer'

const MINUTE_MS = 60_000
const FORGOTTEN_CHOICES = [60, 120, 180, 240]

/** The time, renewed each time another whole minute has passed on the timer. */
export function useTimerNow(timer: Timer | null): number {
  const [now, setNow] = useState(() => Date.now())
  const startedAt = timer?.startedAt

  useEffect(() => {
    if (startedAt === undefined) return
    let next: number | undefined
    function refresh() {
      const time = Date.now()
      setNow(time)
      window.clearTimeout(next)
      next = window.setTimeout(refresh, MINUTE_MS - (Math.max(0, time - (startedAt ?? time)) % MINUTE_MS))
    }
    refresh()
    // Phones stop timeouts in a page that is out of sight.
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearTimeout(next)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [startedAt])

  return now
}

interface TimerPanelProps {
  timer: Timer
  game: Game
  today: Day
  /** What else the person can do, where there is a log bar to do it in. */
  note?: string
}

/** The running or forgotten timer, shared by the log bar's strip and the game page. */
export function TimerPanel({ timer, game, today, note }: TimerPanelProps) {
  const now = useTimerNow(timer)
  const { stopTimer, discardTimer } = useTimer(today)
  const elapsed = elapsedMinutes(timer, now)

  if (isForgotten(timer, now)) {
    return (
      <section className="timer-strip" aria-label="Timer">
        <p className="timer-question">
          {game.title} has been running for {formatMinutes(elapsed)}. How long did you play?
        </p>
        <div className="timer-actions">
          {FORGOTTEN_CHOICES.map((minutes) => (
            <button key={minutes} type="button" className="button" onClick={() => stopTimer(minutes)}>
              {formatMinutes(minutes)}
            </button>
          ))}
          <button type="button" className="button plain" onClick={discardTimer}>
            Discard
          </button>
        </div>
        {note !== undefined && <p className="timer-note">{note}</p>}
      </section>
    )
  }

  return (
    <section className="timer-strip" aria-label="Timer">
      <p className="timer-meta">
        <a className="timer-title" href={gameHref(game.id)}>
          {game.title}
        </a>
        <span className="timer-elapsed">{elapsed < 1 ? 'Just started' : formatMinutes(elapsed)}</span>
      </p>
      <div className="timer-actions">
        <button type="button" className="button primary" onClick={() => stopTimer(null)}>
          Stop and log
        </button>
        <button type="button" className="button plain" onClick={discardTimer}>
          Discard
        </button>
      </div>
    </section>
  )
}

interface TimerStripProps {
  library: Library
  today: Day
}

export function TimerStrip({ library, today }: TimerStripProps) {
  const timer = library.timer
  if (timer === null) return null
  const game = library.games.find((item) => item.id === timer.gameId)
  if (game === undefined) return null
  return <TimerPanel timer={timer} game={game} today={today} note="Or type stop 2h 30m." />
}
