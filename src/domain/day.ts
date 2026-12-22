import type { Day } from './types'

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function pad(value: number, length: number): string {
  return String(value).padStart(length, '0')
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
    return leap ? 29 : 28
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30
  return 31
}

function yearOf(day: Day): number {
  return Number(day.slice(0, 4))
}

function monthOf(day: Day): number {
  return Number(day.slice(5, 7))
}

export function toDay(date: Date): Day {
  const text = `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1, 2)}-${pad(date.getDate(), 2)}`
  return text as Day
}

export function parseDay(text: string): Day | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12) return null
  if (day < 1 || day > daysInMonth(year, month)) return null
  return text as Day
}

export function addDays(day: Day, n: number): Day {
  const year = yearOf(day)
  const month = monthOf(day)
  const date = Number(day.slice(8, 10))
  const utc = new Date(0)
  utc.setUTCFullYear(year, month - 1, date + n)
  utc.setUTCHours(0, 0, 0, 0)
  const text = `${pad(utc.getUTCFullYear(), 4)}-${pad(utc.getUTCMonth() + 1, 2)}-${pad(utc.getUTCDate(), 2)}`
  return text as Day
}

export function weekday(day: Day): number {
  const utc = new Date(0)
  utc.setUTCFullYear(yearOf(day), monthOf(day) - 1, Number(day.slice(8, 10)))
  utc.setUTCHours(0, 0, 0, 0)
  return utc.getUTCDay()
}

export function formatDay(day: Day, today: Day): string {
  if (day === today) return 'Today'
  if (day === addDays(today, -1)) return 'Yesterday'
  const weekdayLabel = WEEKDAYS[weekday(day)] ?? ''
  const monthLabel = MONTHS[monthOf(day) - 1] ?? ''
  const date = Number(day.slice(8, 10))
  const base = `${weekdayLabel} ${date} ${monthLabel}`
  return yearOf(day) === yearOf(today) ? base : `${base} ${yearOf(day)}`
}

export function formatMinutes(min: number): string {
  const hours = Math.floor(min / 60)
  const minutes = min % 60
  if (hours === 0) return `${minutes}m`
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}
