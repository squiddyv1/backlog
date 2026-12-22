import { describe, expect, it } from 'vitest'
import { bestMatch, closeness, type ArtResult } from './sources'

const art = (name: string): ArtResult => ({ name, url: `https://example.com/${name}`, wide: true, source: 'Steam' })

describe('closeness', () => {
  it.each([
    ['Hades', 'Hades', 0],
    ['elden ring', 'ELDEN RING™', 0],
    ['Dark Souls 3', 'DARK SOULS™ III', 0],
    ["Baldurs Gate 3", "Baldur's Gate 3", 0],
    ['Witcher 3', 'The Witcher 3: Wild Hunt', 2],
    ['Skyrim', 'Skyrim Special Edition', 1],
    ['Skyrim', 'The Elder Scrolls V: Skyrim Special Edition', 3],
    ['Hades', 'Hades II', null],
    ['Pokémon Emerald', 'Pokémon Emerald Version', 1],
    ['Hades', "Hades' Star", null],
    ['Portal', 'Portal 2', null],
    ['Celeste', 'Hollow Knight', null],
  ] as const)('%s against %s is %s', (wanted, found, rank) => {
    expect(closeness(wanted, found)).toBe(rank)
  })
})

describe('bestMatch', () => {
  it('prefers the exact title over an earlier longer one', () => {
    expect(bestMatch('Hades', [art('Hades II'), art('Hades')])?.name).toBe('Hades')
  })

  it('gives nothing rather than another game', () => {
    expect(bestMatch('Hades', [art('Hades II')])).toBeNull()
  })
})
