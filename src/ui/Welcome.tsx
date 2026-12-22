import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { register, signIn } from '../account'
import { findArt } from '../art'
import type { AuthProblem } from '../domain/account'
import type { Art } from '../domain/types'
import { enterSample } from '../store'
import { Backdrop } from './Backdrop'

type FormMode = 'create' | 'sign-in'
type FieldName = 'name' | 'password'

const ACCOUNT_KEY = 'backlog.has-account'
const WELCOME_TITLE = 'Hollow Knight'

function initialMode(): FormMode {
  try {
    return localStorage.getItem(ACCOUNT_KEY) !== null ? 'sign-in' : 'create'
  } catch {
    return 'create'
  }
}

function problemText(problem: AuthProblem): string {
  switch (problem.error) {
    case 'bad-name':
      return 'Use a name of 1 to 40 characters.'
    case 'bad-password':
      return 'Use at least 8 characters.'
    case 'name-taken':
      return 'That name is taken. Sign in, or pick another.'
    case 'wrong':
      return "That name and password don't match."
    case 'wait':
      return `Too many tries. Wait ${problem.seconds} seconds, then try again.`
    case 'unreachable':
      return "The app can't be reached. Try again in a moment."
  }
}

function problemField(problem: AuthProblem): FieldName | null {
  switch (problem.error) {
    case 'bad-name':
    case 'name-taken':
      return 'name'
    case 'bad-password':
    case 'wrong':
    case 'wait':
      return 'password'
    case 'unreachable':
      return null
  }
}

export function Welcome() {
  const [mode, setMode] = useState<FormMode>(initialMode)
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [shown, setShown] = useState(false)
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState<AuthProblem | null>(null)
  const [art, setArt] = useState<Art>({ kind: 'none' })
  const nameRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const abort = new AbortController()
    findArt(WELCOME_TITLE, abort.signal).then(
      ({ match }) => {
        if (abort.signal.aborted || match === null) return
        setArt({ kind: 'image', url: match.url, wide: match.wide, foundFor: WELCOME_TITLE })
      },
      () => {},
    )
    return () => abort.abort()
  }, [])

  useEffect(() => {
    if (problem === null) return
    const field = problemField(problem)
    if (field === 'name') nameRef.current?.focus()
    else if (field === 'password') passwordRef.current?.focus()
  }, [problem])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    setPending(true)
    setProblem(null)
    const result = mode === 'create' ? await register(name, password) : await signIn(name, password)
    setPending(false)
    if (result !== null) {
      setProblem(result)
      return
    }
    try {
      localStorage.setItem(ACCOUNT_KEY, '1')
    } catch {
      // The account is signed in either way.
    }
  }

  function switchMode() {
    setMode((current) => (current === 'create' ? 'sign-in' : 'create'))
    setProblem(null)
  }

  function startSample() {
    enterSample()
    window.location.hash = '#sample'
  }

  const field = problem === null ? null : problemField(problem)
  const text = problem === null ? null : problemText(problem)
  const nameProblem = field === 'name' ? text : null
  const passwordProblem = field === 'password' ? text : null
  const formProblem = problem?.error === 'unreachable' ? text : null
  const passwordDescribedBy = [
    mode === 'create' ? 'welcome-password-hint' : null,
    passwordProblem !== null ? 'welcome-password-problem' : null,
  ]
    .filter((value) => value !== null)
    .join(' ')

  return (
    <div className="home">
      <Backdrop art={art} />
      <div className="app">
        <header className="top">
          <span className="wordmark">Backlog</span>
        </header>
        <main className="log welcome">
          <h1 className="log-title">{mode === 'create' ? 'Create your account' : 'Sign in'}</h1>
          <form className="welcome-form" onSubmit={submit} noValidate>
            <div className="field">
              <label htmlFor="welcome-name">Name</label>
              <div className="log-field">
                <input
                  id="welcome-name"
                  ref={nameRef}
                  className="log-input"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={nameProblem !== null ? true : undefined}
                  aria-describedby={nameProblem !== null ? 'welcome-name-problem' : undefined}
                />
              </div>
              {nameProblem !== null && (
                <p className="field-problem" id="welcome-name-problem">
                  {nameProblem}
                </p>
              )}
            </div>
            <div className="field">
              <label htmlFor="welcome-password">Password</label>
              <div className="log-field">
                <input
                  id="welcome-password"
                  ref={passwordRef}
                  className="log-input"
                  type={shown ? 'text' : 'password'}
                  autoComplete={mode === 'create' ? 'new-password' : 'current-password'}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  aria-invalid={passwordProblem !== null ? true : undefined}
                  aria-describedby={passwordDescribedBy === '' ? undefined : passwordDescribedBy}
                />
                <button type="button" className="button plain" onClick={() => setShown((value) => !value)}>
                  {shown ? 'Hide' : 'Show'}
                </button>
              </div>
              {mode === 'create' && (
                <p className="field-hint" id="welcome-password-hint">
                  At least 8 characters.
                </p>
              )}
              {passwordProblem !== null && (
                <p className="field-problem" id="welcome-password-problem">
                  {passwordProblem}
                </p>
              )}
            </div>
            <div className="welcome-submit-wrap">
              <button type="submit" className="button primary welcome-submit" disabled={pending}>
                {mode === 'create' ? 'Create account' : 'Sign in'}
              </button>
              {formProblem !== null && (
                <p className="form-problem" role="alert">
                  {formProblem}
                </p>
              )}
            </div>
            <p className="welcome-switch">
              {mode === 'create' ? 'Already have an account?' : 'New here?'}
              <button type="button" className="button plain" onClick={switchMode}>
                {mode === 'create' ? 'Sign in' : 'Create an account'}
              </button>
            </p>
            <button type="button" className="button plain welcome-sample" onClick={startSample}>
              Look around with sample data
            </button>
          </form>
        </main>
      </div>
    </div>
  )
}
