import { memo } from 'react'
import type { Ref } from 'react'
import type { Cell } from '../domain/activity'
import { formatDay, formatMinutes } from '../domain/day'
import type { Day } from '../domain/types'

interface HeatmapGridProps {
  weeks: (Cell | null)[][]
  today: Day
  selectedDay: Day | null
  /** The one cell that Tab stops at. */
  tabDay: Day | null
  gridRef: Ref<HTMLDivElement>
}

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6]

/** A year of days. Events are handled by the parent, so a square is redrawn only when its own day changes. */
export const HeatmapGrid = memo(function HeatmapGrid({ weeks, today, selectedDay, tabDay, gridRef }: HeatmapGridProps) {
  return (
    <div className="heatmap-grid" role="grid" aria-label="Activity by day" ref={gridRef}>
      {WEEKDAYS.map((dayIndex) => (
        <div key={dayIndex} role="row" className="heatmap-row">
          {weeks.map((week, weekIndex) => {
            const cell = week[dayIndex]
            return cell ? (
              <Square
                key={cell.day}
                day={cell.day}
                minutes={cell.minutes}
                level={cell.level}
                future={cell.future}
                today={today}
                selected={selectedDay === cell.day}
                tab={tabDay === cell.day}
                row={dayIndex + 1}
                column={weekIndex + 1}
              />
            ) : null
          })}
        </div>
      ))}
    </div>
  )
})

interface SquareProps extends Cell {
  today: Day
  selected: boolean
  tab: boolean
  row: number
  column: number
}

const Square = memo(function Square({ day, minutes, level, future, today, selected, tab, row, column }: SquareProps) {
  return (
    <div
      role="gridcell"
      data-day={day}
      aria-label={`${formatDay(day, today)}: ${minutes > 0 ? `${formatMinutes(minutes)} logged` : 'nothing logged'}`}
      aria-colindex={column}
      aria-rowindex={row}
      aria-selected={selected}
      aria-disabled={future ? true : undefined}
      tabIndex={tab ? 0 : -1}
      className={`cell level-${level}${day === today ? ' is-today' : ''}${future ? ' is-future' : ''}`}
      style={{ gridRow: row, gridColumn: column }}
    />
  )
})
