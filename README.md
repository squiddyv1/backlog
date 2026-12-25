![Backlog. Type what you played. See your year.](docs/images/banner.png)

# Backlog

Backlog keeps track of the games you play and the ones you still want to play. You type one line, such as `Hades 1h 30m`, and press Enter. The app does the rest: it finds the game, adds the time, colours in today on your heatmap and puts the game's art behind the page.

It runs on your own computer. Everyone at home can have an account, and your phone and computer show the same games.

![The main page, with the field to log a game and a heatmap of the last year](docs/images/home.webp)

- [What it does](#what-it-does)
- [Get started](#get-started)
- [How to log a game](#how-to-log-a-game)
- [Use it on your phone](#use-it-on-your-phone)
- [Look after your data](#look-after-your-data)
- [If something goes wrong](#if-something-goes-wrong)
- [For developers](#for-developers)

## What it does

### Logs a session in one line

Type a game and a time. Short names work: `skyrim` becomes The Elder Scrolls V: Skyrim, and `botw` becomes Breath of the Wild. The button always says what Enter will do.

![Typing "skyrim 1h 30m" suggests the full name of the game](docs/images/log.webp)

### Keeps your backlog in order

Your games sit in four lists: **Playing**, **Up next**, **Beaten** and **Shelved**. Each game you're playing shows the last four weeks, your progress and your total time. Add or take off time with one press.

Can't decide what to play? Open **Up next**, say whether you want something that fits in an evening, fits in a weekend or lasts, and press **Pick one for me**. Games that have waited longer come up more often.

![The list of games being played, each with its own art](docs/images/list.webp)

### Times a session for you

Type `hades start` when you begin and `stop` when you're done, and the time is logged. You can start on the computer and stop on your phone. A timer that ran for 8 hours or more was probably forgotten, so the app asks how long you really played.

### Looks back on your year

Press **Your 2026** above the heatmap to see your most played games, your busiest month, your longest streak, your biggest day and everything you beat.

### Gives every game its own page

Press a title to open the game's page. It has the game's own heatmap, every session, and a note for where you left off. The art comes from Steam, Nintendo, PlayStation, Xbox or Wikipedia. If the picture is wrong, press **Change picture**. Hours from before you used the app go in **Played before Backlog**. They count in the total, but not on the heatmap.

![The page of Elden Ring, with its art, total time and heatmap](docs/images/game.webp)

### Shows what the others are playing

Press **Activity** to see what the other people on your copy of the app played, beat and added. Press a name to see that person's year. Your notes are never shown to anyone, and **Hide my activity** in the menu takes you out of the feed.

![The activity page, with what two other people played today](docs/images/activity.webp)

### Works on your phone, also offline

If the server is out of reach, you can keep logging. The app saves your changes on the phone and sends them later.

![The main page, the list and a game page on a phone](docs/images/phone.webp)

## Get started

You need [Node.js](https://nodejs.org) 24 or newer, and Git.

1. Download the app and what it needs:

   ```sh
   git clone https://github.com/squiddyv1/backlog.git
   cd backlog
   npm install
   ```

2. Start it:

   ```sh
   npm start
   ```

3. Open <http://localhost:4173> and create an account. The app asks what you're playing now and what you want to play next. You can skip both.

To look around first, open <http://localhost:4173/#sample>. It's filled with made-up games, and nothing you do there is saved.

To stop the app, press `Ctrl+C` in the terminal.

## How to log a game

Click the field at the top, or press `/`. Then type a line and press Enter.

| Type this | And this happens |
| --- | --- |
| `Hades 1h 30m` | Logs 1h 30m today |
| `hades 45m yesterday` | Logs 45m yesterday |
| `botw 2h 60% fri` | Logs 2h last Friday and sets your progress to 60% |
| `Hollow Knight` | Adds the game to Up next, or opens it if you already have it |
| `hades start` | Starts a timer for Hades |
| `stop` | Stops the timer and logs the time |
| `stop 1h 30m` | Stops the timer and logs 1h 30m instead |

- **Another day:** `yesterday`, `fri`, `3 days ago`, `12 dec` and `2026-12-20` all work. You can also press a day on the heatmap, then **Log to this day**.
- **Your own name for a game:** choose the last row in the list of suggestions.
- **A mistake:** press **Undo** in the message at the bottom, or use **−30m** to take time off the last day you played.

## Use it on your phone

The app only answers on the computer it runs on until you share it. [Tailscale](https://tailscale.com) is the easiest safe way to do that. It connects your own devices to each other, and nobody else can get in.

1. Install Tailscale on the computer and on your phone, and sign in on both.
2. Start the app, then run this on the computer:

   ```sh
   tailscale serve --bg 4173
   ```

3. Open the `https://` address it prints on your phone.

For someone else, such as a brother or sister, [share the computer with them](https://tailscale.com/kb/1084/sharing) in Tailscale. They open the same address and create their own account.

> [!WARNING]
> Anyone who can open the app can create an account. Don't put it on the open internet.

<details>
<summary><b>Start it by itself when the computer starts (Linux)</b></summary>

<br>

1. Build the app once with `npm run build`.
2. Create the file `~/.config/systemd/user/backlog.service`. Change `WorkingDirectory` to where you downloaded the app, and `ExecStart` to what `which node` prints:

   ```ini
   [Unit]
   Description=Backlog

   [Service]
   WorkingDirectory=%h/backlog
   ExecStart=/usr/bin/node server/main.ts
   # Making small pictures leaves less memory behind with this.
   Environment=MALLOC_ARENA_MAX=2
   Restart=always
   UMask=0077

   [Install]
   WantedBy=default.target
   ```

3. Turn it on:

   ```sh
   systemctl --user enable --now backlog
   loginctl enable-linger
   ```

</details>

## Look after your data

**Where it is.** Everything is in one file, `data/backlog.db`, on the computer that runs the app.

**Back it up.** Stop the app and copy that file. To save only your own games, open the menu with your name and press **Save a backup**. **Load a backup** puts them back.

**Forgotten password.** The app has no email, so set a new password on the computer that runs it:

```sh
npm run reset-password -- "Kim"
```

**Update the app.** Get the new version, then start it again:

```sh
git pull
npm install
npm start
```

If it starts by itself, run `npm run build` and `systemctl --user restart backlog` in place of `npm start`. The first time you open the app after an update you may still see the old version. Reload it once more.

**What leaves your computer.** The titles of your games, and what you type as a new game's name, go to Steam, Nintendo, PlayStation, Xbox and Wikipedia to find names and art. To learn how long a game takes, the app sends its Steam number to [SteamSpy](https://steamspy.com). Your account name, password, notes and play time never do. There is no tracking.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| `address already in use` when starting | Something else uses port 4173. Pick another one: `PORT=5000 npm start` |
| No art behind a game | Give the game its full name on its page, or press **Change picture** and search or paste a link |
| "Can't reach the server" | The computer or the app is off. Keep logging, and your changes are sent when it's back |
| The phone can't open the page | Check that Tailscale is on, on both devices |
| A game's length is missing or wrong | Lengths are estimates, and only known for games on Steam. Set your own under **Length** on the game's page |
| Too much movement on screen | Turn on "reduce motion" on your device, and the app stops all animation |

## For developers

```sh
npm run dev        # the app with live reload
npm test           # the tests
npm run typecheck  # the types
```

| Setting | Default | What it does |
| --- | --- | --- |
| `PORT` | `4173` | The port to listen on |
| `HOST` | `127.0.0.1` | The address to listen on |
| `BACKLOG_DATA` | `data/backlog.db` | Where accounts and games are kept |

It's TypeScript all the way through. The page uses React's API on top of Preact, and the server is plain Node.js with its built-in SQLite, without a framework.

- `src/domain` holds the rules as pure functions: reading a line, the library, the heatmap, the feed and the backup format.
- `src/store.ts` keeps your games in the browser and in step with the server.
- `src/ui` holds the components, and `src/motion.ts` the animations.
- `server` serves the app, keeps accounts and games, and finds names and art.

How it looks and behaves is described in [docs/design.md](docs/design.md), accounts and saving in [docs/accounts.md](docs/accounts.md), and the feed in [docs/activity.md](docs/activity.md).

## License

The code is under the [MIT license](LICENSE), so you can use, change and share it. That does not cover the game art and names in the screenshots, which belong to their owners. The people and play times in them are made up.
