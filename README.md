# Momento

Momento is a gamified daily planner. Plan your day in time blocks, earn XP, level up, open crates, finish quests, and track focus sessions. It runs as a Windows desktop app built with Tauri, with optional cloud sync.

## Features

- Time-block schedule with weekly templates, Today mode and gap suggestions
- XP, levels, streaks, crates and rewards
- Daily and weekly quests with a stats panel
- Focus timer that logs focused minutes toward quests
- Music page with local files and online search
- Calendar events, to-dos and notes
- Week Review with insights and iCalendar export
- Backups you can create, restore and delete
- Cloud sync with Google or Discord sign-in, or a local account
- Tray icon, run in background and open at login
- Changelog shown after each update
- Automatic updates in installed builds

## Download

Get the installer from the Releases page. Installed builds check for updates when they start.

## Development setup

You need:

- Node.js LTS (version 20 or newer)
- Rust, from rustup.rs
- Visual Studio C++ Build Tools (accept the C++ workload during install)
- WebView2 runtime (already installed on Windows 10 and 11)

Then run these steps in the project folder:

1. Install the packages:

   `npm install`

2. Build the bundled account server. This creates `src-tauri\binaries\momento-server-x86_64-pc-windows-msvc.exe`:

   `npm run build:server`

3. Start the app in development mode:

   `npm start`

No signing key is needed for any of these steps.

## Building the installer

Run:

`npm run build:win`

The installer is written to `src-tauri\target\release\bundle\nsis\`.

## Project layout

| Path | What it is |
|-|-|
| `index.html`, `style.css` | The app screen and styles |
| `src/script.js` | The app logic: schedule, XP, quests, focus, music, backups |
| `src/ai-chatbot.js` | The AI planner chat |
| `src/tauri-shim.js` | Bridge between the app and the desktop features |
| `server/server.js` | Local account server: sign-in, sync, music search, AI, offline sync |
| `src-tauri/` | Rust shell, window, tray, backups, updater and build config |
| `src-tauri/tauri.release.conf.json` | Extra settings used only by release builds |
| `scripts/` | Build helper scripts |
| `docs/CHANGELOG.md` | Full version history |
| `.github/workflows/release.yml` | Builds and publishes releases |


## Backups

Backups are saved to `C:\Momento\backup`, one folder per account. You can also download a backup file from Settings and restore it later on any device.


## Contributing

Fork the repo, make your changes, and open a pull request. You do not need a signing key to build or test your changes.

## Notes

- Windows only. The installer targets Windows 10 and 11.
- The desktop app runs the account server as a bundled program, so it does not need Node.js installed to run.
