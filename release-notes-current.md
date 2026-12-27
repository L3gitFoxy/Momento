# Momento v10.3.3

### For you
* **Merging local data is now confirmed first.** When you move a local account online, Momento shows the online account you signed in to and waits for you to confirm before merging anything
* Bug fixes and stability improvements

### Security and maintenance
* The cloud sync library is pinned to an exact version and checked with an integrity hash, so the app only runs the exact file that was reviewed
* The release build uses a pinned build action, so a change upstream cannot alter release builds
* The test suite runs with `npm test`, and the tests now check that every synced field is saved and loaded
* Version numbers, cache markers and the changelog are updated together
