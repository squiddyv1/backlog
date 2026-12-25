# Accounts

Several people use one copy of the app. Each has a name, a password and their own library. The server keeps them in a SQLite file. The browser keeps a copy of the signed-in person's library, so the app opens at once and logging works while the server can't be reached.

## Server

- `server/main.ts` serves `dist/` and the API with `node:http`. It runs with plain `node server/main.ts`. Settings come from the environment: `PORT` (4173), `HOST` (127.0.0.1), `BACKLOG_DATA` (`data/backlog.db`).
- `server/accounts.ts` holds the accounts, sign-ins and libraries on top of `node:sqlite`. It knows nothing about HTTP. It keeps each library it has read in memory, and uses that one for as long as the revision in the database is the same.
- `server/api.ts` maps requests to it. In development Vite mounts the same handler.
- `server/lookups.ts` answers for names, art and pictures. What the stores said is kept in `lookups/` next to the database, and that folder can be thrown away at any time.
- `server/files.ts` reads and compresses `dist/` once at the start, so a new build needs a restart.
- `server/reset-password.ts` sets a new password from the command line, because there is no email to send a link to.

| Request | Answer |
| --- | --- |
| `GET /api/session?since=<id>.<revision>` | 200 `{ account: Account or null, saved: Saved or null }`. `saved` is null when the browser has that revision already, and when nobody is signed in |
| `POST /api/register` `{ name, password }` | 201 `{ account }` and a cookie. 400 `bad-name` or `bad-password`. 409 `name-taken` |
| `POST /api/sign-in` `{ name, password }` | 200 `{ account }` and a cookie. 401 `wrong`. 429 `wait` with `seconds` |
| `POST /api/sign-out` | 204, and the sign-in is forgotten |
| `POST /api/onboarded` | 204 |
| `GET /api/library?since=<revision>` | 200 `Saved`, or 204 when that is the latest revision. `since` may be left out |
| `PATCH /api/library` `{ revision, change }` | As `PUT`, but with only the games and sessions that differ, and the timer when it does (`src/domain/change.ts`). A field that an older version of the app leaves out keeps its value |
| `PUT /api/library` `{ revision, library }` | 200 `{ revision }`. 409 with the current `Saved` when `revision` is not the latest. 400 `bad-library` |
| `GET /api/art`, `/api/length`, `/api/names/steam`, `/api/names/wikipedia`, `/api/picture` | Names, lengths and pictures from the stores, without a sign-in. See `docs/design.md` |

Problems are `{ "error": "…" }` as in `AuthProblem`. Library routes and `onboarded` answer 401 `signed-out` without a valid sign-in. Every answer under `/api` except the last row has `Cache-Control: no-store`.

- Names are trimmed, 1 to 40 characters, and unique ignoring case and Unicode form. Passwords are 8 to 200 characters.
- Passwords are stored as scrypt hashes with their own salt. A sign-in is a random 32-byte token in the cookie `backlog_session` (`HttpOnly; SameSite=Lax; Path=/; Max-Age=7776000`, and `Secure` when `X-Forwarded-Proto` is `https`). The database holds only the SHA-256 of the token. It lasts 90 days.
- An unknown name takes as long to refuse as a wrong password, and gives the same answer. After 5 wrong tries in a row, that name has to wait 30 seconds.
- A request that changes something must be `application/json`, and is refused with 403 when `Sec-Fetch-Site` is present and is not `same-origin`.
- The page itself asks for `api/session` from a script in `index.html`, so the answer is on its way before the app has loaded.
- `public/sw.js` keeps the app's files and pictures on the device, so it opens at once and offline. It never stores answers that hold someone's games. After an update, the first visit still shows the old version while the new one is fetched.
- Bodies over 5 MB get 413. Libraries go through `decode` from `src/domain/codec.ts` before they are stored.

## Saving

`src/store.ts` applies an action at once, then sends what changed with the revision it is based on. The copy in localStorage is written a moment later, or at once when the page closes. When another device saved first, the server answers 409 with its copy, and the browser puts its own changes on top of that and sends it again.

## First steps

1. The welcome page asks for a name and a password. It can switch between creating an account and signing in, and it links to the sample.
2. If this browser has games from before accounts, the first step offers to bring them in. Someone who signs in on another device with old games gets the same offer on the main page. A game both have stays one game.
3. `What are you playing now?`, then `What do you want to play next?`. Both use the same field, which suggests real names. Both can be skipped. The background is the art of the game added last.
