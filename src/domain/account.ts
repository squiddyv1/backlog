import type { Library } from './types.ts'

export interface Account {
  id: string
  name: string
  /** Whether the person has finished or skipped the first steps. */
  onboarded: boolean
  /** Whether others can see this person's activity. */
  shared: boolean
}

/** A library as the server has it. `revision` goes up by one with every save. */
export interface Saved {
  revision: number
  library: Library
}

export type AuthProblem =
  | { error: 'bad-name' }
  | { error: 'bad-password' }
  | { error: 'name-taken' }
  | { error: 'wrong' }
  | { error: 'wait'; seconds: number }
  | { error: 'unreachable' }

export const NAME_LENGTH = { min: 1, max: 40 }
export const PASSWORD_LENGTH = { min: 8, max: 200 }
