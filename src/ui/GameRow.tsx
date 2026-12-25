import { memo, useEffect, useState } from 'react'
import { recentDays } from '../domain/activity'
import { formatDay, formatMinutes } from '../domain/day'
import { totalMinutes } from '../domain/stats'
import type { GameStats } from '../domain/stats'
import type { Day, Game } from '../domain/types'
import { gameHref } from '../route'
import { prepareBackdrop } from './Picture'
import { ProgressMeter } from './ProgressMeter'
import { RowArt } from './RowArt'
import { useGameActions } from './useGameActions'

interface GameRowProps {
  game: Game
  /** Missing until something is logged. */
  stats: GameStats | undefined
  today: Day
  highlighted: boolean
  onOpen: (game: Game) => void
  onStartPlaying: (game: Game) => void
}

export const GameRow = memo(function GameRow({ game, stats, today, highlighted, onOpen, onStartPlaying }: GameRowProps) {
  const { setProgress, logMinutes, takeOffMinutes } = useGameActions(game, today)
  const [shownProgress, setShownProgress] = useState(game.progress)

  useEffect(() => {
    setShownProgress(game.progress)
  }, [game.progress, game.id])

  const note = [game.platform.trim(), game.note.trim()].filter((part) => part !== '').join(' · ')
  const recent = game.status === 'playing' ? recentDays(stats?.byDay ?? new Map(), today, 28) : []
  const total = totalMinutes(game, stats)
  const logged = stats?.minutes ?? 0
  const last = stats?.last
  const className = `game game-${game.status}${game.art.kind === 'image' ? ' has-art' : ''}${highlighted ? ' is-picked' : ''}`

  return (
    <li className={className} data-game-id={game.id} data-highlighted={highlighted ? 'true' : undefined}>
      {game.art.kind === 'image' && <RowArt art={game.art} />}
      <div className="game-main">
        <a
          className="game-title"
          href={gameHref(game.id)}
          onPointerEnter={() => void prepareBackdrop(game.art)}
          onPointerDown={() => void prepareBackdrop(game.art)}
          onFocus={() => void prepareBackdrop(game.art)}
          onClick={(event) => {
            if (event.metaKey || event.ctrlKey || event.shiftKey) return
            event.preventDefault()
            onOpen(game)
          }}
        >
          {game.title}
        </a>
        <p className="game-note">{note}</p>
      </div>
      {game.status === 'playing' && (
        <>
          <div className="strip">
            {recent.map((cell) => (
              <span
                key={cell.day}
                className={`cell level-${cell.level}`}
                title={`${formatDay(cell.day, today)}. ${cell.minutes > 0 ? formatMinutes(cell.minutes) : 'Nothing logged'}.`}
              />
            ))}
          </div>
          <div className="game-progress">
            <ProgressMeter
              value={game.progress}
              label={`${game.title} progress`}
              onCommit={setProgress}
              onDraftChange={setShownProgress}
            />
            <span className="game-percent">{shownProgress}%</span>
          </div>
          <div className="game-played">
            <strong>{formatMinutes(total)}</strong>
            <span>{last ? formatDay(last, today) : ''}</span>
          </div>
          <div className="game-actions">
            <button type="button" className="button plain" disabled={logged === 0} onClick={() => takeOffMinutes(30)}>
              −30m
            </button>
            <button type="button" className="button" onClick={() => logMinutes(30)}>
              +30m
            </button>
            <button type="button" className="button" onClick={() => logMinutes(60)}>
              +1h
            </button>
          </div>
        </>
      )}
      {game.status === 'next' && (
        <div className="game-actions">
          <button type="button" className="button" onClick={() => onStartPlaying(game)}>
            Start playing
          </button>
        </div>
      )}
      {(game.status === 'beaten' || game.status === 'shelved') && (
        <>
          <div className="game-progress">
            <span className="game-percent">{game.progress}%</span>
          </div>
          <div className="game-played">
            <strong>{formatMinutes(total)}</strong>
            <span>{last ? formatDay(last, today) : ''}</span>
          </div>
        </>
      )}
    </li>
  )
})
