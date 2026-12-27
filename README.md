# Momento

**Plan the day, play the day.**

Momento turns your daily schedule into a game. Build your day in time blocks, earn XP, level up, open crates, finish quests, and track focus sessions. It runs as a Windows desktop app built with Tauri, with optional cloud sync.

## Features

- Time-block schedule with weekly templates, Today mode and gap suggestions
- XP, levels, streaks, crates and rewards
- Daily and weekly quests with a stats panel
- Focus timer that logs focused minutes toward your quests
- Music page with local files and online search
- Calendar events, to-dos and notes
- Week Review with insights and iCalendar export
- Backups you can create, restore and delete
- Cloud sync with Google or Discord sign-in, or a local account
- Tray icon, run in background and open at login
- Changelog shown after each update
- Automatic updates in installed builds

## Download

Get the latest installer from the [latest release](https://github.com/l3gitfoxy/momento/releases/latest) page. Installed builds check for updates when they start.

Windows 10 and 11 only.

## Getting started (for developers)

### Requirements

- Node.js 20 or newer
- Rust, from [rustup.rs](https://rustup.rs)
- Visual Studio Build Tools with the **Desktop development with C++** workload
- WebView2 runtime (already included in Windows 10 and 11)

### Run the app

1. Install the packages:

   `npm install`

2. Build the bundled account server:

   `npm run build:server`

3. Start the app in development mode:

   `npm start`

No signing key is needed for any of these steps.

### Run the account server on its own

The desktop app is Windows only, but the account server runs anywhere Node.js 20 or newer is installed:

`node server/server.js`

It listens on `127.0.0.1:8787` by default.

## Testing

Run the test suite:

`npm test`

It covers the account server and the consistency checks for versions, changelog and synced data.

## Changelog

The changelog has one source: `docs/CHANGELOG.md`. After editing it, regenerate the in-app changelog and release notes:

`npm run changelog`

The build and release scripts run this automatically.

## Building the installer

`npm run build:win`

The installer is written to `src-tauri\target\release\bundle\nsis\`.

## Project layout

| Path | What it is |
|-|-|
| `index.html`, `style.css` | The app screen and styles |
| `src/script.js` | App logic: schedule, XP, quests, focus, music, backups |
| `src/ai-chatbot.js` | The AI planner chat |
| `src/tauri-shim.js` | Bridge between the app and the desktop features |
| `server/server.js` | Local account server: sign-in, sync, music search, AI, offline sync |
| `src-tauri/` | Rust shell, window, tray, backups, updater and build config |
| `scripts/` | Build and changelog helper scripts |
| `tests/` | Automated tests |
| `docs/CHANGELOG.md` | Full version history |
| `docs/Privacy-Policy.md` | Privacy policy |

## Your data

- **Local accounts** are stored in `C:\Momento\users.json`.
- **Backups** are saved to `C:\Momento\backup`, one folder per account. You can also download a backup from Settings and restore it on any device.
- **Cloud sync** with Google or Discord is optional. Local accounts work without it.

## Contributing

Contributions are welcome. Fork the repo, create a branch, make your changes, and open a pull request. You do not need a signing key to build or test.

## License

Apache License 2.0. See [LICENSE](LICENSE).

## Notes

- The desktop app bundles the account server, so Node.js does not need to be installed to run Momento.
