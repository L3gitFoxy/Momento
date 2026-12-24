# Momento v10.3.0

### Desktop app
* **Momento is now a Tauri app.** It's a lighter Windows installer built on a Rust shell, replacing Electron
* **The local server runs as a bundled sidecar**, so accounts, cloud sync, music, the AI planner and offline sync all work as before
* **Tray icon, run in background, open at login and single-instance support** rebuilt for Tauri
* **Backups** (create, restore and delete) work in the desktop app, in the same folder and file format as before
* **Auto-updates are paused** in this release while the Tauri updater is set up. Check GitHub for new versions

### For you
* **Block focus sessions use the time left in the block**, then end with a break (2 minutes for short blocks, 5 for longer)
* **Gap-filling**: suggested blocks for free time today, drawn from your usual tasks and fitted around calendar events
* **Week Review insights**: blocks completed against last week, time per category, and your most productive hours
* **Cloud sync no longer stalls or resets data.** Saves time out cleanly and retry
* **Quests**: the daily roll can't get stuck empty, Show up counts, quest stats show every type you've seen, and claims pay the XP the card shows
* **The changelog now shows after an update for guests as well as signed-in accounts**
* Bug fixes and stability improvements
