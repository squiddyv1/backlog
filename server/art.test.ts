import { describe, expect, it } from 'vitest'
import { isSame } from './art'

describe('isSame', () => {
  it.each([
    ['Astro Bot', 'ASTRO BOT Rescue Mission', false],
    ['Breath of the Wild', 'The Legend of Zelda: Breath of the Wild', true],
    ['Grand Theft Auto VI', 'Grand Theft Auto VI: Ultimate Edition', true],
    ['Bloodborne', 'Bloodborne™', true],
  ])('%s and %s: %s', (wanted, found, expected) => {
    expect(isSame(wanted, found)).toBe(expected)
  })
})
