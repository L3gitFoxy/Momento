# Momento Changelog

# Momento v10.3.6

### For you
* Music starts and pauses the moment you press play
* The quests button shows new rewards as soon as they are ready
* Personal AI can open XP Boosters, the Timeline and Progress
* Buttons respond to presses with a quick squash
* Clearer previous and next buttons on the now-playing bar

# Momento v10.3.5

### For you
* The library list shows the shuffled order, so you can see the whole library reshuffle

# Momento v10.3.4

### For you
* **The volume slider no longer jumps.** The slider sets the player's own volume and the volume mixer scales it, so the slider stays under your mouse while you drag
* **The volume mixer can't push music past the browser's maximum.** Settings above 100% give a louder result only up to full volume
* **Music no longer stops.** A volume setting that was too high used to halt playback until you restarted the app
* **Pause and resume.** The play button picks a paused song up where it stopped, instead of starting it over
* **Skipped tracks.** A file that can't be played is skipped with a message, and the library keeps going
* **Shuffle reworked.** Shuffle mixes the whole library into a new order and plays it top to bottom. With repeat on, the library is reshuffled at the end of each pass
* **Next and previous buttons.** They sit in the library and in the now-playing bar. Previous restarts the song if you are more than 3 seconds in

### Fixes
* Removing a track above the one playing no longer points the player at the wrong track

# Momento v10.3.3

### For you
* **Merging local data is now confirmed first.** When you move a local account online, Momento shows the online account you signed in to and waits for you to confirm before merging anything
* Bug fixes and stability improvements

### Security and maintenance
* The cloud sync library is pinned to an exact version and checked with an integrity hash, so the app only runs the exact file that was reviewed
* The release build uses a pinned build action, so a change upstream cannot alter release builds
* The test suite runs with `npm test`, and the tests now check that every synced field is saved and loaded
* Version numbers, cache markers and the changelog are updated together

# Momento v10.3.2

### For you
* **Focus minutes count toward focus quests while the timer runs**, not only when you pause
* **Shuffle** next to Repeat in your library. Repeat now only loops back to the first track at the end of the list
* **Account switcher** in the profile menu: merge your local data into an online account, or your online data into a local account (create one if you need to)
* **Recurring routine** now saves and reloads correctly
* **Accounts are protected**: if the accounts file can't be read, saves pause and a copy is kept instead of overwriting anything
* Bug fixes and stability improvements

### Security and maintenance
* Sessions expire after 30 days, and session tokens are no longer stored in plain text
* The local server only accepts connections from this computer, and only the app's own files are served
* Task names are escaped before they are shown
* Larger saves are allowed (up to 20 MB)
* Electron code removed; the release workflow no longer deletes an existing release

# Momento v10.3.1

### For you
* **Sign-in stays in the app.** Signing in with Google no longer sends you to the website; you come back to Momento signed in
* **Links open in your browser.** The website, GitHub and other pages open outside the app
* Bug fixes and stability improvements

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

# Momento v10.2.0

### For you
* **Focus timer lengths** — click the timer to pick **17 / 3** (Quick sprint), **25 / 5** (Classic) or **50 / 10** (Deep work). The two extra modes unlock through the rank rewards
* **Fixed the Focus+ rank reward** — it promised extra timer lengths but never actually did anything
* **Ten new multi-hue themes** — Vaporwave, Cyberpunk, Solar, Lagoon, Molten, Borealis, Inferno, Arctic, Solstice and Prism. Each carries its own four-colour palette instead of being another shade of one colour
* **Themes can now define their own extra hues**, so the futuristic UI really uses multiple colours instead of hue rotations of one
* **New Celestial rank tier** (10 levels) so the best themes have a home — levels 1 to 50 keep their old numbers
* Better themes now unlock at higher tiers
* Bug fixes and stability improvements

# Momento v10.1.1

### For you
* **Repeat button in Your library** — the local track list loops back to the first track instead of stopping at the end
* **Focus timer no longer jumps into a break after a long absence** — a session that ran out while you were away now ends cleanly instead of silently flipping phase
* **Quest tracker is now truly all-time** — quests that run out without being claimed count as *missed* instead of vanishing, and new quests are no longer handed out multiple times a day or in the middle of a week
* **Focus stats fixed** — a day with 0 minutes now shows no bar at all, instead of looking half as tall as a 30-minute day
* **AI system prompt fixed** — "Reset to default" now really gives you the default, and the prompt explains how the app is laid out (time blocks live in the week planner, the calendar is for events, and so on)
* **Weekly review remade** — it now covers the last 7 days ending today, leaves out days that have not happened yet, can show **several best and several worst days**, and no longer compares against older weeks
* Bug fixes and stability improvements

# Momento v10.1.0

### For you
* **New and improved walk-through tutorial** — a spotlight tour that walks you through the *real* app: it dims everything else, highlights the exact button to press, and waits for you to actually do it before moving on
* **Draggable now-playing bar** — pick it up and drop it anywhere on screen (it remembers where you put it)
* **The volume mixer actually works now** — sliders apply live as you drag them, music and voice can go past 100% (up to 500%), and the now-playing slider respects the mixer setting
* **No more cloud-sync error spam** — saves are bundled together instead of flooding the database, and a busy server retries quietly in the background instead of throwing an error toast every few seconds
* **AI chat memory reliably forgets** — closing the app or the tab always wipes the conversation memory, so the assistant starts fresh every time
* **Quest progress saves properly** — quest state is written and restored correctly, so completed quests no longer disappear
* **Tools sidebar behaves** — it no longer slides open on its own, and it stays put while you use its dropdowns
* **Changelog shower now actually appears** — after you sign in, never over the sign-in screen
* Bug fixes and stability improvements

# Momento v10.0.0

### For you
* **Complete visual overhaul:** emojis replaced with Google Material Symbols icons, redesigned UI throughout
* **Redesigned to-dos, focus timer, and settings pages**
* **Added undo feature (Ctrl+Z)** for destructive actions
* **Added AI memory feature** (personal AI remembers your chat within a session)
* **Added weekly recurring preset mode** (auto-applies your preset each new week)
* Bug fixes and stability improvements

# Momento v9.5.0

### For you
* **Blocks now reset at week start:** completed blocks uncheck when the new week begins (Sunday → Monday), while your XP is kept
* **Automatic backups:** Momento quietly creates restore points every X days/weeks/months (your choice), and deletes backups older than Y days/weeks/months — found in Settings > Automatic backups
* **Preset apply choice:** when applying a week or single-day preset on a day with checked blocks, a toast asks whether to apply for the rest of the day/week or cleanly reset and apply for the whole day/week

# Momento v9.4.2

### For you
* Deleting a completed block only revokes its XP when the block is from today
* Delete toast now shows the actual XP revoked instead of 0
* XP is recorded with the day it was earned, so revocation uses the real calendar date

# Momento v9.4.1

### For you
* **Restore points** in Settings, name a backup, save under `Momento/backup` for **this account only**
* Restore only works for that same account; other profiles cannot see or apply them
* **Completed blocks stay checked**, no unchecking, no AI uncheck
* **Applying a week or preset no longer removes XP**; completed blocks are kept when schedules change
* **Focus timer** keeps running when you leave Focus & Music, minimize, or tray (confirm to keep or stop on close)
* Focus quest minutes tick while the timer runs
* Quest XP scales higher as your rank goes up
* Daily / weekly quests only refresh at day / week end
* Premium themes (Glacier, Ember, Toxic, Royal, Blood Moon, Matrix) sit later on the reward chain
* Safer login: empty server data cannot wipe local progress

### From v9.4.0
* Today Mode (Done / Snooze / Skip / focus lock / day recap)
* Recovery plan for slipped flexible blocks
* Daily & weekly quests
* Single-instance app
* Theme polish across settings, FABs, footer, update card

***
## v9.4.0
* Today Mode, recovery plan, quests, single-instance, theme polish

## v9.3.1
* To-do delete lock near due date, half-XP late fix, cleaner AI week builder
