import type { ReactNode } from 'react'
import { useActivity, usePerson } from '../activity'
import type { PersonActivity } from '../activity'
import { formatDay, formatDayInText, formatMinutes } from '../domain/day'
import { itemDay } from '../domain/feed'
import type { Activity, FeedItem, PlayedGame } from '../domain/feed'
import { recentlyPlayed } from '../domain/library'
import { statsOf } from '../domain/stats'
import type { Art, Day } from '../domain/types'
import { personHref } from '../route'
import { Backdrop } from './Backdrop'
import { Heatmap } from './Heatmap'
import { Thumb } from './Thumb'
import { useHeadingFocus } from './usePage'

function backdropArt(art: PlayedGame['art']): Art {
  return art === null ? { kind: 'none' } : { kind: 'image', url: art.url, wide: art.wide, foundFor: null }
}

function itemArt(item: FeedItem): PlayedGame['art'] {
  if (item.kind === 'beaten') return item.game.art
  return item.games.find((entry) => entry.art !== null)?.art ?? null
}

function itemsArt(items: FeedItem[]): Art {
  return backdropArt(items.map(itemArt).find((art) => art !== null) ?? null)
}

function groupByDay(items: FeedItem[]): { day: Day; items: FeedItem[] }[] {
  const groups: { day: Day; items: FeedItem[] }[] = []
  for (const item of items) {
    const day = itemDay(item)
    const last = groups[groups.length - 1]
    if (last !== undefined && last.day === day) last.items.push(item)
    else groups.push({ day, items: [item] })
  }
  return groups
}

function FeedRow({ item, name }: { item: FeedItem; name: string }) {
  const person = (
    <a className="feed-name" href={personHref(item.personId)}>
      {name}
    </a>
  )
  let sentence: ReactNode
  let detail: string | null = null

  if (item.kind === 'played') {
    if (item.games.length === 1) {
      const game = item.games[0]
      if (game === undefined) return null
      sentence = (
        <>
          {person} played {game.title} for {formatMinutes(game.minutes)}
        </>
      )
    } else {
      const total = item.games.reduce((sum, game) => sum + game.minutes, 0)
      sentence = (
        <>
          {person} played {item.games.length} games for {formatMinutes(total)}
        </>
      )
      detail = item.games.map((game) => `${game.title} ${formatMinutes(game.minutes)}`).join(', ')
    }
  } else if (item.kind === 'beaten') {
    sentence = (
      <>
        {person} beat {item.game.title}
        {item.game.minutes > 0 ? ` after ${formatMinutes(item.game.minutes)}` : ''}
      </>
    )
  } else if (item.games.length === 1) {
    const game = item.games[0]
    if (game === undefined) return null
    sentence = (
      <>
        {person} added {game.title}
      </>
    )
  } else {
    sentence = (
      <>
        {person} added {item.games.length} games
      </>
    )
    detail = item.games.map((game) => game.title).join(', ')
  }

  return (
    <li className="feed-item">
      <Thumb art={itemArt(item)} />
      <div className="feed-body">
        <p className="feed-sentence">{sentence}</p>
        {detail !== null && <p className="feed-detail">{detail}</p>}
      </div>
    </li>
  )
}

function FeedItems({ items, names, today }: { items: FeedItem[]; names: Map<string, string>; today: Day }) {
  return (
    <div className="feed-list">
      {groupByDay(items).map((group) => (
        <section key={group.day} className="feed-day">
          <h2 className="feed-day-title">{formatDay(group.day, today)}</h2>
          <ul className="feed-items">
            {group.items.map((item, index) => (
              <FeedRow key={`${group.day}-${index}`} item={item} name={names.get(item.personId) ?? 'Someone'} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

function BackHeader({ href, label }: { href: string; label: string }) {
  return (
    <header className="top">
      <a className="button solid" href={href}>
        {label}
      </a>
    </header>
  )
}

export function ActivityFeed({ today }: { today: Day }) {
  const result = useActivity()
  const heading = useHeadingFocus()
  const data: Activity | null = result.kind === 'ready' ? result.data : null
  const art = data === null ? { kind: 'none' as const } : itemsArt(data.items)

  return (
    <div className="home feed-page">
      <Backdrop art={art} />
      <div className="app">
        <BackHeader href="#" label="All games" />
        <main className="log feed" aria-busy={result.kind === 'loading' ? true : undefined}>
          <h1 className="log-title feed-title" tabIndex={-1} ref={heading}>
            Activity
          </h1>
          {result.kind === 'failed' && (
            <div className="feed-message">
              <p>The activity can't be loaded right now.</p>
              <button type="button" className="button" onClick={result.retry}>
                Try again
              </button>
            </div>
          )}
          {result.kind === 'ready' && data !== null && data.people.length === 0 && (
            <div className="feed-message">
              <p>Nobody else is here yet.</p>
              <p className="feed-muted">When someone else makes an account, you'll see what they play here.</p>
            </div>
          )}
          {result.kind === 'ready' && data !== null && data.people.length > 0 && (
            <>
              <ul className="feed-people">
                {data.people.map((person) => (
                  <li key={person.id}>
                    <a className="feed-person" href={personHref(person.id)}>
                      <span className="feed-person-name">{person.name}</span>
                      <span className="feed-person-week">
                        {person.weekMinutes > 0 ? `${formatMinutes(person.weekMinutes)} this week` : 'Nothing this week'}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
              {data.items.length === 0 ? (
                <p className="feed-muted">Nothing in the last 30 days.</p>
              ) : (
                <FeedItems
                  items={data.items}
                  names={new Map(data.people.map((person) => [person.id, person.name]))}
                  today={today}
                />
              )}
            </>
          )}
        </main>
      </div>
    </div>
  )
}

function PersonStatus({
  status,
  retry,
}: {
  status: 'loading' | 'failed' | 'missing'
  retry: () => void
}) {
  const heading = useHeadingFocus()
  return (
    <div className="home feed-page">
      <div className="app">
        <BackHeader href="#activity" label="Activity" />
        <main className="log feed">
          <h1 className="log-title feed-title" tabIndex={-1} ref={heading}>
            Activity
          </h1>
          {status === 'failed' && (
            <div className="feed-message">
              <p>The activity can't be loaded right now.</p>
              <button type="button" className="button" onClick={retry}>
                Try again
              </button>
            </div>
          )}
          {status === 'missing' && <p>This person doesn't share their activity.</p>}
        </main>
      </div>
    </div>
  )
}

function PersonPage({ data, today }: { data: PersonActivity; today: Day }) {
  const heading = useHeadingFocus()
  const { person, items, library } = data
  const art = backdropArt(person.latest?.art ?? null)
  const [latest] = recentlyPlayed(library)
  const last = latest && statsOf(library).byGame.get(latest.id)?.last

  return (
    <div className="home feed-page">
      <Backdrop art={art} />
      <div className="app">
        <BackHeader href="#activity" label="Activity" />
        <main className="log feed">
          <h1 className="log-title feed-title" tabIndex={-1} ref={heading}>
            {person.name}
          </h1>
          {last && <p className="feed-facts">Last played {latest.title}, {formatDayInText(last, today)}</p>}
          <Heatmap library={library} today={today} readOnly />
          <section className="feed-lately" aria-labelledby="lately-title">
            <h2 className="feed-lately-title" id="lately-title">
              Lately
            </h2>
            {items.length === 0 ? (
              <p className="feed-muted">Nothing in the last 30 days.</p>
            ) : (
              <FeedItems items={items} names={new Map([[person.id, person.name]])} today={today} />
            )}
          </section>
        </main>
      </div>
    </div>
  )
}

export function ActivityPerson({ id, today }: { id: string; today: Day }) {
  const result = usePerson(id)
  if (result.kind === 'ready') {
    if (result.data === null) return <PersonStatus status="missing" retry={result.retry} />
    return <PersonPage key={id} data={result.data} today={today} />
  }
  return <PersonStatus status={result.kind} retry={result.retry} />
}
