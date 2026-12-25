import { formatDay, formatMinutes, toDay } from '../domain/day'
import { isForgotten } from '../domain/timer'
import type { Day, Library, SessionId, Target, Timer } from '../domain/types'
import { currentLibrary, dispatch } from '../store'
import { useToast } from './Toast'

const titleOf = (library: Library, timer: Timer): string => library.games.find((game) => game.id === timer.gameId)?.title ?? ''
const minutesOf = (library: Library, id: SessionId): number | undefined => library.sessions.find((session) => session.id === id)?.minutes

/** Starting, stopping and discarding the timer, each with its toast and undo. The first two say whether it happened. */
export function useTimer(today: Day) {
  const toast = useToast()

  function askHowLong(library: Library, timer: Timer) {
    const day = formatDay(toDay(new Date(timer.startedAt)), today).replace(/^(Today|Yesterday)$/, (word) => word.toLowerCase())
    toast.show({ message: `${titleOf(library, timer)} has been running since ${day}. Say how long you played first.` })
  }

  function startTimer(target: Target): boolean {
    const before = currentLibrary()
    const running = before.timer
    const undo = dispatch({ type: 'startTimer', target })
    const after = currentLibrary()
    if (after.timer === null || after.timer === running) {
      if (running === null) return false
      if (isForgotten(running, Date.now())) askHowLong(before, running)
      else toast.show({ message: `The timer for ${titleOf(before, running)} is already running.` })
      return false
    }
    const played = running === null ? undefined : minutesOf(after, running.id)
    const logged = running === null || played === undefined ? '' : `Logged ${formatMinutes(played)} to ${titleOf(before, running)}. `
    toast.show({ message: `${logged}Timer started for ${titleOf(after, after.timer)}.`, action: { label: 'Undo', run: undo } })
    return true
  }

  /** `minutes` is what the person says, or null for the time that was measured. */
  function stopTimer(minutes: number | null): boolean {
    const before = currentLibrary()
    const running = before.timer
    if (running === null) return false
    if (minutes === null && isForgotten(running, Date.now())) {
      askHowLong(before, running)
      return false
    }
    const undo = dispatch({ type: 'stopTimer', minutes })
    const played = minutesOf(currentLibrary(), running.id)
    const day = toDay(new Date(running.startedAt))
    const dayNote = day === today ? '' : ` on ${formatDay(day, today)}`
    toast.show({
      message: played === undefined
        ? 'That was under a minute, so nothing was logged.'
        : `Logged ${formatMinutes(played)} to ${titleOf(before, running)}${dayNote}.`,
      action: { label: 'Undo', run: undo },
    })
    return true
  }

  function discardTimer() {
    const undo = dispatch({ type: 'discardTimer' })
    toast.show({ message: 'Timer discarded.', action: { label: 'Undo', run: undo } })
  }

  return { startTimer, stopTimer, discardTimer }
}
