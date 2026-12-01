# Calendar App

A fast, local-first desktop calendar for Windows, inspired by Outlook. It runs as a normal app with no server and no account, and your data stays on your computer.

![Calendar App work-week view](docs/screenshot.png)

## Features (v0.1)

- **Outlook-style views:** Day, Work week, Week and Month, plus a mini calendar and a calendar list
- **Fast event creation:** click or drag on the grid to create an event, then type a title and press Enter. Use *More options* for the full form.
- **Drag and drop:** move events between days and times, and drag an event's bottom edge to change its end time
- **Recurring events:** daily, weekly (on chosen days), monthly (on a day number or "the 2nd Tuesday"), and yearly, with an end date or a number of occurrences. You can edit or delete just one occurrence, this and following ones, or the whole series.
- **Multiple calendars:** each has its own color and can be shown or hidden
- **Import from Outlook, Google or Apple** via `.ics` files. Time zones, exceptions and moved occurrences are kept.
- **Export** any calendar back to `.ics`
- **Reminders:** Windows notifications before events start
- **Search** across all events
- **Light and dark themes** (they follow Windows by default), plus a work-week and working-hours setting
- **Undo** with Ctrl+Z

## Install (Windows)

1. Go to the [Releases page](https://github.com/nicolasgarbea-lang/Calendar-app/releases).
2. Download `Calendar-App-Setup-x.y.z.exe` (the installer) or `Calendar-App-x.y.z-portable.exe` (no install needed).
3. Run it. The app isn't code-signed yet, so Windows SmartScreen may warn you. Click **More info → Run anyway**.

## Importing your Outlook calendar

**Outlook desktop (classic):** open the calendar, then go to **File → Save Calendar**. Choose a date range ("Whole calendar" with "Full details"), save the `.ics` file, then click **Import** in Calendar App.

**Outlook on the web / Outlook.com:** go to **Settings → Calendar → Shared calendars → Publish a calendar**. Choose *Can view all details* and copy the **ICS** link. Open the link in a browser to download the `.ics`, then import it. Automatic subscription to that link is on the roadmap.

**Google Calendar:** go to **Settings → Import & export → Export**. You get a zip of `.ics` files, which you can import.

Each import becomes a new calendar, with its own color, that you can show or hide.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `N` / `Ctrl+N` | New event |
| `T` | Go to today |
| `←` / `→` | Previous / next period |
| `D` `O` `W` `M` (or `1`–`4`) | Day / Work week / Week / Month view |
| `/` or `Ctrl+E` | Search |
| `Enter` / `Delete` | Edit / delete the selected event |
| `Ctrl+Z` | Undo |
| `Esc` | Close popups and dialogs |
| `F12` | Developer tools |

## Where is my data?

Everything is stored in one JSON file on your computer:

```
%APPDATA%\Calendar App\calendar-data.json
```

A backup of the previous version (`calendar-data.json.bak`) is kept next to it. The exact path is shown in **Settings → About**.

## Development

You need [Node.js](https://nodejs.org) 20 or newer.

```bash
npm install
```

```bash
npm start
```

`npm start` runs the app from source. Press `F5` or `Ctrl+Shift+R` in the app to reload after changing UI code.

```bash
npm test
```

`npm test` runs the unit tests (recurrence rules, layout, and .ics import/export).

```bash
npm run dist
```

`npm run dist` builds the Windows installer and the portable `.exe` into `dist/`. Run it on Windows.

### Changing the logo

The pixel-art alien logo is defined as a small text grid in [`src/renderer/ui/logo.js`](src/renderer/ui/logo.js), with each character being one pixel. Edit it, then regenerate the Windows and app icons:

```bash
npm run icons
```

### Releasing

GitHub Actions ([`.github/workflows/build.yml`](.github/workflows/build.yml)) runs the tests and builds the Windows installers on every push. To publish a release, bump `version` in `package.json` and push a tag:

```bash
git tag v0.1.0
```

```bash
git push origin v0.1.0
```

The installers are then attached to a new release on the Releases page.

### Project structure

```
src/
  main/                 Electron main process (window, storage, file dialogs)
    main.js
    preload.cjs         The small, safe API the UI can call
    ics-import.js       .ics parsing (uses ical.js)
  renderer/             The UI: plain HTML/CSS/JS modules, no build step
    index.html, styles.css, app.js, store.js
    lib/                Date maths, recurrence expansion, layout, .ics export
    ui/                 Views and components (time grid, month, editor, ...)
test/                   Node test runner tests + a sample Outlook .ics file
build/icon.png, .ico    App icons (generated: npm run icons)
scripts/make-icons.mjs  Draws the icons from the pixel-art logo in src/renderer/ui/logo.js
```

The UI also runs in a plain browser for quick experiments. Data then goes to `localStorage`, and import needs the desktop app:

```bash
npx http-server src/renderer
```

## Roadmap

- [ ] Subscribe to calendar links (ICS URLs) with automatic refresh
- [ ] Live two-way sync with Outlook / Microsoft 365 (Microsoft Graph)
- [ ] Google Calendar and CalDAV (iCloud, Fastmail, Nextcloud) sync
- [ ] Agenda / list view
- [ ] System tray icon and start with Windows, so reminders arrive while the window is closed
- [ ] Auto-update
- [ ] Code signing

## License

[MIT](LICENSE)
