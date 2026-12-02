# Calendar App

A fast, local-first desktop calendar for Windows, inspired by Outlook. It runs as a normal app with no server and no account, and your data stays on your computer.

![Calendar App work-week view](docs/screenshot.png)

## Features

- **Outlook-style views:** Day, Work week, Week and Month, plus a mini calendar and a calendar list
- **Fast event creation:** drag across the hours you want, type a title, press **Enter**, add a description, press **Tab**, then type to-dos and press **Enter** after each one. **Ctrl+Enter** saves.
- **To-do lists on every event**, ticked off right from the event card. The calendar shows progress such as "1/3" on each event.
- **To Do page** (left rail, or **Ctrl+4**): every to-do for the day, week or month, grouped by day and event, with overall progress. You can tick tasks, add or delete them, and hide completed ones.
- **Reminder pop-ups with sound**, even when the window is closed. Reminders appear in the bottom-right corner of the screen, on top of other windows, with **Open**, **Snooze** and **Dismiss** buttons. They show up even when Windows notifications are off or Do Not Disturb is on. The app keeps running in the system tray and can start with Windows. Pick any reminder time, including custom ones like "3 hours" or "2 days" before.
- **Labels with @:** write `@work`, `@lecture`… in an event title to tag it. The tag shows as a coloured chip, and an autocomplete list appears as you type `@`. Manage labels (create, rename, recolour, delete) in **Settings → Labels**.
- **Focus timer (Pomodoro):** open an event that's happening now and press **Start focus session**. The Focus page (**Ctrl+5**) runs focus periods and short/long breaks with lengths you choose. It shows the event's to-dos so you can tick them off, pops up with a sound when each focus period or break ends (with **Start break**, **Skip break** or **Start focus** buttons), and keeps running in the tray.
- **Productivity page** (**Ctrl+6**): focused time, pomodoros, to-dos done and time in events for any week, month or year, with charts per day, comparison with the previous period, and a breakdown by label.
- **Background image:** pick any picture in Settings and adjust panel transparency and blur
- **Drag and drop:** move events between days and times, and drag an event's bottom edge to change its end time
- **Recurring events:** daily, weekly (on chosen days), monthly (on a day number or "the 2nd Tuesday"), and yearly, with an end date or a number of occurrences. You can edit or delete just one occurrence, this and following ones, or the whole series. Each occurrence keeps its own to-do progress.
- **Multiple calendars:** each has its own color and can be shown or hidden
- **Import from Outlook, Google or Apple** via `.ics` files. Time zones, exceptions and moved occurrences are kept.
- **Export** any calendar back to `.ics`
- **Search** across events, notes and to-dos
- **Light and dark themes** (they follow Windows by default), plus a work-week and working-hours setting
- **Undo** with Ctrl+Z

![To Do page](docs/todo.png)

![Focus timer](docs/focus.png)

![Productivity](docs/productivity.png)

## Install (Windows)

1. Go to the [latest release](https://github.com/nicolasgarbea-lang/Calendar-app/releases/latest). You don't need to sign in.
2. Download **`Calendar-App-Setup-x.y.z.exe`** (the installer) and run it. There's also a portable `.exe` that runs without installing, but it doesn't update itself.
3. The app isn't code-signed yet, so Windows SmartScreen may warn you. Click **More info → Run anyway**.

Or install from PowerShell (no sign-in needed). First, find the latest installer:

```bash
$url = ((Invoke-RestMethod https://api.github.com/repos/nicolasgarbea-lang/Calendar-app/releases/latest).assets | Where-Object name -like 'Calendar-App-Setup-*.exe').browser_download_url
```

Then download it:

```bash
Invoke-WebRequest $url -OutFile "$env:TEMP\CalendarAppSetup.exe"
```

Then install it silently:

```bash
Start-Process "$env:TEMP\CalendarAppSetup.exe" -ArgumentList '/S' -Wait
```

If you don't see a desktop shortcut afterwards, copy the Start menu one:

```bash
Copy-Item "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Calendar App.lnk" ([Environment]::GetFolderPath('Desktop'))
```

### Updates

The installed app updates itself. It checks for a new version shortly after starting and every few hours, and downloads it in the background. A **Restart to update** button then appears in the title bar. If you don't click it, the update installs the next time you quit the app. You can also check manually in **Settings → About**. Your data is kept across updates.

If you installed the app for **Anyone who uses this computer**, Windows asks for permission when an update installs. If an update ever doesn't install, **Settings → About** says so. It links to the installer, which you can run yourself; your data is kept. The updater keeps a log in `%APPDATA%\Calendar App\logs\updater.log`.

## Importing your Outlook calendar

**Outlook desktop (classic):** open the calendar, then go to **File → Save Calendar**. Choose a date range ("Whole calendar" with "Full details"), save the `.ics` file, then click **Import** in Calendar App.

**Outlook on the web / Outlook.com:** go to **Settings → Calendar → Shared calendars → Publish a calendar**. Choose *Can view all details* and copy the **ICS** link. Open the link in a browser to download the `.ics`, then import it. Automatic subscription to that link is on the roadmap.

**Google Calendar:** go to **Settings → Import & export → Export**. You get a zip of `.ics` files, which you can import.

Each import becomes a new calendar, with its own color, that you can show or hide.

## Reminders and notifications

- Set a reminder on any event: choose a preset, or **Custom…** for any number of minutes, hours, days or weeks before.
- Reminders pop up in the bottom-right corner of the screen, above other windows, and play a sound. They stay until you **Dismiss** them, **Snooze** them (5 minutes to 1 hour), or **Open** the event. Several reminders stack in the same pop-up, with **Dismiss all**. The pop-up doesn't take the keyboard away from what you're typing.
- The pop-up doesn't depend on Windows notifications, so Do Not Disturb, Focus and notification settings don't hide it, and it also works in the portable version.
- The focus timer uses the same pop-up when a focus period or break ends, with a calm sound for breaks and a brighter one for focus. You can start the break, skip it, or start the next focus period right from the pop-up. Pop-ups for periods that started automatically close after 30 seconds.
- When you close the window, Calendar App keeps running in the **system tray** (the icons near the clock), so reminders still arrive. Right-click the tray icon to open the app or quit it.
- In **Settings → Notifications** you can choose the reminder sound (Chime, Bell, Digital beep or None) and the volume, also send reminders to the Windows notification center, keep the app running in the background, make it start with Windows (installed app only), and show a test reminder. The focus timer's sound can be turned off on the Focus page.

## Labels, focus sessions and productivity

1. **Label your events.** Add `@work`, `@lecture` (or any label you create) to an event title, e.g. `Physics 101 @lecture`. Labels you haven't created yet can be added straight from the `@` suggestions, or in **Settings → Labels**. Renaming a label renames it in your events too.
2. **Focus on an event.** Click an event that's happening now and press **Start focus session**. The timer starts on the Focus page, and the time counts toward that event's labels. You can also start a session from the Focus page without an event and choose a label for it.
3. **Adjust the timer** on the Focus page: focus length (default 25 min), short break (5), long break (15), long break after N sessions, and whether breaks or the next focus period start automatically. Space pauses and resumes. Stopping early still records the time you focused (if at least a minute).
4. **See your progress** on the Productivity page: focused time per day by label, to-dos completed, and totals compared with the previous week, month or year. Every chart has a "Show as table" option.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `N` / `Ctrl+N` | New event |
| `Ctrl+2` / `Ctrl+4` / `Ctrl+5` / `Ctrl+6` | Calendar / To Do / Focus / Productivity page |
| `Space` | Pause or resume the focus timer (on the Focus page) |
| `Ctrl+Enter` | Save the event you're creating |
| `T` | Go to today |
| `←` / `→` | Previous / next period |
| `D` `O` `W` `M` (or `1`–`4`) | Day / Work week / Week / Month view (on the To Do page: `D` `W` `M`) |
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

A backup of the previous version (`calendar-data.json.bak`) is kept next to it, and your background image is copied into a `backgrounds` folder there. The exact path is shown in **Settings → About**.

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

GitHub Actions ([`.github/workflows/build.yml`](.github/workflows/build.yml)) runs the tests and builds the Windows installer on every push; the installer is attached to each run as an artifact.

To publish a new version, which installed apps then pick up automatically:

1. Bump `version` in `package.json` and push to `main`.
2. On GitHub, open **Actions → Build → Run workflow**, tick **Publish a GitHub Release…**, and click **Run workflow**.

The workflow builds the installer and publishes a GitHub Release named after the version (e.g. `v0.4.0`). The release contains the installer and `latest.yml`, which is the file the app's updater reads. Pushing a `v0.4.0` tag instead does the same, after checking that the tag matches `package.json`.

### Project structure

```
src/
  main/                 Electron main process (window, storage, file dialogs)
    main.js             Window, system tray, storage, file dialogs
    reminders.js        Background reminder service (when reminders are due, snooze)
    alerts.js           The on-screen alert pop-up window (reminders, focus timer)
    alert-preload.cjs   The pop-up's small API
    updater.js          Automatic updates from GitHub Releases
    update-helpers.js   Version checks, the update log, install-folder check
    preload.cjs         The small, safe API the UI can call
    ics-import.js       .ics parsing (uses ical.js)
  renderer/             The UI: plain HTML/CSS/JS modules, no build step
    index.html, styles.css, app.js, store.js
    alert.html, alert.css, alert.js   The alert pop-up
    lib/                Date maths, recurrence, reminders, alerts, sounds, to-dos, labels, pomodoro, stats, .ics export
    ui/                 Views and components (time grid, month, To Do, Focus, Productivity, charts, ...)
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
- [ ] Stand-alone to-dos that aren't attached to an event
- [ ] Code signing

## License

[MIT](LICENSE)
