# Backlog design

Each person tracks what they play. The core loop is: open the page, type a line, press Enter. Everything else supports that loop or stays out of its way. Accounts, saving and the first steps are in `docs/accounts.md`. There is no analytics. The only outside requests are for game names, art and lengths. The server makes them, and they carry a game's title, or its Steam number, and nothing else. Only a picture link that someone pasted is loaded straight from its own address.

## Look

The app is dark and neutral, with game art behind the top of every page. Apart from the art, the only colour is time you have played. One warm ramp of four steps marks play in the heatmap and in the small strip beside each game, and nowhere else. Buttons, tabs, progress and focus are off-white on near-black. There is no light theme, because the art fades into the dark page.

- One family, `Schibsted Grotesk Variable`, with tabular digits. Weights 400, 500 and 600. Fixed sizes: 13, 14, 16, 20 and 28px.
- Structure comes from space, alignment and hairlines. No cards, panels inside panels, decorative drawings, icons as ornament, blur or hard shadows. The only gradients are the masks that fade art into the page. Only things that float (suggestions, menu, picture panel, toast) have a soft shadow.
- Corners are 8px on controls, 12px on things that float, 3px on cells.
- Sentence case. Inputs are 16px or larger. Controls are 44px tall, or have a 44px touch area.
- Works from 360px wide up to a 1080px column with no sideways page scroll.
- Controls answer within 200ms. Larger moves are listed under Motion. All of it is off under `prefers-reduced-motion`.
- Visible focus ring on every control. Text contrast at least 4.5:1.

## Motion

Motion shows where something came from or what just changed. Nothing loops, and nothing makes a person wait: clicks work during every animation.

- Backdrop art scrolls slower than the page. In the lists each game's art drifts behind its row like a view through a window. Both use CSS scroll timelines, with a small script (`useDrift`) for browsers without them.
- Changing page takes about a third of a second. The old text leaves, the art blends over, then the new text arrives. The game's title glides between its row and its page. Nothing else moves, and other entrance animations wait. This uses view transitions, and is skipped when the browser animates a swipe back itself.
- A game's large picture is fetched when the pointer or a finger reaches its title, so the page opens with it in place. A slower one fades in.
- When time is logged, that day jumps in the heatmap, the total counts up, and a row that moves slides to its new place.
- The heatmap draws itself from left to right when it first shows and when its range changes. Rows come in one after another after a tab change, and the line under the tabs slides.
- New art fades in over the old.

Helpers are in `src/motion.ts`. They animate `transform`, `translate`, `opacity` and `clip-path` only.

## Pictures

`/api/picture?shape=…&url=…` gives a small WebP copy of a store's picture. The shapes are in `src/domain/pictures.ts`. The server fetches each picture once, only from the stores on that list, and keeps the copies. If it can't, the browser loads the original.

## Domain functions

Types are in `src/domain/types.ts`. All functions are pure. `now` and `today` are always passed in.

`src/domain/day.ts`
- `toDay(date: Date): Day` uses local getters.
- `parseDay(text: string): Day | null` accepts only a real calendar date in `YYYY-MM-DD`.
- `addDays(day: Day, n: number): Day` is safe across DST (use UTC arithmetic on the parts).
- `weekday(day: Day): number` where 0 is Sunday.
- `formatDay(day: Day, today: Day): string` gives `Today`, `Yesterday`, `Sat 12 Dec`, and adds the year when it differs from today's year.
- `formatMinutes(min: number): string` gives `45m`, `2h`, `1h 30m`.

`src/domain/parseLog.ts`
- `parseLine(text: string, games: Game[], today: Day): ParsedLine` where `ParsedLine = { title: string; day: Day | null; minutes: number | null; progress: number | null }`.
- Tokens are read only from the END of the line, scanning backwards while the tail is a token. The rest is the title, so digits and day names inside a title are safe. Stop as soon as the remaining text equals an existing title, ignoring case. Each kind is taken at most once.
- Durations: `45m`, `45 min`, `45 minutes`, `2h`, `2 hours`, `1.5h`, `1h30`, `1h30m`, `1h 30m`. A bare number is never a duration. A duration must come to 1 to 1440 minutes, otherwise it is not a token.
- Progress: `0%` to `100%`.
- Days: `today`, `yesterday`, `3d ago`, `3 days ago`, a weekday name or 3-letter form (the most recent such day before today), `12 dec`, `dec 12` (the most recent such date not after today), `2026-12-20`. A future day is not a token.
- `matchGames(title: string, games: Game[]): Game[]` ranks an exact title, then title prefix, then a prefix of a later word, then substring, then initials (`botw`). Case, accents and punctuation are ignored. Within a rank, `playing` games come first, then shorter titles. An empty title gives `[]`.
- `start` at either end and `stop` are commands, given as `command` in the parsed line. `start` counts only beside a title and without a time, progress or day, so `Cold Start 1h` is a title. `stop` counts only while a timer runs, alone or with a time, and with or without the name of the game that is running. A line that is the title of a game on the shelf is never a command.
- `toIntent(line: ParsedLine, target: Target | null, today: Day): Intent`. No target gives `empty`. With minutes or progress it gives `log` with `day ?? today`. Otherwise an existing game gives `open` and a new title gives `add`.

`src/domain/library.ts`
- `emptyLibrary: Library`
- `reduce(library: Library, action: Action, now: number, newId: () => string): Library`
  - `add` creates a `next` game. If the title already exists (ignoring case and outer spaces) the library comes back unchanged.
  - `log` with a new title creates the game as `playing`. A `log` whose new title already exists uses that game. Minutes create one session. Progress sets the game's progress. An existing `next` or `shelved` game moves to `playing`. A `beaten` game stays `beaten`.
  - `edit` with status `beaten` sets progress to 100 unless the patch sets progress. Clamp and round progress. A blank title is ignored.
  - `removeGame` also removes its sessions, and its timer.
  - `startTimer` moves the game to `playing` like a log does. A timer that runs for another game is stopped and logged first, unless it is forgotten. Then nothing changes.
  - `stopTimer` logs the measured time, or the minutes it is given, on the day the timer was started. Under a minute logs nothing. The session gets the timer's id, so two devices that stop the same timer log it once.
- `combine` keeps the larger `playedBefore` of a game that both libraries have.
- `shelf(library, status: Status): Game[]`. `playing` sorts by last played, newest first, with never-played by `addedAt`. The others sort by `addedAt`, newest first.
- `recentlyPlayed(library): Game[]` gives every game, the one played last first.

`src/domain/timer.ts`
- `elapsedMinutes(timer, now)`, `isForgotten(timer, now)` (8 hours or more) and `sessionOf(timer, minutes, now)`.

`src/domain/activity.ts`
- `LEVELS: { level: 0|1|2|3|4; min: number; label: string }[]` with minimums 0, 1, 30, 90, 180 and labels `Nothing`, `Under 30m`, `30m to 1h 30m`, `1h 30m to 3h`, `3h or more`. `levelOf(minutes)` reads that table.
- `type Range = { kind: 'trailing' } | { kind: 'year'; year: number }`
- `activity(library, range: Range, today: Day, gameId: GameId | null): Activity`
  - `Activity = { weeks: (Cell | null)[][]; months: { label: string; week: number }[]; totalMinutes: number; daysPlayed: number }`
  - `Cell = { day: Day; minutes: number; level: 0|1|2|3|4; future: boolean }`
  - Each week is 7 slots from Sunday to Saturday. `null` pads slots outside the range. `trailing` is 53 columns that end with the week that holds today, and starts on a Sunday. `year` runs from 1 January to 31 December.
  - `months` holds a label (`Jan`) at the first week that contains the 1st of that month. Drop a label less than 3 weeks before the next one.
- `streaks(library, today): { current: number; longest: number }`. The current streak still counts if today is empty but yesterday is not.
- `yearsPlayed(library, today): number[]`, newest first, always with the current year.
- `recentDays(totals: Map<Day, number>, today: Day, count: number): Cell[]` gives one cell per day, oldest first, ending with today.
- `sessionsOn(library, day, gameId: GameId | null): { session: Session; game: Game }[]`, newest `loggedAt` first.

`src/domain/stats.ts`
- `statsOf(library): Stats` counts minutes, last day and sessions per game and per day in one pass, and remembers the answer until a session changes. The server's feed uses it too.
- `totalMinutes(game, stats)` adds `playedBefore`. Use it wherever a game's total is shown. Time played before has no day, so it is never in a heatmap, a streak or a year.

`src/domain/year.ts`
- `reviewOf(library, year): YearReview` holds everything on the year page.

`src/domain/pick.ts`
- `candidates(games, wish)` and `pickGame(games, wish, now, random, last)`. An evening is up to 5 hours, a weekend up to 15, a long one 30 or more. A game without a known length fits none of these. A game's chance grows with each month it waits, up to twelve times that of a new one, and the last pick isn't given twice in a row.

`src/domain/codec.ts`
- `encode(library): string` pretty-prints JSON for backups.
- `decode(text: string): Library | null` treats the text as untrusted. It checks every field and clamps nothing. Fields it does not know are ignored, and fields that came later may be missing, so backups from older versions still load. Any bad field, duplicate id, or session with an unknown game gives `null`.

`src/domain/sample.ts`
- `sampleLibrary(today: Day): Library`. Deterministic (small seeded generator, no `Math.random`). 14 real, well-known games across all four statuses with platforms, notes and progress, and about 13 months of believable sessions with busy weekends, quiet weeks, one long streak, and play on today and yesterday.

## Store

`src/store.ts` keeps a copy of the library in localStorage and in step with the server. See `docs/accounts.md`.
- `useLibrary(): Library` uses `useSyncExternalStore`.
- `dispatch(action: Action): () => void` applies, saves, and returns an undo function that restores the library from before the action.
- `useMode(): 'own' | 'sample'`, `enterSample()`, `leaveSample()`. Sample mode is in memory and never writes to storage. `#sample` in the URL opens in sample mode.
- `useStorageProblem(): 'unreadable' | 'full' | null`. When stored text fails `decode`, copy the raw text to `backlog.library.unreadable`, start empty and report `unreadable`. When a write throws, keep the change in memory and report `full`.
- A `storage` event from another tab reloads the library.

## Screen, top to bottom

Header. A quiet bar with the word `Backlog` at left and a menu (native popover) at right with the person's name, holding `Save a backup`, `Load a backup` and `Sign out`. The backup is a JSON file named `backlog-YYYY-MM-DD.json`. Loading replaces everything and shows an undo toast. A bad file says `That file is not a Backlog backup. Nothing changed.`

Main page art. The backdrop is the game played last. If it has no picture, the next most recent game that has one is used. It is shorter than on a game page and fades sooner, because text starts higher. With no games the page is plain.

Log bar. The heading `What did you play?` is the field's label. The field is focused on load on devices with a fine pointer. `/` focuses it from anywhere outside a text field. The submit button sits inside the field at the right.
- The button says exactly what Enter does: `Log 1h 30m`, `Set to 60%`, `Add to backlog`, `Open`. It reads `Log` and is disabled when the intent is `empty`.
- One line under the field has a fixed height, so nothing below it moves. At rest it shows a hint. While typing it shows what was understood, such as `Hades, 1h 30m, 60%, today`, and tap buttons `15m`, `30m`, `1h`, `2h` when there is a title and no duration.
- A combobox list floats under that line while there is a title, with up to 5 matches from the shelf, then up to 5 real names marked `New`, then a row `Add "hollow" as a new game`, which is left out on an exact match. The first match from the shelf is selected. Without one, the real name is selected if it is surely the same game, and otherwise the typed name is. Arrow keys move, Enter submits, Escape closes. The selected row stays the target after the list closes.
- After submit the field clears, keeps focus, and a toast confirms with `Undo`.

Timer. While one runs, a strip under the log line shows the game, the time so far, `Stop and log` and `Discard`. The time changes once a minute and nothing blinks. After 8 hours the strip asks `How long did you play?` with `1h` to `4h` instead, because the timer was most likely forgotten. The timer is part of the library, so it runs on every device and also offline.

Heatmap. It sits straight on the page.
- The heading is the finding, `265h 20m in the last year`. The line under it reads `163 days played. 18 day streak, best 18.` On hover or keyboard focus of a cell that line shows `Sat 12 Dec. 2h 15m. Hades, Celeste.` It has a fixed height.
- Two selects sit at the right of the heading: range (`Last 12 months`, then years) and game (`All games`, then titles).
- The grid is a `role="grid"` with one tab stop. Arrow keys move by day and week. Month labels run above and `Mon`, `Wed`, `Fri` at left. On narrow screens the grid scrolls sideways and starts at today. Today has an outline.
- A link `Your 2026` beside the selects opens the year page for the chosen year.
- A legend runs from `Less` to `More` with a title on each swatch.
- Selecting a day opens that day's sessions under the grid, with a remove button on each and a button `Log to this day` that puts ` 2026-12-20` in the log bar with the caret at the start. Selecting it again, or Escape, closes it.

Games. Four tabs with counts: Playing, Up next, Beaten, Shelved. Under them is a list with one row per game, each with a faint band of its art behind it. Text on a band is lighter, so it passes 4.5:1 over any picture.
- Every row has the title, which opens the game page, and a line with the platform and where you left off, cut to one line.
- Playing rows also show the last 4 weeks as a strip of 28 day cells in the heatmap's colours, progress, total time with the last day played, and `+30m` and `+1h` buttons that log to today in one tap. `−30m` takes time off the last day played, newest session first, and never reaches into an earlier day. Progress is a real `<input type="range" step="5">` drawn as a thin bar. A change saves on release. Reaching 100 shows a toast with `Mark as beaten`.
- Up next rows have a `Start playing` button. With two or more games the tab has a select (`Anything`, `Fits in an evening`, `Fits in a weekend`, `A long one`, `Waiting longest`) and a `Pick one for me` button. It runs a highlight down the rows that qualify for about a second, lands on one, says why, and offers `Start playing`.
- Beaten and Shelved rows show progress as text and total time.
- An empty tab has one plain sentence saying how to fill it.

Game page. Each game has its own address, `#game/<id>`, so Back works and a page can be bookmarked. The main page stays mounted behind it and keeps its tab, draft and scroll.
- The game's art fills the top and fades into the page at the bottom and sides. Text starts where the art is faint.
- `All games` goes back. `Change picture` opens a panel with a title search, a field for an image link, `Find automatically` and `No picture`.
- Under the title are the platform, total time and last day played, then `+30m`, `+1h`, `+2h` and `−30m`, then the heatmap for this game alone.
- `Start timer` sits beside the time buttons, and becomes `Stop timer, 42m`.
- Below are `Where you left off`, the sessions, status, progress, title, platform, `Played before Backlog`, `Length` and `Remove game`. Edits save on blur, on change, or when the page closes. There is no save button. Removing goes back and shows an undo toast.

Year page. `#year/2026`, or `#sample/year/2026`. The backdrop is the game played most. Under the totals are the five most played games on bands of their own art, a bar for each month in the heatmap's colours, the longest streak, the biggest day, the favourite weekday, and what was beaten. A select at the top changes the year.

Lengths. The server answers `/api/length?title=…` with rough minutes, or null. It finds the game on Steam and asks SteamSpy how long people played it, one request a second. The median is too low for story games and the average too high, so it takes the geometric mean of the two. The app asks for the games in Up next while that tab is open. A length the person typed is never replaced.

Names. `/api/names/steam` answers first. `/api/names/wikipedia` is asked only when Steam isn't sure, because Wikipedia allows short bursts only. It knows nicknames such as `botw`. A name is surely the same game when the title or nickname matches, or when it is the only one that fits. If the lookup fails, logging works as typed.

Art. The server answers `/api/art?title=…`, because the stores do not let a browser search them.
- It searches Steam first, then the Nintendo, PlayStation and Xbox stores together, and uses their wide art. If none has the game, it asks Wikipedia for the real name, so `gta6` works, and searches the stores again. The last resort is the cover on Wikipedia, which is small, so the page blurs it into a wash of the game's colours.
- It only picks a picture by itself when the title is the same game. `Hades` never gets the art of `Hades II`. Otherwise the page says that no picture was found.
- The app looks up a title soon after it is added (the open list goes first), when that game's page first opens, or when it is the last game played, saves the link in the library, and looks again if the title changes. A picture the person chose is never replaced.

First run. The heading reads `No games yet`, the line under it `Type one above and press Enter.`, and beside it is a button `Look around with sample data`. In sample mode a line at the top says `Sample data. Nothing you do here is saved.` with a button `Start my own`.

Activity. See `docs/activity.md`.

Toast. One at a time, bottom centre, `role="status"`, 6 seconds, paused on hover and focus, at most one action button.

## Markup

These class names are the contract between the components and `src/styles.css`. Use these and no others.

- App: `.app`, `.notice` (sample line and storage warnings, holds a `p` and maybe a `.button`), `.top` with `.wordmark`
- Buttons: `.button` is the outlined one, `.button.primary` the filled one, `.button.plain` has no border until hover, `.button.danger` is plain with a red label. Nothing else is a button style.
- Data menu: `.menu-wrap`, `.menu`, `.menu-item`, `.file-input`
- Log bar: `form.log`, `h1.log-title > label`, `.log-field` (wraps `input.log-input` and the submit `.button.primary`), `.log-line` holding `.log-hint` or `.log-parsed` (a `span` for each part, with `(new)` after a new title) and `.log-taps` (`.button.plain` each), `ul.log-options`, `li.log-option.is-active`
- Heatmap: `section.activity`, `.activity-head` holding `div > h2.activity-total + p.activity-line` and `.activity-filters` (two `select.select`, each labelled by a `.visually-hidden` span), `.heatmap-scroll`, `.heatmap-inner`, `.heatmap-months`, `.heatmap-month`, `.heatmap-weekdays`, `.heatmap-grid`, `.heatmap-row`, `.cell.level-0` to `.level-4`, `.is-today`, `.is-future`, `.legend` with `.cell` swatches
- Day: `.day`, `.day-head` with `h3`, `.day-actions`, and `.sessions` with `li` holding `.session-name`, `.session-time`, `.button.plain`
- Games: `section.games`, `.games-head` holding `.tabs` with `.tab` and `.tab-count`, and the picker's `.button`, then `.picked` (a `p` and a `.button.primary`), `.games-empty`, `ul.game-list`, `.game-cols` (the column names, `aria-hidden`, Playing only: Game, Last 4 weeks, Progress, Played, and an empty one), `li.game.game-playing` or `.game-next`, `.game-beaten`, `.game-shelved`, plus `.is-picked`
- Row parts, in this order: `.game-main` (`button.game-title` then `p.game-note`), `.strip` with 28 `.cell`, `.game-progress` (`.meter` then `.game-percent`), `.game-played` (`strong` total then `span` last day), `.game-actions`
- Meter: `.meter` has `style="--value: 65%"`, and holds `.meter-fill` and the `input[type=range]`
- Picture panel: `dialog.sheet`, `.sheet-head` with `h2`, `.sheet-body`, `.field-row`, `.art-options` with `.art-option`, `.sheet-foot`
- Game page: `main.game-page`, `.backdrop` with `img.is-wide` or `.is-cover`, `.hero`, `.hero-actions`, `.page-columns` with `.page-main` and `.page-side`, `.field` (a `label` then an `.input`), `fieldset.field` with `legend` and `.segments` (each `label.segment` holds the radio and a `span`)
- Toast: `.toast-region`, `.toast`, and its action as `.button.plain`
- `.visually-hidden`
