import { describe, expect, it } from 'vitest'
import { addDays, formatDay, formatMinutes, parseAmount, parseDay, toDay, weekday } from './day'
import type { Day } from './types'

function day(text: string): Day {
  const parsed = parseDay(text)
  if (parsed === null) throw new Error(`Bad test day: ${text}`)
  return parsed
}

describe('day', () => {
  it('builds a local day from a Date', () => {
    expect(toDay(new Date(2026, 11, 22, 15, 30))).toBe('2026-12-22')
    expect(toDay(new Date(2026, 0, 5, 0, 0))).toBe('2026-01-05')
  })

  it('parses only real calendar dates in YYYY-MM-DD', () => {
    expect(parseDay('2026-12-22')).toBe('2026-12-22')
    expect(parseDay('2024-02-29')).toBe('2024-02-29')
    expect(parseDay('2026-02-29')).toBeNull()
    expect(parseDay('2026-02-30')).toBeNull()
    expect(parseDay('2026-13-01')).toBeNull()
    expect(parseDay('2026-00-10')).toBeNull()
    expect(parseDay('2026-2-3')).toBeNull()
    expect(parseDay('2026-12-22 ')).toBeNull()
    expect(parseDay('not a day')).toBeNull()
  })

  it('adds and subtracts days across DST and leap days', () => {
    expect(addDays(day('2026-03-07'), 2)).toBe('2026-03-09')
    expect(addDays(day('2026-03-08'), -1)).toBe('2026-03-07')
    expect(addDays(day('2026-11-01'), 1)).toBe('2026-11-02')
    expect(addDays(day('2024-02-28'), 1)).toBe('2024-02-29')
    expect(addDays(day('2024-02-29'), 1)).toBe('2024-03-01')
    expect(addDays(day('2025-02-28'), 1)).toBe('2025-03-01')
    expect(addDays(day('2024-02-29'), 365)).toBe('2025-02-28')
    expect(addDays(day('2026-01-01'), -1)).toBe('2025-12-31')
  })

  it('gives weekday numbers with Sunday as zero', () => {
    expect(weekday(day('2026-12-20'))).toBe(0)
    expect(weekday(day('2026-12-21'))).toBe(1)
    expect(weekday(day('2026-12-22'))).toBe(2)
    expect(weekday(day('2026-12-26'))).toBe(6)
  })

  it('formats days relative to today and adds other years', () => {
    const today = day('2026-12-22')
    expect(formatDay(day('2026-12-22'), today)).toBe('Today')
    expect(formatDay(day('2026-12-21'), today)).toBe('Yesterday')
    expect(formatDay(day('2026-12-12'), today)).toBe('Sat 12 Dec')
    expect(formatDay(day('2025-12-12'), today)).toBe('Fri 12 Dec 2025')
    expect(formatDay(day('2025-12-31'), day('2026-01-01'))).toBe('Yesterday')
  })

  it('formats minutes compactly', () => {
    expect(formatMinutes(0)).toBe('0m')
    expect(formatMinutes(45)).toBe('45m')
    expect(formatMinutes(120)).toBe('2h')
    expect(formatMinutes(90)).toBe('1h 30m')
    expect(formatMinutes(1500)).toBe('25h')
  })

  it('reads an amount of play from a field', () => {
    expect(parseAmount('')).toBe(0)
    expect(parseAmount('  ')).toBe(0)
    expect(parseAmount('0')).toBe(0)
    expect(parseAmount('200')).toBe(12000)
    expect(parseAmount('200h')).toBe(12000)
    expect(parseAmount('1.5h')).toBe(90)
    expect(parseAmount('12h 30m')).toBe(750)
    expect(parseAmount('12h 30')).toBe(750)
    expect(parseAmount('45m')).toBe(45)
    expect(parseAmount('1,200')).toBe(72000)
    expect(parseAmount('2 hours')).toBe(120)
    expect(parseAmount('30 minutes')).toBe(30)
    expect(parseAmount('abc')).toBeNull()
    expect(parseAmount('12x')).toBeNull()
    expect(parseAmount('100001h')).toBeNull()
    expect(parseAmount('100000h')).toBe(6000000)
  })
})
