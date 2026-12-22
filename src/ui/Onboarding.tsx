import { useEffect, useRef, useState } from 'react'
import { finishOnboarding } from '../account'
import { useHomeArt } from '../art'
import type { Library } from '../domain/types'
import { oldSummary } from './oldSummary'
import { declineOldLibrary, readOldLibrary, takeOldLibrary, useLibrary } from '../store'
import { Backdrop } from './Backdrop'
import { GamePicker } from './GamePicker'

type Step = 'bring' | 'playing' | 'next'

export function Onboarding() {
  const library = useLibrary()
  const [old] = useState<Library | null>(() => readOldLibrary())
  const [step, setStep] = useState<Step>(() => (old !== null ? 'bring' : 'playing'))
  const art = useHomeArt(step === 'bring' && old !== null ? old : library, true)
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    heading.current?.focus()
  }, [step])

  function bringIn() {
    takeOldLibrary()
    finishOnboarding()
  }

  function startEmpty() {
    declineOldLibrary()
    setStep('playing')
  }

  const playingCount = library.games.filter((game) => game.status === 'playing').length

  let title = 'What do you want to play next?'
  if (step === 'bring') title = 'Bring your games along?'
  else if (step === 'playing') title = 'What are you playing now?'

  return (
    <div className="home">
      <Backdrop art={art} />
      <div className="app">
        <header className="top">
          <span className="wordmark">Backlog</span>
        </header>
        <main className="log onboarding">
          {step !== 'bring' && <p className="step-count">{step === 'playing' ? '1 of 2' : '2 of 2'}</p>}
          <h1 className="log-title" tabIndex={-1} ref={heading}>
            {title}
          </h1>
          {step === 'bring' && old !== null && (
            <>
              <p className="onboarding-copy">{oldSummary(old)}</p>
              <div className="onboarding-actions">
                <button type="button" className="button primary" onClick={bringIn}>
                  Bring them in
                </button>
                <button type="button" className="button" onClick={startEmpty}>
                  Start empty
                </button>
              </div>
              <p className="onboarding-note">
                If you start empty, they stay in this browser for someone else to bring in.
              </p>
            </>
          )}
          {step === 'playing' && (
            <>
              <GamePicker library={library} status="playing" label="Add a game you're playing" />
              <div className="onboarding-actions">
                <button type="button" className="button primary" onClick={() => setStep('next')}>
                  {playingCount === 0 ? 'Skip' : 'Next'}
                </button>
              </div>
              <p className="onboarding-note">
                Others who use this app can see what you play. You can turn this off in the menu.
              </p>
            </>
          )}
          {step === 'next' && (
            <>
              <GamePicker library={library} status="next" label="Add a game you want to play next" />
              <div className="onboarding-actions">
                <button type="button" className="button primary" onClick={finishOnboarding}>
                  Finish
                </button>
                <button type="button" className="button" onClick={() => setStep('playing')}>
                  Back
                </button>
              </div>
              <p className="onboarding-note">
                Others who use this app can see what you play. You can turn this off in the menu.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  )
}
