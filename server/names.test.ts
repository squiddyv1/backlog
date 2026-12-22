import { describe, expect, it } from 'vitest'
import { fits, pickNames, type WikipediaPage } from './names'

const page = (title: string, description: string, alias: string | null = null): WikipediaPage => ({ title, description, alias })

describe('fits', () => {
  it.each([
    ['stardew', 'Stardew Valley', true],
    ['elder scr', 'The Elder Scrolls V: Skyrim', true],
    ['dark souls 3', 'DARK SOULS III', true],
    ['ff7', 'FF-7', true],
    ['portal', 'Aperture Constructor', false],
    ['stardew', 'Star Wars: The Old Republic', false],
  ])('%s and %s: %s', (typed, name, expected) => {
    expect(fits(typed, name)).toBe(expected)
  })
})

describe('pickNames', () => {
  it('knows a nickname', () => {
    const pages = [page('Botwood', 'Town in Canada'), page('The Legend of Zelda: Breath of the Wild', '2017 video game', 'BotW')]
    expect(pickNames('botw', pages)).toEqual({
      match: 'The Legend of Zelda: Breath of the Wild',
      names: ['The Legend of Zelda: Breath of the Wild'],
    })
  })

  it('ignores spaces and dashes in a nickname, and does not take a longer one', () => {
    const pages = [page('Final Fantasy VII Remake', '2020 video game', 'FF7 Remake'), page('Final Fantasy VII', '1997 video game', 'FF-7')]
    expect(pickNames('ff7', pages).match).toBe('Final Fantasy VII')
  })

  it('keeps only video games', () => {
    const pages = [
      page('Metroid', 'Video game series'),
      page('Metroid (video game)', '1986 video game'),
      page('Metroid Prime 4: Beyond', 'Upcoming video game'),
      page('Blood Bowl', '1986 board game'),
      page('Princess Zelda', 'Video game character'),
      page('Music of Red Dead Redemption 2', 'Music in the 2018 action-adventure game Red Dead Redemption 2'),
    ]
    expect(pickNames('metroid', pages)).toEqual({ match: 'Metroid', names: ['Metroid', 'Metroid Prime 4: Beyond'] })
  })

  it('is not sure about half a word', () => {
    expect(pickNames('mario odys', [page('Super Mario Odyssey', '2017 video game', 'Mario Odyssey')]).match).toBeNull()
  })
})
