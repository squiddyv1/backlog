import { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import { yearsPlayed } from '../domain/activity'
import { MONTHS, MONTH_NAMES, WEEKDAYS, WEEKDAY_NAMES, formatMinutes, weekday } from '../domain/day'
import { reviewOf } from '../domain/year'
import type { YearReview } from '../domain/year'
import type { Art, Day, Game, Library } from '../domain/types'
import { isChangingPage, play } from '../motion'
import { gameHref, homeHref, yearHref } from '../route'
import { Backdrop } from './Backdrop'
import { prepareBackdrop } from './Picture'
import { RowArt } from './RowArt'
import { Thumb } from './Thumb'

interface YearPageProps {
  year: number
  library: Library
  today: Day
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many
}

function plainDay(day: Day): string {
  const month = MONTHS[Number(day.slice(5, 7)) - 1] ?? ''
  return `${Number(day.slice(8, 10))} ${month}`
}

function weekdayDay(day: Day): string {
  return `${WEEKDAYS[weekday(day)] ?? ''} ${plainDay(day)}`
}

function backdropFor(games: YearReview['games']): Art {
  for (const entry of games) {
    if (entry.game.art.kind === 'image') return entry.game.art
  }
  return { kind: 'none' }
}

function thumbArt(game: Game): { url: string; wide: boolean } | null {
  return game.art.kind === 'image' ? { url: game.art.url, wide: game.art.wide } : null
}

function summaryOf(review: YearReview, isCurrent: boolean): string {
  const days = `${review.daysPlayed} ${plural(review.daysPlayed, 'day', 'days')}`
  const games = `${review.gamesPlayed} ${plural(review.gamesPlayed, 'game', 'games')}`
  return `${formatMinutes(review.minutes)} over ${days}${isCurrent ? ' so far' : ''}, in ${games}.`
}

function compareText(review: YearReview, year: number, isCurrent: boolean, today: Day): string | null {
  if (review.minutes <= 0 || review.yearBefore <= 0) return null
  if (isCurrent && today.slice(5, 7) !== '12') return null
  const difference = review.minutes - review.yearBefore
  if (difference > 0) return `${formatMinutes(difference)} more than in ${year - 1}.`
  if (difference < 0) return `${formatMinutes(-difference)} less than in ${year - 1}.`
  return `The same as in ${year - 1}.`
}

function streakText(streak: NonNullable<YearReview['streak']>): string {
  const days = `${streak.days} ${plural(streak.days, 'day', 'days')}`
  if (streak.from === streak.to) return `${days}, ${plainDay(streak.from)}`
  return `${days}, ${plainDay(streak.from)} to ${plainDay(streak.to)}`
}

export function YearPage({ year, library, today }: YearPageProps) {
  const review = useMemo(() => reviewOf(library, year), [library, year])
  const currentYear = Number(today.slice(0, 4))
  const isCurrent = year === currentYear
  const empty = review.minutes === 0
  const heading = useRef<HTMLHeadingElement>(null)
  const root = useRef<HTMLElement>(null)
  const animated = useRef<number | null>(null)

  const years = useMemo(() => {
    const listed = yearsPlayed(library, today)
    return listed.includes(year) ? listed : [...listed, year].sort((a, b) => b - a)
  }, [library.sessions, today, year])

  useLayoutEffect(() => {
    window.scrollTo(0, 0)
    heading.current?.focus({ preventScroll: true })
  }, [year])

  useEffect(() => {
    document.title = `Your ${year} - Backlog`
    return () => {
      document.title = 'Backlog'
    }
  }, [year])

  useLayoutEffect(() => {
    if (animated.current === year) return
    animated.current = year
    if (isChangingPage()) return
    const element = root.current
    if (!element) return
    const rows = [...element.querySelectorAll<HTMLElement>('.year-row')]
    rows.forEach((row, index) => {
      play(row, [{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], 320, Math.min(index, 5) * 30)
    })
    const bars = [...element.querySelectorAll<HTMLElement>('.year-month-bar')]
    bars.forEach((bar, index) => {
      play(bar, [{ transform: 'scaleY(0)' }, { transform: 'scaleY(1)' }], 480, index * 20)
    })
  }, [year])

  function changeYear(value: string) {
    const next = Number(value)
    if (next === year) return
    window.location.hash = yearHref(next)
  }

  const top = review.games.slice(0, 5)
  const more = review.games.length - top.length
  const art = backdropFor(review.games)
  const compare = compareText(review, year, isCurrent, today)
  const monthMax = review.busiestMonth === null ? 0 : review.months[review.busiestMonth] ?? 0
  const monthName = review.busiestMonth === null ? '' : MONTH_NAMES[review.busiestMonth] ?? ''
  const emptyText = `Nothing logged in ${year}${year >= currentYear ? ' yet' : ''}.`

  return (
    <main className="game-page year-page" ref={root}>
      <Backdrop art={art} />
      <div className="app">
        <div className="top">
          <a className="button solid" href={homeHref()}>All games</a>
          <label className="year-picker">
            <span className="visually-hidden">Year</span>
            <select className="select" value={String(year)} onChange={(event) => changeYear(event.target.value)}>
              {years.map((item) => (
                <option key={item} value={String(item)}>{item}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="hero">
          <h1 tabIndex={-1} ref={heading}>Your {year}</h1>
          {empty ? (
            <p className="year-empty">{emptyText}</p>
          ) : (
            <>
              <p>{summaryOf(review, isCurrent)}</p>
              {compare !== null && <p className="year-compare">{compare}</p>}
            </>
          )}
        </div>

        {!empty && (
          <>
            <section className="year-section" aria-labelledby="year-most-title">
              <h2 id="year-most-title" className="year-heading">Most played</h2>
              <ol className="year-list">
                {top.map(({ game, minutes, days }, index) => {
                  const image = game.art.kind === 'image' ? game.art : null
                  return (
                    <li
                      key={game.id}
                      className={`year-row${index === 0 ? ' year-row-top' : ''}${image !== null ? ' has-art' : ''}`}
                    >
                      {image !== null && <RowArt art={image} />}
                      <span className="year-rank">{index + 1}</span>
                      <div className="year-row-main">
                        <a
                          className="year-row-title"
                          href={gameHref(game.id)}
                          onPointerEnter={() => void prepareBackdrop(game.art)}
                          onPointerDown={() => void prepareBackdrop(game.art)}
                          onFocus={() => void prepareBackdrop(game.art)}
                        >
                          {game.title}
                        </a>
                        <p className="year-row-days">on {days} {plural(days, 'day', 'days')}</p>
                      </div>
                      <span className="year-row-time">{formatMinutes(minutes)}</span>
                    </li>
                  )
                })}
              </ol>
              {more > 0 && <p className="year-more">And {more} more {plural(more, 'game', 'games')}.</p>}
            </section>

            {review.busiestMonth !== null && (
              <section className="year-section" aria-labelledby="year-months-title">
                <h2 id="year-months-title" className="year-heading">Month by month</h2>
                <p className="year-month-finding">Busiest in {monthName}, with {formatMinutes(monthMax)}.</p>
                <ul className="year-months" aria-label="Time played by month">
                  {review.months.map((minutes, index) => (
                    <li key={index} className="year-month">
                      <span className="visually-hidden">
                        {MONTH_NAMES[index] ?? ''}, {minutes > 0 ? formatMinutes(minutes) : 'nothing logged'}
                      </span>
                      <span className="year-month-plot" aria-hidden="true">
                        {minutes > 0 && (
                          <span
                            className={`year-month-bar${index === review.busiestMonth ? ' year-month-bar-busiest' : ''}`}
                            style={{ height: `${(minutes / monthMax) * 100}%` }}
                          />
                        )}
                      </span>
                      <span className="year-month-label" aria-hidden="true">{MONTHS[index] ?? ''}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <section className="year-section" aria-labelledby="year-highlights-title">
              <h2 id="year-highlights-title" className="year-heading">Highlights</h2>
              <dl className="year-highlights">
                {review.streak !== null && (
                  <div className="year-highlight">
                    <dt>Longest streak</dt>
                    <dd>{streakText(review.streak)}</dd>
                  </div>
                )}
                {review.biggestDay !== null && (
                  <div className="year-highlight">
                    <dt>Biggest day</dt>
                    <dd>
                      {weekdayDay(review.biggestDay.day)}, {formatMinutes(review.biggestDay.minutes)}
                      {review.biggestDay.games.length > 0 && (
                        <span className="year-day-games">
                          {review.biggestDay.games.map((game) => game.title).join(', ')}
                        </span>
                      )}
                    </dd>
                  </div>
                )}
                {review.topWeekday !== null && (
                  <div className="year-highlight">
                    <dt>Favourite day</dt>
                    <dd>{WEEKDAY_NAMES[review.topWeekday] ?? ''}</dd>
                  </div>
                )}
              </dl>
            </section>
          </>
        )}

        {review.beaten.length > 0 && (
          <section className="year-section" aria-labelledby="year-beaten-title">
            <h2 id="year-beaten-title" className="year-heading">
              Beaten <span className="year-heading-count">{review.beaten.length}</span>
            </h2>
            <ul className="year-beaten">
              {review.beaten.map(({ game, day, minutes }) => (
                <li key={game.id} className="year-beaten-row">
                  <Thumb art={thumbArt(game)} />
                  <div className="year-beaten-main">
                    <a
                      className="year-beaten-title"
                      href={gameHref(game.id)}
                      onPointerEnter={() => void prepareBackdrop(game.art)}
                      onFocus={() => void prepareBackdrop(game.art)}
                    >
                      {game.title}
                    </a>
                    <p className="year-beaten-when">
                      {plainDay(day)}{minutes > 0 ? `, after ${formatMinutes(minutes)}` : ''}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </main>
  )
}
