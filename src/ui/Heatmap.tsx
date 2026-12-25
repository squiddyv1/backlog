import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode, SyntheticEvent } from 'react'
import { LEVELS, activity, sessionsOn, streaks, yearsPlayed } from '../domain/activity'
import type { Cell, Range } from '../domain/activity'
import { addDays, formatDay, formatMinutes, parseDay } from '../domain/day'
import type { Day, Game, GameId, Library, Session } from '../domain/types'
import { dispatch } from '../store'
import { isChangingPage, play } from '../motion'
import { yearHref } from '../route'
import { CountUp } from './CountUp'
import { HeatmapGrid } from './HeatmapGrid'
import { useToast } from './Toast'

interface HeatmapProps {
  library: Library
  today: Day
  /** Shows only this game, on its own page. */
  gameId?: GameId
  /** Someone else's year, so there is nothing to log or remove. */
  readOnly?: boolean
  onLogToDay?: (day: Day) => void
  onTrySample?: () => void
  /** Saves the home scroll before opening the year review. */
  onYearClick?: () => void
}

interface HeatmapStyle extends CSSProperties {
  '--weeks': number
  minWidth: string
}

interface CellInfo {
  cell: Cell
}

const STEPS = new Map([['ArrowLeft', -7], ['ArrowRight', 7], ['ArrowUp', -1], ['ArrowDown', 1]])

const WEEKDAY_LABELS = [
  { index: 1, label: 'Mon' },
  { index: 3, label: 'Wed' },
  { index: 5, label: 'Fri' },
]

export function Heatmap({ library, today, gameId, readOnly, onLogToDay, onTrySample, onYearClick }: HeatmapProps) {
  const toast = useToast()
  const [rangeKey, setRangeKey] = useState('trailing')
  const [gameFilter, setGameFilter] = useState<GameId | null>(gameId ?? null)
  const [selectedDay, setSelectedDay] = useState<Day | null>(null)
  const [hoveredDay, setHoveredDay] = useState<Day | null>(null)
  const [activeDay, setActiveDay] = useState<Day | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const gridRef = useRef<HTMLDivElement>(null)

  const { games, sessions } = library
  const years = useMemo(() => yearsPlayed(library, today), [sessions, today])
  const effectiveRangeKey =
    rangeKey === 'trailing' || years.includes(Number(rangeKey)) ? rangeKey : 'trailing'
  const range: Range =
    effectiveRangeKey === 'trailing' ? { kind: 'trailing' } : { kind: 'year', year: Number(effectiveRangeKey) }
  const activeGameId =
    gameFilter && library.games.some((game) => game.id === gameFilter) ? gameFilter : null
  const sortedGames = useMemo(() => [...games].sort((a, b) => a.title.localeCompare(b.title)), [games])

  const data = useMemo(() => activity(library, range, today, activeGameId), [sessions, effectiveRangeKey, today, activeGameId])
  const streak = useMemo(() => streaks(library, today), [sessions, today])
  const empty = library.games.length === 0

  const cellMap = useMemo(() => {
    const map = new Map<Day, CellInfo>()
    for (const week of data.weeks) for (const cell of week) if (cell) map.set(cell.day, { cell })
    return map
  }, [data])

  let fallbackDay: Day | null = null
  for (let w = data.weeks.length - 1; w >= 0 && !fallbackDay; w -= 1) {
    const week = data.weeks[w]
    if (!week) continue
    for (let d = 6; d >= 0; d -= 1) {
      const cell = week[d]
      if (cell && !cell.future) {
        fallbackDay = cell.day
        break
      }
    }
  }
  const activeInfo = activeDay ? cellMap.get(activeDay) : undefined
  const safeActiveDay =
    activeInfo && !activeInfo.cell.future ? activeInfo.cell.day : (cellMap.has(today) ? today : fallbackDay)

  useLayoutEffect(() => {
    const element = scrollRef.current
    if (!element) return
    const cell = element.querySelector('.is-today')
    const right = cell instanceof HTMLElement ? cell.offsetLeft + cell.offsetWidth + 8 : element.scrollWidth
    element.scrollLeft = right - element.clientWidth
  }, [effectiveRangeKey, today, data.weeks.length])

  useEffect(() => {
    setSelectedDay(null)
    setHoveredDay(null)
    setActiveDay(null)
  }, [effectiveRangeKey])

  // The year draws itself from left to right once, and a day jumps when time is added to it.
  const drawn = useRef<{ view: string; cells: Map<Day, CellInfo> } | null>(null)
  useLayoutEffect(() => {
    const view = `${effectiveRangeKey} ${activeGameId} ${today}`
    const old = drawn.current
    drawn.current = { view, cells: cellMap }
    if (!gridRef.current) return
    if (old?.view !== view) {
      if (!isChangingPage()) play(gridRef.current, [{ clipPath: 'inset(-6px 100% -6px -6px)' }, { clipPath: 'inset(-6px)' }], 700)
      return
    }
    for (const [day, { cell }] of cellMap) {
      if (cell.minutes <= (old.cells.get(day)?.cell.minutes ?? 0)) continue
      const square = gridRef.current.querySelector(`[data-day="${day}"]`)
      if (square) play(square, [{ transform: 'none' }, { transform: 'scale(1.9)', offset: 0.35 }, { transform: 'none' }], 480)
    }
  }, [cellMap, effectiveRangeKey, activeGameId, today])

  useEffect(() => {
    if (!selectedDay) return
    function handleEscape(event: globalThis.KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented) return
      if (document.querySelector('dialog[open]')) return
      setSelectedDay(null)
    }
    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [selectedDay])

  function handleRangeChange(value: string) {
    setRangeKey(value)
  }

  function handleGameChange(value: string) {
    if (value === 'all') {
      setGameFilter(null)
      return
    }
    const game = library.games.find((item) => item.id === value)
    setGameFilter(game ? game.id : null)
  }

  function toggleSelected(day: Day) {
    setSelectedDay((current) => (current === day ? null : day))
  }

  function moveTo(day: Day) {
    const info = cellMap.get(day)
    if (!info || info.cell.future) return
    setActiveDay(day)
    const element = gridRef.current?.querySelector(`[data-day="${day}"]`)
    if (element instanceof HTMLElement) element.focus()
  }

  function dayOf(event: SyntheticEvent): Day | null {
    const cell = event.target instanceof Element ? event.target.closest('[data-day]') : null
    const text = cell?.getAttribute('data-day')
    return text ? parseDay(text) : null
  }

  function handleGridKeyDown(event: ReactKeyboardEvent) {
    const day = dayOf(event)
    if (day === null) return
    const step = STEPS.get(event.key)
    if (step !== undefined) {
      event.preventDefault()
      moveTo(addDays(day, step))
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      toggleSelected(day)
    } else if (event.key === 'Escape' && selectedDay) {
      event.preventDefault()
      setSelectedDay(null)
    }
  }

  function handleGridClick(event: SyntheticEvent) {
    const day = dayOf(event)
    if (day === null || cellMap.get(day)?.cell.future !== false) return
    moveTo(day)
    toggleSelected(day)
  }

  function handleGridFocus(event: SyntheticEvent) {
    const day = dayOf(event)
    if (day === null) return
    setHoveredDay(day)
    if (cellMap.get(day)?.cell.future === false) setActiveDay(day)
  }

  function removeSession(session: Session, game: Game) {
    const undo = dispatch({ type: 'removeSession', id: session.id })
    toast.show({
      message: `Removed ${formatMinutes(session.minutes)} of ${game.title}.`,
      action: { label: 'Undo', run: undo },
    })
  }

  let totalText: ReactNode
  let lineText: string
  if (empty) {
    totalText = 'No games yet'
    lineText = readOnly ? '' : 'Type one above and press Enter.'
  } else {
    const span = effectiveRangeKey === 'trailing' ? 'in the last year' : `in ${effectiveRangeKey}`
    totalText = data.totalMinutes === 0 ? `Nothing played ${span}` : <><CountUp key={`${effectiveRangeKey} ${activeGameId}`} value={data.totalMinutes} format={formatMinutes} /> {span}</>
    if (hoveredDay && cellMap.has(hoveredDay)) {
      const info = cellMap.get(hoveredDay)
      if (!info) {
        lineText = formatDay(hoveredDay, today)
      } else if (info.cell.minutes <= 0) {
        lineText = `${formatDay(hoveredDay, today)}. Nothing logged.`
      } else {
        const titles: string[] = []
        for (const item of sessionsOn(library, hoveredDay, activeGameId)) {
          if (!titles.includes(item.game.title)) titles.push(item.game.title)
        }
        const detail = titles.length > 0 ? `${formatMinutes(info.cell.minutes)}. ${titles.join(', ')}.` : `${formatMinutes(info.cell.minutes)}.`
        lineText = `${formatDay(hoveredDay, today)}. ${detail}`
      }
    } else {
      const dayWord = data.daysPlayed === 1 ? 'day' : 'days'
      lineText = data.totalMinutes === 0 ? 'Logged time shows up here.' : `${data.daysPlayed} ${dayWord} played.${gameId ? '' : ` ${streak.current} day streak, best ${streak.longest}.`}`
    }
  }

  const innerStyle: HeatmapStyle = {
    '--weeks': data.weeks.length,
    minWidth: `${40 + 4 + data.weeks.length * 13 + Math.max(0, data.weeks.length - 1) * 3}px`,
  }

  const selectedInfo = selectedDay ? cellMap.get(selectedDay) : undefined
  const selectedSessions = selectedDay ? sessionsOn(library, selectedDay, activeGameId) : []
  const linkYear = effectiveRangeKey === 'trailing' ? Number(today.slice(0, 4)) : Number(effectiveRangeKey)
  const showYearLink = onYearClick !== undefined && !gameId && !readOnly && !empty

  return (
    <section className="activity" aria-label="Activity">
      <div className="activity-head">
        <div>
          <h2 className="activity-total">{totalText}</h2>
          <p className="activity-line">{lineText}</p>
        </div>
        {empty && !readOnly && (
          <button type="button" className="button" onClick={onTrySample}>
            Look around with sample data
          </button>
        )}
        <div className="activity-filters">
          <label>
            <span className="visually-hidden">Range</span>
            <select className="select" value={effectiveRangeKey} onChange={(event) => handleRangeChange(event.target.value)}>
              <option value="trailing">Last 12 months</option>
              {years.map((year) => (
                <option key={year} value={String(year)}>
                  {year}
                </option>
              ))}
            </select>
          </label>
          {!gameId && (
            <label>
              <span className="visually-hidden">Game</span>
              <select className="select" value={activeGameId ?? 'all'} onChange={(event) => handleGameChange(event.target.value)}>
                <option value="all">All games</option>
                {sortedGames.map((game) => (
                  <option key={game.id} value={game.id}>
                    {game.title}
                  </option>
                ))}
              </select>
            </label>
          )}
          {showYearLink && (
            <a className="button" href={yearHref(linkYear)} onClick={onYearClick}>
              Your {linkYear}
            </a>
          )}
        </div>
      </div>
      <div className="heatmap-scroll" ref={scrollRef}>
        <div
          className="heatmap-inner"
          style={innerStyle}
          onClick={handleGridClick}
          onKeyDown={handleGridKeyDown}
          onMouseOver={(event) => setHoveredDay(dayOf(event))}
          onMouseLeave={() => setHoveredDay(null)}
          onFocus={handleGridFocus}
          onBlur={() => setHoveredDay(null)}
        >
          <div className="heatmap-months" aria-hidden="true">
            {data.months.map((month) => (
              <span
                key={`${month.label}-${month.week}`}
                className="heatmap-month"
                style={{ gridColumn: month.week + 1 }}
              >
                {month.label}
              </span>
            ))}
          </div>
          <div className="heatmap-weekdays" aria-hidden="true">
            {WEEKDAY_LABELS.map((item) => (
              <span key={item.label} style={{ gridRow: item.index + 1 }}>
                {item.label}
              </span>
            ))}
          </div>
          <HeatmapGrid weeks={data.weeks} today={today} selectedDay={selectedDay} tabDay={safeActiveDay} gridRef={gridRef} />
        </div>
      </div>
      <div className="legend" aria-label="Activity levels">
        <span>Less</span>
        {LEVELS.map((level) => (
          <span
            key={level.level}
            className={`cell level-${level.level}`}
            role="img"
            aria-label={level.label}
            title={level.label}
          />
        ))}
        <span>More</span>
      </div>
      {selectedDay && selectedInfo && (
        <div
          className="day"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              setSelectedDay(null)
            }
          }}
        >
          <div className="day-head">
            <h3>{formatDay(selectedDay, today)}</h3>
            <div className="day-actions">
              {onLogToDay && (
                <button type="button" className="button" onClick={() => onLogToDay(selectedDay)}>
                  Log to this day
                </button>
              )}
              <button type="button" className="button plain" onClick={() => setSelectedDay(null)}>
                Close
              </button>
            </div>
          </div>
          {selectedSessions.length === 0 ? (
            <p>Nothing logged on this day.</p>
          ) : (
            <ul className="sessions">
              {selectedSessions.map(({ session, game }) => (
                <li key={session.id}>
                  <span className="session-name">{game.title}</span>
                  <span className="session-time">{formatMinutes(session.minutes)}</span>
                  {!readOnly && (
                    <button type="button" className="button plain" onClick={() => removeSession(session, game)}>
                      Remove
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
