import { describe, expect, it } from 'vitest'
import { parseDay } from './day'
import { matchGames, parseLine, toIntent, type ParsedLine } from './parseLog'
import type { Day, Game, GameId, Status, Target } from './types'

function day(text: string): Day {
  const parsed = parseDay(text)
  if (parsed === null) throw new Error(`Bad test day: ${text}`)
  return parsed
}

function game(id: string, title: string, status: Status = 'playing'): Game {
  return {
    id: id as GameId,
    title,
    platform: '',
    status,
    progress: 0,
    note: '',
    art: { kind: 'auto' },
    addedAt: 0,
    beatenAt: null,
  }
}

const today = day('2026-12-22')

describe('parseLine', () => {
  it('reads Bridge Constructor as a title', () => {
    expect(parseLine('Bridge Constructor 1h', [], today)).toEqual({ title: 'Bridge Constructor', day: null, minutes: 60, progress: null })
    expect(parseLine('Constructor 5', [], today).title).toBe('Constructor 5')
  })

  it('never reads a picked name as a day or a time', () => {
    expect(parseLine('Yesterday 1h', [], today, 'Yesterday')).toEqual({ title: 'Yesterday', day: null, minutes: 60, progress: null })
  })

  it('parses a line with a title containing digits and a tail', () => {
    const games = [game('g1', 'Left 4 Dead 2')]
    expect(parseLine('Left 4 Dead 2 1h30 yesterday', games, today)).toEqual({
      title: 'Left 4 Dead 2',
      day: day('2026-12-21'),
      minutes: 90,
      progress: null,
    })
  })

  it('parses titles with numbers that are not durations', () => {
    const games = [game('g1', '7 Days to Die'), game('g2', 'Persona 5')]
    expect(parseLine('7 Days to Die 45m', games, today)).toEqual({
      title: '7 Days to Die',
      day: null,
      minutes: 45,
      progress: null,
    })
    expect(parseLine('Persona 5', games, today)).toEqual({
      title: 'Persona 5',
      day: null,
      minutes: null,
      progress: null,
    })
  })

  it('understands the tail tokens in any order', () => {
    const permutations = [
      '1h30 60% yesterday',
      '1h30 yesterday 60%',
      '60% 1h30 yesterday',
      '60% yesterday 1h30',
      'yesterday 1h30 60%',
      'yesterday 60% 1h30',
    ]
    for (const text of permutations) {
      expect(parseLine(text, [], today)).toEqual({
        title: '',
        day: day('2026-12-21'),
        minutes: 90,
        progress: 60,
      })
    }
  })

  it('parses spaced durations as one token', () => {
    expect(parseLine('hades 1h 30m', [], today)).toEqual({
      title: 'hades',
      day: null,
      minutes: 90,
      progress: null,
    })
  })

  it('accepts every duration form and rejects bare numbers', () => {
    const cases: [string, number | null][] = [
      ['Hades 45m', 45],
      ['Hades 45 min', 45],
      ['Hades 45 minutes', 45],
      ['Hades 2h', 120],
      ['Hades 2 hours', 120],
      ['Hades 1.5h', 90],
      ['Hades 1h30', 90],
      ['Hades 1h30m', 90],
      ['Hades 1h 30m', 90],
      ['Hades 45', null],
    ]
    for (const [text, minutes] of cases) {
      const parsed = parseLine(text, [], today)
      expect(parsed.minutes).toBe(minutes)
      expect(parsed.title).toBe(minutes === null ? text : 'Hades')
    }
  })

  it('rejects zero and too-long durations', () => {
    expect(parseLine('Hades 0m', [], today)).toEqual({
      title: 'Hades 0m',
      day: null,
      minutes: null,
      progress: null,
    })
    expect(parseLine('Hades 25h', [], today)).toEqual({
      title: 'Hades 25h',
      day: null,
      minutes: null,
      progress: null,
    })
    expect(parseLine('Hades 24h', [], today).minutes).toBe(1440)
    expect(parseLine('Hades 1m', [], today).minutes).toBe(1)
  })

  it('keeps a title that ends in a token when that title already exists', () => {
    const games = [game('g1', 'Black Friday')]
    expect(parseLine('Black Friday', games, today)).toEqual({
      title: 'Black Friday',
      day: null,
      minutes: null,
      progress: null,
    })
    expect(parseLine('Black Friday 1h', games, today)).toEqual({
      title: 'Black Friday',
      day: null,
      minutes: 60,
      progress: null,
    })
    expect(parseLine('Black Friday', [], day('2026-12-22'))).toEqual({
      title: 'Black Friday',
      day: null,
      minutes: null,
      progress: null,
    })
  })

  it('rejects future dates as tokens', () => {
    expect(parseLine('Hades 2026-12-23', [], today)).toEqual({
      title: 'Hades 2026-12-23',
      day: null,
      minutes: null,
      progress: null,
    })
    expect(parseLine('Hades 2027-01-01', [], today).day).toBeNull()
    expect(parseLine('Hades 2026-12-22', [], today)).toEqual({
      title: 'Hades',
      day: today,
      minutes: null,
      progress: null,
    })
  })

  it('parses progress from 0 to 100', () => {
    expect(parseLine('Hades 0%', [], today).progress).toBe(0)
    expect(parseLine('Hades 100%', [], today).progress).toBe(100)
    expect(parseLine('Hades 101%', [], today)).toEqual({
      title: 'Hades 101%',
      day: null,
      minutes: null,
      progress: null,
    })
  })

  it('parses every day form without going into the future', () => {
    expect(parseLine('Hades today', [game('g1', 'Hades')], today).day).toBe('2026-12-22')
    expect(parseLine('Hades yesterday', [game('g1', 'Hades')], today).day).toBe('2026-12-21')
    expect(parseLine('Hades 3d ago', [], today).day).toBe('2026-12-19')
    expect(parseLine('Hades 3 days ago', [], today).day).toBe('2026-12-19')
    expect(parseLine('Hades friday', [game('g1', 'Hades')], today).day).toBe('2026-12-18')
    expect(parseLine('Hades fri', [game('g1', 'Hades')], today).day).toBe('2026-12-18')
    expect(parseLine('Hades tue', [game('g1', 'Hades')], today).day).toBe('2026-12-15')
    expect(parseLine('Hades 12 dec', [], today).day).toBe('2026-12-12')
    expect(parseLine('Hades dec 12', [], today).day).toBe('2026-12-12')
    expect(parseLine('Hades 25 dec', [], today).day).toBe('2025-12-25')
    expect(parseLine('Hades 2026-12-20', [], today).day).toBe('2026-12-20')
  })

  it('takes each token kind at most once', () => {
    const parsed = parseLine('Hades 1h 2h', [], today)
    expect(parsed.minutes).toBe(120)
    expect(parsed.title).toBe('Hades 1h')
  })
})

describe('matchGames', () => {
  it('ranks exact, prefix, later word prefix, substring and initials', () => {
    const games = [
      game('g1', 'Super Hades'),
      game('g2', 'Hades II'),
      game('g3', 'Hades'),
      game('g4', 'The Legend of Zelda: Breath of the Wild'),
      game('g5', 'Zelda Classic'),
      game('g6', 'Baldurs Gate 3'),
    ]
    expect(matchGames('hades', games).map(item => item.id)).toEqual(['g3', 'g2', 'g1'])
    expect(matchGames('zelda', games).map(item => item.id)).toEqual(['g5', 'g4'])
    expect(matchGames('gate', games).map(item => item.id)).toEqual(['g6'])
    expect(matchGames('botw', games).map(item => item.id)).toEqual(['g4'])
    expect(matchGames('', games)).toEqual([])
    expect(matchGames('   ', games)).toEqual([])
  })

  it('ignores case, accents and punctuation', () => {
    const games = [
      game('g1', 'Pokémon'),
      game('g2', 'Hollow Knight: Silksong'),
      game('g3', "Baldur's Gate 3"),
    ]
    expect(matchGames('pokemon', games).map(item => item.id)).toEqual(['g1'])
    expect(matchGames('hollow knight silk', games).map(item => item.id)).toEqual(['g2'])
    expect(matchGames('baldurs gate', games).map(item => item.id)).toEqual(['g3'])
  })

  it('puts playing games first, then shorter titles within a rank', () => {
    const games = [
      game('g1', 'Haunted', 'shelved'),
      game('g2', 'Hades II', 'playing'),
      game('g3', 'Halo', 'next'),
      game('g4', 'Hades', 'playing'),
    ]
    expect(matchGames('ha', games).map(item => item.id)).toEqual(['g4', 'g2', 'g3', 'g1'])
  })
})

describe('toIntent', () => {
  const line: ParsedLine = { title: 'Hades', day: null, minutes: null, progress: null }
  const target: Target = { kind: 'existing', game: game('g1', 'Hades') }

  it('is empty without a target', () => {
    expect(toIntent({ ...line, minutes: 30 }, null, today)).toEqual({ kind: 'empty' })
  })

  it('logs when there are minutes or progress', () => {
    expect(toIntent({ ...line, minutes: 30, day: day('2026-12-20') }, target, today)).toEqual({
      kind: 'log',
      target,
      day: day('2026-12-20'),
      minutes: 30,
      progress: null,
    })
    expect(toIntent({ ...line, progress: 50 }, target, today)).toEqual({
      kind: 'log',
      target,
      day: today,
      minutes: null,
      progress: 50,
    })
  })

  it('opens an existing game or adds a new title', () => {
    expect(toIntent(line, target, today)).toEqual({ kind: 'open', game: target.game })
    expect(toIntent({ ...line, title: 'Celeste' }, { kind: 'new', title: 'Celeste' }, today)).toEqual({
      kind: 'add',
      title: 'Celeste',
    })
  })
})

describe('titles that look like tokens', () => {
  it('keeps a weekday in a new title that has no time', () => {
    expect(parseLine('Black Friday', [], today).title).toBe('Black Friday')
  })

  it('still reads a weekday after a known game', () => {
    const line = parseLine('hades friday', [game('g1', 'Hades')], today)
    expect(line).toMatchObject({ title: 'hades', day: '2026-12-18' })
  })

  it('ignores an absurd number of days ago', () => {
    expect(parseLine('Hades 99999999d ago', [], today).day).toBeNull()
  })

  it.each(['half life', 'half-life', 'halflife'])('finds Half-Life 2 from "%s"', query => {
    expect(matchGames(query, [game('g1', 'Half-Life 2')])).toHaveLength(1)
  })
})
