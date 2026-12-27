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
* Content Security Policy added; task names are escaped before display
* Larger saves are allowed (up to 20 MB)
* Electron code removed; the release workflow no longer deletes an existing release
