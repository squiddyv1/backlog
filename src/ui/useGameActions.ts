import { formatDay, formatMinutes } from '../domain/day'
import { takeOff } from '../domain/library'
import type { Day, Game, Status } from '../domain/types'
import { currentLibrary, dispatch } from '../store'
import { useToast } from './Toast'

/** What a person can do to one game, each with its toast and undo. */
export function useGameActions(game: Game, today: Day) {
  const toast = useToast()

  function setStatus(status: Status) {
    if (status === game.status) return
    const undo = dispatch({ type: 'edit', id: game.id, patch: { status } })
    if (status === 'beaten') toast.show({ message: `Marked ${game.title} as beaten.`, action: { label: 'Undo', run: undo } })
  }

  function setProgress(progress: number) {
    if (progress === game.progress) return
    const undo = dispatch({ type: 'edit', id: game.id, patch: { progress } })
    if (progress >= 100 && game.status !== 'beaten') {
      toast.show({
        message: `${game.title} reached 100%.`,
        action: { label: 'Mark as beaten', run: () => dispatch({ type: 'edit', id: game.id, patch: { status: 'beaten' } }) },
      })
    } else {
      toast.show({ message: `Set ${game.title} to ${progress}%.`, action: { label: 'Undo', run: undo } })
    }
  }

  function logMinutes(minutes: number) {
    const undo = dispatch({ type: 'log', target: { kind: 'existing', game }, day: today, minutes, progress: null })
    toast.show({ message: `Logged ${formatMinutes(minutes)} to ${game.title}.`, action: { label: 'Undo', run: undo } })
  }

  function takeOffMinutes(minutes: number) {
    const result = takeOff(currentLibrary(), game.id, minutes)
    if (result === null) return
    const undo = dispatch({ type: 'takeOff', id: game.id, minutes })
    const dayNote = result.day === today ? '' : ` on ${formatDay(result.day, today)}`
    toast.show({ message: `Took ${formatMinutes(result.taken)} off ${game.title}${dayNote}.`, action: { label: 'Undo', run: undo } })
  }

  return { setStatus, setProgress, logMinutes, takeOffMinutes }
}
