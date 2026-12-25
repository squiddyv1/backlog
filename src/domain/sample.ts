import { addDays, weekday } from './day'
import type { Day, Game, GameId, Library, Session, SessionId, Status } from './types'

interface Blueprint {
  title: string
  platform: string
  status: Status
  progress: number
  note: string
  addedDaysAgo: number
  beatenDaysAgo?: number
  playedBefore?: number
  /** Hours. Filled in, so the sample can pick by length at once. */
  length?: number
}

interface GameRecord {
  game: Game
  addedDaysAgo: number
}

const DAY_MS = 24 * 60 * 60 * 1000

const BLUEPRINTS: Blueprint[] = [
  {
    title: 'Hades',
    platform: 'PC',
    status: 'playing',
    progress: 65,
    note: 'Reached Elysium with the Adamant Rail.',
    addedDaysAgo: 380,
  },
  {
    title: 'Celeste',
    platform: 'Switch',
    status: 'playing',
    progress: 45,
    note: 'Chapter 5, collecting the red strawberries.',
    addedDaysAgo: 330,
  },
  {
    title: 'Elden Ring',
    platform: 'PS5',
    status: 'playing',
    progress: 38,
    note: 'Past Stormveil, heading to Liurnia.',
    addedDaysAgo: 210,
  },
  {
    title: 'Stardew Valley',
    platform: 'PC',
    status: 'playing',
    progress: 72,
    note: 'Summer of year two, saving for a coop.',
    addedDaysAgo: 420,
    playedBefore: 38 * 60,
  },
  {
    title: 'Hollow Knight',
    platform: 'PC',
    status: 'next',
    progress: 0,
    note: 'Queued after Hades.',
    addedDaysAgo: 18,
    length: 27,
  },
  {
    title: "Baldur's Gate 3",
    platform: 'PC',
    status: 'next',
    progress: 0,
    note: 'Waiting for a free weekend.',
    addedDaysAgo: 11,
    length: 70,
  },
  {
    title: 'The Legend of Zelda: Breath of the Wild',
    platform: 'Switch',
    status: 'beaten',
    progress: 100,
    note: 'All four Divine Beasts and 78 shrines.',
    addedDaysAgo: 520,
    beatenDaysAgo: 290,
  },
  {
    title: 'Portal 2',
    platform: 'PC',
    status: 'beaten',
    progress: 100,
    note: 'Finished the co-op campaign too.',
    addedDaysAgo: 450,
    beatenDaysAgo: 164,
  },
  {
    title: 'Disco Elysium',
    platform: 'PC',
    status: 'beaten',
    progress: 100,
    note: 'The final dream sequence stuck with me.',
    addedDaysAgo: 360,
    beatenDaysAgo: 47,
  },
  {
    title: 'Dark Souls III',
    platform: 'PS5',
    status: 'shelved',
    progress: 25,
    note: 'Stuck at the Dancer for now.',
    addedDaysAgo: 300,
  },
  {
    title: 'The Witcher 3',
    platform: 'PC',
    status: 'shelved',
    progress: 15,
    note: 'Left at the Bloody Baron.',
    addedDaysAgo: 260,
  },
  {
    title: 'A Short Hike',
    platform: 'Switch',
    status: 'next',
    progress: 0,
    note: 'For a slow evening.',
    addedDaysAgo: 96,
    length: 2,
  },
  {
    title: 'Firewatch',
    platform: 'PC',
    status: 'next',
    progress: 0,
    note: 'Got it in the summer sale.',
    addedDaysAgo: 171,
    length: 4,
  },
  {
    title: 'Outer Wilds',
    platform: 'PC',
    status: 'next',
    progress: 0,
    note: 'Go in blind, everyone says.',
    addedDaysAgo: 240,
    length: 15,
  },
]

const QUIET_RANGES: [number, number][] = [
  [-128, -121],
  [-244, -237],
]

function dayEpoch(day: Day, hour = 12, minute = 0): number {
  const year = Number(day.slice(0, 4))
  const month = Number(day.slice(5, 7))
  const date = Number(day.slice(8, 10))
  return Date.UTC(year, month - 1, date, hour, minute, 0, 0)
}

function mulberry32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function mustGame(games: Game[], title: string): Game {
  const game = games.find(item => item.title === title)
  if (!game) throw new Error(`Missing sample game: ${title}`)
  return game
}

function pickGame(records: GameRecord[], offset: number, rng: () => number, excludeId: GameId | null): Game {
  const daysAgo = -offset
  const available = records.filter(record => (
    record.game.status !== 'next' &&
    record.addedDaysAgo >= daysAgo &&
    record.game.id !== excludeId
  ))
  const fallback = available.length > 0
    ? available
    : records.filter(record => record.game.status !== 'next' && record.addedDaysAgo >= daysAgo)
  const weights = fallback.map(({ game }) => {
    if (game.status === 'playing') return offset > -30 ? 3 : 1.3
    if (game.status === 'beaten') return offset > -30 ? 0.8 : 2.2
    return 0.6
  })
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  let target = rng() * total
  for (let index = 0; index < fallback.length; index += 1) {
    target -= weights[index] ?? 0
    if (target <= 0) {
      const chosen = fallback[index]
      if (chosen) return chosen.game
    }
  }
  const last = fallback[fallback.length - 1]
  if (!last) throw new Error('No sample game available')
  return last.game
}

export function sampleLibrary(today: Day): Library {
  const baseEpoch = dayEpoch(today)
  const games: Game[] = []
  const records: GameRecord[] = []

  BLUEPRINTS.forEach((blueprint, index) => {
    const idText = `game-${index + 1}`
    const game: Game = {
      id: idText as GameId,
      title: blueprint.title,
      platform: blueprint.platform,
      status: blueprint.status,
      progress: blueprint.progress,
      note: blueprint.note,
      art: { kind: 'auto' },
      addedAt: baseEpoch - blueprint.addedDaysAgo * DAY_MS,
      beatenAt: blueprint.beatenDaysAgo === undefined ? null : baseEpoch - blueprint.beatenDaysAgo * DAY_MS,
      playedBefore: blueprint.playedBefore ?? 0,
      length: blueprint.length === undefined ? { kind: 'auto' } : { kind: 'known', minutes: blueprint.length * 60, foundFor: blueprint.title },
    }
    games.push(game)
    records.push({ game, addedDaysAgo: blueprint.addedDaysAgo })
  })

  const rng = mulberry32(0x5eed1234)
  const sessions: Session[] = []
  let sessionCount = 0

  const addSession = (game: Game, day: Day, minutes: number, hour: number, minute: number): void => {
    sessionCount += 1
    const idText = `session-${sessionCount}`
    sessions.push({
      id: idText as SessionId,
      gameId: game.id,
      day,
      minutes,
      loggedAt: dayEpoch(day, hour, minute),
    })
  }

  const hades = mustGame(games, 'Hades')
  const celeste = mustGame(games, 'Celeste')
  const stardew = mustGame(games, 'Stardew Valley')

  for (let offset = -396; offset <= 0; offset += 1) {
    const day = addDays(today, offset)
    if (offset === 0) {
      addSession(hades, day, 75, 19, 15)
      addSession(celeste, day, 60, 21, 5)
      continue
    }
    if (offset === -1) {
      addSession(stardew, day, 90, 20, 10)
      addSession(hades, day, 40, 18, 30)
      continue
    }

    const inStreak = offset >= -14
    const quiet = QUIET_RANGES.some(([from, to]) => offset >= from && offset <= to)
    const dayOfWeek = weekday(day)
    const weekend = dayOfWeek === 0 || dayOfWeek === 6
    let play: boolean
    if (inStreak || offset === -396) play = true
    else if (quiet) play = false
    else play = rng() < (weekend ? 0.8 : 0.33)
    if (!play) continue

    const count = rng() < (weekend ? 0.5 : 0.22) ? 2 : 1
    let lastGameId: GameId | null = null
    for (let index = 0; index < count; index += 1) {
      const game = pickGame(records, offset, rng, lastGameId)
      lastGameId = game.id
      const rawMinutes = weekend ? 25 + rng() * 130 : 10 + rng() * 80
      const minutes = Math.round(rawMinutes / 5) * 5
      const hour = 18 + index * 2 + Math.floor(rng() * 2)
      const minute = Math.floor(rng() * 60)
      addSession(game, day, minutes, hour, minute)
    }
  }

  return { version: 1, games, sessions, timer: null }
}
