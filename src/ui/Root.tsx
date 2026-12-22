import { checkAccount, useAccount } from '../account'
import { useLibraryReady, useMode } from '../store'
import { App } from './App'
import { Onboarding } from './Onboarding'
import { Welcome } from './Welcome'

export function Root() {
  const mode = useMode()
  const account = useAccount()
  const ready = useLibraryReady()

  if (mode === 'sample') return <App />
  if (account.kind === 'unknown') return null
  if (account.kind === 'unreachable') {
    return (
      <div className="app">
        <header className="top">
          <span className="wordmark">Backlog</span>
        </header>
        <main className="log welcome">
          <h1 className="log-title">The app can't be reached.</h1>
          <button type="button" className="button primary" onClick={() => void checkAccount()}>
            Try again
          </button>
        </main>
      </div>
    )
  }
  if (account.kind === 'out') return <Welcome />
  if (!ready) return null
  if (!account.account.onboarded) return <Onboarding key={account.account.id} />
  return <App key={account.account.id} />
}
