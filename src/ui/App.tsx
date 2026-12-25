import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { toDay } from '../domain/day'
import type { Day, Game } from '../domain/types'
import { activityHref, gameHref, useActivityRoute, useRouteGameId, useRouteYear } from '../route'
import { declineOldLibrary, enterSample, leaveSample, readOldLibrary, takeOldLibrary, useLibrary, useMode, useUnsent } from '../store'
import { useHomeArt } from '../art'
import { ActivityFeed, ActivityPerson } from './Activity'
import { Backdrop } from './Backdrop'
import { DataMenu } from './DataMenu'
import { Games } from './Games'
import { GamePage } from './GamePage'
import { Heatmap } from './Heatmap'
import { LogBar } from './LogBar'
import { oldSummary } from './oldSummary'
import type { LogBarHandle } from './LogBar'
import { prepareBackdrop } from './Picture'
import { TimerStrip } from './TimerStrip'
import { ToastProvider } from './Toast'
import { YearPage } from './YearPage'

const ART_WAIT_MS = 100

function useToday(): Day {
  const [today, setToday] = useState<Day>(() => toDay(new Date()))
  useEffect(() => {
    function refresh() {
      const next = toDay(new Date())
      setToday((current) => (current === next ? current : next))
    }
    function handleVisibility() {
      if (document.visibilityState === 'visible') refresh()
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 60_000)
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', refresh)
      window.clearInterval(timer)
    }
  }, [])
  return today
}

export function App() {
  const library = useLibrary()
  const mode = useMode()
  const unsent = useUnsent()
  // Someone who signs in on a second device skips the first steps, but may have games there too.
  const [old, setOld] = useState(readOldLibrary)
  const today = useToday()
  const logBar = useRef<LogBarHandle>(null)
  const homeScroll = useRef(0)
  const routeGameId = useRouteGameId()
  const routeYear = useRouteYear()
  const activityRoute = useActivityRoute()
  const activity = mode === 'sample' ? null : activityRoute
  const pageGame = library.games.find((game) => game.id === routeGameId) ?? null
  const onHome = pageGame === null && activity === null && routeYear === null
  const homeArt = useHomeArt(library, onHome)

  // The main page stays mounted behind a game page, an activity page or a year page, so its tab, draft and scroll survive.
  useLayoutEffect(() => {
    if (onHome) window.scrollTo(0, homeScroll.current)
  }, [onHome])

  const openGame = useCallback((game: Game) => {
    const open = () => {
      homeScroll.current = window.scrollY
      window.location.hash = gameHref(game.id)
    }
    // Art that is nearly there is worth a moment. Anything slower fades in on the page.
    void Promise.race([prepareBackdrop(game.art), new Promise((resolve) => window.setTimeout(resolve, ART_WAIT_MS))]).then(open)
  }, [])

  function saveHomeScroll() {
    if (onHome) homeScroll.current = window.scrollY
  }

  function startSample() {
    enterSample()
    window.location.hash = '#sample'
  }

  function startOwn() {
    leaveSample()
    window.history.replaceState(null, '', window.location.pathname + window.location.search)
  }

  return (
    <ToastProvider>
      <div className="home" hidden={!onHome}>
        <Backdrop art={homeArt} />
        <div className="app">
          {mode === 'sample' && (
            <div className="notice">
              <p>Sample data. Nothing you do here is saved.</p>
              <button type="button" className="button" onClick={startOwn}>
                Start my own
              </button>
            </div>
          )}
          {unsent && mode !== 'sample' && (
            <div className="notice" role="status">
              <p>Can't reach the server. Your changes are kept on this device and will be saved when it's back.</p>
            </div>
          )}
          {old && mode !== 'sample' && (
            <div className="notice">
              <p>{oldSummary(old)}</p>
              <button type="button" className="button" onClick={() => { takeOldLibrary(); setOld(null) }}>
                Bring them in
              </button>
              <button type="button" className="button plain" onClick={() => { declineOldLibrary(); setOld(null) }}>
                No thanks
              </button>
            </div>
          )}
          <header className="top">
            <span className="wordmark">Backlog</span>
            <div className="top-actions">
              {mode !== 'sample' && (
                <a className="button solid" href={activityHref()} onClick={saveHomeScroll}>
                  Activity
                </a>
              )}
              <DataMenu library={library} today={today} />
            </div>
          </header>
          <LogBar library={library} today={today} ref={logBar} onOpenGame={openGame} />
          <TimerStrip library={library} today={today} />
          <Heatmap
            library={library}
            today={today}
            onLogToDay={(day) => logBar.current?.startLine(` ${day}`)}
            onTrySample={startSample}
            onYearClick={saveHomeScroll}
          />
          <Games library={library} today={today} onOpenGame={openGame} />
        </div>
      </div>
      {pageGame && <GamePage key={pageGame.id} game={pageGame} library={library} today={today} />}
      {routeYear !== null && <YearPage year={routeYear} library={library} today={today} />}
      {activity !== null && activity.kind === 'feed' && <ActivityFeed today={today} />}
      {activity !== null && activity.kind === 'person' && (
        <ActivityPerson key={activity.id} id={activity.id} today={today} />
      )}
    </ToastProvider>
  )
}
