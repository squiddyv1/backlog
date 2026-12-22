import { useEffect, useState } from 'react'

export interface Names {
  /** The one that is the same game as what was typed, or null. */
  match: string | null
  names: string[]
}

const NONE: Names = { match: null, names: [] }
const PAUSE_MS = 250
const SHORTEST = 3
const MOST = 5
const FROM_STEAM = 3

const answers = new Map<string, Names>()

async function askNames(source: 'steam' | 'wikipedia', typed: string, signal: AbortSignal): Promise<Names> {
  const response = await fetch(`api/names/${source}?title=${encodeURIComponent(typed)}`, { signal })
  if (!response.ok) throw new Error(`Name lookup answered ${response.status}`)
  const body: unknown = await response.json()
  if (typeof body !== 'object' || body === null || !('names' in body) || !Array.isArray(body.names)) {
    throw new Error('Name lookup gave an unexpected answer')
  }
  return {
    match: 'match' in body && typeof body.match === 'string' ? body.match : null,
    names: body.names.filter((name) => typeof name === 'string'),
  }
}

function shortList(match: string | null, names: string[]): Names {
  const byKey = new Map([...(match === null ? [] : [match]), ...names].map((name) => [name.toLowerCase(), name]))
  return { match, names: [...byKey.values()].slice(0, MOST) }
}

/** Real game names for what is being typed. Steam answers first. Wikipedia is asked only when Steam isn't sure. */
export function useNames(typed: string): Names {
  const [found, setFound] = useState<{ typed: string; answer: Names } | null>(null)
  const wanted = typed.length >= SHORTEST ? typed.toLowerCase() : ''

  useEffect(() => {
    if (wanted === '' || answers.has(wanted)) return
    const abort = new AbortController()
    async function look() {
      const steam = await askNames('steam', wanted, abort.signal).catch(() => null)
      if (abort.signal.aborted) return
      let answer = shortList(steam?.match ?? null, steam?.names ?? [])
      setFound({ typed: wanted, answer })
      let complete = steam !== null
      if (answer.match === null) {
        const wikipedia = await askNames('wikipedia', wanted, abort.signal).catch(() => null)
        if (abort.signal.aborted) return
        complete &&= wikipedia !== null
        if (wikipedia !== null) {
          answer = shortList(wikipedia.match, [...answer.names.slice(0, FROM_STEAM), ...wikipedia.names])
          // "stardew" fits one game, so that is the game.
          if (complete && answer.names.length === 1) answer = { match: answer.names[0] ?? null, names: answer.names }
          setFound({ typed: wanted, answer })
        }
      }
      if (complete) answers.set(wanted, answer)
    }
    const timer = window.setTimeout(look, PAUSE_MS)
    return () => {
      window.clearTimeout(timer)
      abort.abort()
    }
  }, [wanted])

  if (wanted === '') return NONE
  const known = answers.get(wanted)
  if (known) return known
  if (found?.typed === wanted) return found.answer
  // The last names stay up while the next letters are looked up, but none counts as the same game.
  return found !== null && wanted.startsWith(found.typed) ? { match: null, names: found.answer.names } : NONE
}
