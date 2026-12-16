# Momento Changelog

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

---

## v9.4.0
* Today Mode, recovery plan, quests, single-instance, theme polish

## v9.3.1
* To-do delete lock near due date, half-XP late fix, cleaner AI week builder
