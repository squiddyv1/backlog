import { formatMinutes } from '../domain/day'
import type { Library } from '../domain/types'

export function oldSummary(library: Library): string {
  const count = library.games.length
  const minutes = library.sessions.reduce((total, session) => total + session.minutes, 0)
  const games = `${count} ${count === 1 ? 'game' : 'games'}`
  const time = minutes > 0 ? ` and ${formatMinutes(minutes)} of play` : ''
  return `This browser has ${games}${time} from before accounts.`
}
