# Side Quest

A private Windows arcade for your ROMs, emulators, and PC recompilations. React and TypeScript power the interface; Electron handles desktop integration; SQLite keeps the library on your PC.

Browse your collection from the couch with the animated console carousel. Each game card shows play history. Game details bring artwork, clips, household reviews and guide links together.

![The console carousel on the home screen](docs/screenshots/home.png)

| Library | Game details | Settings |
| --- | --- | --- |
| ![The game library with showcase entries](docs/screenshots/library.png) | ![A showcase game's detail page](docs/screenshots/game.png) | ![The general settings tab](docs/screenshots/settings.png) |

## Open the app

Extract the Windows release ZIP to a writable folder and open **Side Quest.exe**. If you downloaded the source, build it using the instructions below. Supply your own games, emulator executables, firmware and background music.

Run **`release/Side Quest/Side Quest.exe`**. Keep the complete `Side Quest` folder together: the executable needs its neighboring runtime files. You can create a Windows shortcut to the executable.

The first launch includes clearly labeled **Showcase** entries to demonstrate the design. They contain artwork and information, not game files, and cannot be played. Hide them under **Settings → General → Hide Showcase Games** whenever you like.

## Add and play a game

1. Rotate the console ring with Left/Right, the D-pad, mouse wheel, or arrow buttons. Select **Open Library** to browse that system. The app checks for its emulator when you select it.
2. Extract the complete emulator distribution into the folder shown on screen, then press **Refresh**. Side Quest recognizes mGBA in `Emulators/GBA`, Snes9x in `Emulators/SNES`, Project64 in `Emulators/N64`, Dolphin in `Emulators/GameCube`, PCSX2 in `Emulators/PS2`, xemu in `Emulators/Xbox`, and Ryujinx in `Emulators/Switch`. Nested release folders are supported. You can also select another executable through **Settings → Emulators**. Configure controller, graphics, and any required BIOS inside the emulator. Launch arguments are one argument per line; `{rom}` is replaced with the game's path. Presets are starting points and may need adjustment for your emulator version.
3. Choose **Add Game**, then select a ROM/disc image or a PC recomp executable. Give it a title, choose the system and emulator where applicable, and import it.
4. Open the game page and press **Play**. The launcher returns when the directly launched process exits and records its session time.

Imports reference existing files by default. For supported single-file ROMs, choose **Copy into my library folder** to make a managed copy on an NTFS drive. To keep a portable collection, put games and portable emulators under your library root before importing. Use **Add Version** on a game page for another installation. Use the file-repair control on an installation to locate a moved game.

## Add a system or emulator

For Wii U, put Cemu in `Emulators/WiiU`. For Nintendo DS, put melonDS in `Emulators/NDS`. For Nintendo Switch, put Ryujinx in `Emulators/Switch`, then add your own keys and firmware inside Ryujinx. Side Quest creates these folders. Open a console in the carousel to see whether its emulator is ready.

Under **Settings → Emulators**, use **Add Emulator** for another executable for an existing console. Use **Add System** for a console of your own. Choose its emulator, enter the game file extensions, and optionally choose a PNG. Side Quest creates the system folders and adds the console to the carousel, sidebar, and game importer. It uses a bundled photograph for recognized console names and a joystick image for other systems. You can select an emulator profile when importing a game.

To remove a profile, select it under **Settings → Emulators** and choose **Remove Emulator**. Games using an identical remaining profile keep working. Otherwise, choose a replacement under the game’s **Manage → Emulator**. Your executable, ROMs and saves stay on disk. You can add the same executable again later.

## Background music and menu sounds

Built-in synthesized tones cover navigation, opening, launching, going back and errors. Sound files in your library’s effects folder replace them.

Drop MP3 files directly into `SideQuestLibrary/Music`, or use **Settings → Audio** to choose a single MP3 or link another folder. Tracks start when the launcher opens, play in filename order, and loop. Music pauses when you switch windows or launch a game. Returning to Side Quest resumes playback unless you paused it yourself.

Music fades out when the launcher loses focus and fades back to your selected volume when you return. Each transition takes about a quarter of a second.

Music and menu effects have separate volume sliders. With a controller, focus a slider and press left or right. Put WAV or MP3 files named `move`, `open`, `launch`, `back`, and `error` in `Music/Effects` and select **Rescan audio**. The move cue covers all four directions. Optional files named `up`, `down`, `left`, or `right` override individual directions.

## Connect game information

In **Settings → Connections**, enter your own IGDB credentials:

1. Create a Twitch developer application at [the Twitch Developer Console](https://dev.twitch.tv/console/apps), using a **Confidential** client type and the full redirect URL `http://localhost:3000` (use `https://localhost` if the form requires HTTPS, then click **Add**).
2. Enter the application's Client ID and Client Secret in Side Quest.
3. Click **Test IGDB connection**. Pending keys are saved first, then Side Quest authenticates and makes a minimal game lookup. This test does not send library titles.
4. On a game page, open metadata matching, search for the title, and choose the correct platform/edition before applying it.

An optional [SteamGridDB key](https://www.steamgriddb.com/profile/preferences/api) enables fallback cover and background artwork when IGDB art is missing and an exact, unambiguous title match exists. IGDB setup details are available in [its API documentation](https://api-docs.igdb.com/).

Credentials are encrypted with Windows-backed Electron safe storage in the app's `Config` folder. They are not stored in the library database or its database backups. Re-enter credentials when moving to a different Windows account or PC.

Downloaded artwork and metadata remain local for offline browsing. Provider lookups, remote links, and online trailers require internet. Manual artwork and text edits are preserved when metadata is refreshed.

## Privacy

Player profiles, game paths, favorites and play history live in a local SQLite database. Anyone with access to the library folder can read the database. Optional provider lookups send game titles and lookup requests to IGDB or SteamGridDB. Twitch handles IGDB authentication. Artwork, trailer and guide hosts receive ordinary network requests when used. Local games work offline. Each household supplies its own provider credentials and follows the provider’s terms.

## Library location and backups

The packaged app defaults to a `SideQuestLibrary` folder beside the executable. **Settings → General → Open Another Library** switches to a different folder; it does not move the old one.

```text
SideQuestLibrary/
  Library/library.sqlite
  Games/{SNES,N64,GameCube,WiiU,PS2,Xbox,GBA,NDS,Switch,PC-Recomps}/
  Emulators/
  BIOS/
  Media/
  Music/Effects/
  Saves/
  Backups/
  Logs/
```

Paths within the library root are stored relatively. Files outside it use absolute paths and need repair if moved. An emulator's own save/config paths may still live elsewhere; the `Saves` folder does not automatically collect them.

**Back Up Database** creates a consistent SQLite snapshot in `Backups`. It excludes artwork, game files, and saves. For a full backup, close Side Quest and copy the complete library folder plus any externally stored games, emulator settings, and saves. If relocating a library, reopen its new location through Settings. To restore a database backup, close the app and restore it as `Library/library.sqlite` into a fresh copy of the library folder, retaining the old copy until verified.

In **Settings → General → Players**, add a name or select the active player. Each player keeps favorites and play history. Household reviews, game files, and emulator saves are shared.

## Controls

Use mouse and keyboard, or directional navigation with arrow keys and Enter/Escape. Standard gamepads use D-pad/stick navigation, A to select, and B to go back. Controller mapping and emulator input remain separate. Fullscreen and reduced motion are available in Settings.

In **Settings → General → Graphics**, use **Theme** to switch between graphite and light gray. The library remembers your selection.

On a standard gamepad, A opens a field or selects an item. Use the D-pad to move, A to confirm a dropdown choice, and B to cancel. LB and RB step through controls in order. Text entry and file selection open controller-friendly dialogs. When using a mouse, file selection uses the Windows picker.

The console ring uses local PNG photographs. See [hardware photo credits](public/art/hardware/Credits.txt) for the original photographers, source pages, and licenses.

## Develop and test

Requires a current Node.js 24 runtime and npm on Windows.

To edit button labels, start in `src/ConsoleOrbit.tsx` for the home screen or `src/App.tsx` for the library. Settings sections live in `src/SettingsDialog.tsx`, `src/EmulatorSettings.tsx`, and `src/AudioSettings.tsx`. Built-in console names, file extensions, and launch arguments live in `electron/builtins.json`. Run `npm run format` after editing or `npm run format:check` to check the layout.

```powershell
npm ci
npm run dev
npm test
npm run build
npm run test:ui
npm run package
```

From the project folder in PowerShell or the VS Code terminal, close the portable app and run `.\sidequest.cmd run package`. Every successful build updates `release/Side Quest/Side Quest.exe` in place. The packager replaces the application files and keeps your adjacent `Config` and `SideQuestLibrary` folders.

Windows Explorer reads the embedded keyring icon and file details from the executable. Edit `author`, `build.productName`, `build.copyright`, and `build.win.icon` in `package.json` to change them for the next package.

`npm start` opens the last built interface. If PowerShell cannot find Node or npm, run `.\sidequest.cmd run dev` for live editing or `.\sidequest.cmd run package` for a new executable. The wrapper also finds the Node runtime bundled with Codex on this PC.

## First-pass limitations

- Metadata/provider behavior is covered by mocked tests; a successful live connection test requires your valid credentials and internet access.
- Emulators must already be configured. Real ROM/recomp compatibility, fullscreen behavior, and controller mappings depend on the applications and hardware used.
- Launch tracking follows the directly launched process. Programs that hand off to another process may need future adapter support.
- No automatic mod installation, cheat application, recomp updates, cloud sync, save isolation, or automatic save backup yet.
- Full external review text and downloadable video previews are not automatically fetched. Available ratings are source-labeled; provider trailers open as online links. Local preview clips can be added manually.
- The app is an unpacked private Windows build rather than a signed installer. Keep its runtime files together.

## Versioning and GitHub releases

The `version` field in `package.json` supplies Settings, Windows file properties and the release archive name. The first release is **v0.1.0**. To increment the patch version and update the lockfile, run the following before building. You choose when to commit and tag it.

```powershell
.\sidequest.cmd version patch --no-git-tag-version
```

Review the initial staged files with `git diff --cached --stat`, then commit and push the source to an empty GitHub repository. Keep personal content under the library directories above. Git ignores portable installations, ROMs, databases, credentials, BGM, menu sound files and compiled builds.

To prepare a downloadable build, use a clean checkout of the tested commit on Windows. Run `npm ci`, `npm test`, and `npm run release:zip`. In this workspace the packaging command is `.\sidequest.cmd run release:zip`. It archives a fresh runtime and app under `release/`. Your personal installation, ROMs, settings, emulator programs and background music stay outside the ZIP.

On GitHub, select **Releases → Draft a New Release**. Tag the tested commit with the matching version, such as `v0.1.0`, attach the Windows ZIP and publish. GitHub also provides source archives for the tag. [GitHub release guide](https://docs.github.com/en/repositories/releasing-projects-on-github/managing-releases-in-a-repository)

## Rights and credits

Side Quest. © 2026 Cellulite. All rights reserved. The original launcher is available for personal builds and use under the [Side Quest terms](LICENSE.txt). Third-party software, console photographs, trademarks, audio and game content retain their own rights and licenses. Hardware photo credits identify each source, license and modification. Private showcase cover downloads are excluded from Git and the Windows release ZIP.

For a credit correction or removal, send Cellulite the affected filename, source, and requested change through [Side Quest Issues](https://github.com/Cellulite/side-quest/issues).
