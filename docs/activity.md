# Activity

People who share one copy of the app can see what the others play, like the friend activity on Steam. The page is `#activity`. One person's page is `#activity/<id>`.

## What is shown

- Per person and day: the games they played and for how long. The newest is first.
- When someone beats a game, and when they add games to their list.
- On a person's page: their heatmap, the total of the last year, and their own part of the feed.
- Never shown: `Where you left off`, passwords, and anything from the sample.

Sharing is on for a new account, and the first steps say so. `Hide my activity` in the menu turns it off, and `Share my activity` turns it on again. Someone who hides is missing from the list of people, from the feed, and has no page. They still see the others who share.

## Data

The feed is worked out from the libraries. Nothing extra is written down, so an undo also takes something out of the feed. `Game` has `beatenAt: number | null`, set when the status changes to `beaten` and cleared when it changes to anything else. Libraries without the field get `null`.

`src/domain/feed.ts`, pure:

```ts
export interface PlayedGame { title: string; minutes: number; art: { url: string; wide: boolean } | null }
export type FeedItem =
  | { kind: 'played'; personId: string; day: Day; at: number; games: PlayedGame[] }
  | { kind: 'beaten'; personId: string; at: number; game: PlayedGame }
  | { kind: 'added'; personId: string; at: number; games: PlayedGame[] }
export interface Person { id: string; name: string; weekMinutes: number; latest: PlayedGame | null }
export interface Activity { people: Person[]; items: FeedItem[] }
export function feedOf(personId: string, library: Library, today: Day): FeedItem[]
export function personOf(id: string, name: string, library: Library, today: Day): Person
export function publicLibrary(library: Library): Library
```

- `played` groups one day. Its games are sorted by minutes. `at` is the newest `loggedAt` of that day.
- `beaten` carries the total minutes of the game, with what was played before the first session. `added` groups games added within the same hour and leaves out games that were played on the day they were added. `minutes` is 0 there.
- Only the last 30 days count. `weekMinutes` covers today and the 6 days before. `latest` is the game of the newest session, with the minutes of that day.
- Items are sorted by day, then `at`, newest first. The server sends at most 60.
- `publicLibrary` empties every `note` and leaves out the timer.

## Requests

| Request | Answer |
| --- | --- |
| `GET /api/activity` | 200 `Activity` of everyone else who shares |
| `GET /api/people/<id>` | 200 `{ person: Person, items: FeedItem[], library: Library }`, where the library is public. 404 `not-found` for an unknown person or one who hides |
| `POST /api/sharing` `{ shared: boolean }` | 204 |

All need a sign-in, and answer 401 `signed-out` without one. `Account` has `shared: boolean`.
