# Stilltime

A photo-led Pomodoro timer for a second screen. The Mac menu bar shows the same countdown as the fullscreen window. The Windows and Linux desktop versions provide tray controls, and the web version works on phones.

## Download

Download the archive for your computer from [GitHub Releases](https://github.com/SarKerson/Stilltime/releases/latest). Choose **darwin-arm64** for an Apple silicon Mac, **darwin-x64** for an Intel Mac, **win32-x64** for Windows, or **linux-x64** for Linux.

![Stilltime showing a Weekly task below the 25-minute timer, with music controls and the Pacific dusk backdrop](docs/stilltime.png)

## Run from source

Install Node.js 22.12 or later. From this directory, run

```sh
npm ci
npm start
```

Select **Start focus**. Use **Space** to pause or resume. Move the window to the display of your choice and press **F** to enter fullscreen. Move the pointer, touch the screen, or use the keyboard to bring back the controls. **Esc** leaves fullscreen.

On Mac and Windows, closing the window leaves the timer in the menu bar or tray. Choose **Open Stilltime** to bring it back or **Quit Stilltime** to exit. For independent fullscreen desktops on two Mac displays, enable **System Settings → Desktop & Dock → Mission Control → Displays have separate Spaces**. [Apple’s display settings](https://support.apple.com/en-gb/guide/mac-help/mchlp1119/mac)

## Make it yours

- Select the backdrop name in the bottom-right corner to choose a landscape or load a personal JPEG, PNG or WebP. You can also drop a photo onto the window. Stilltime stores the image locally and adjusts the clock and phase text to the photo behind each one.
- Open **Timer settings** to adjust focus, short break and long break lengths. The defaults are 25, 5 and 15 minutes. Every fourth completed focus session earns a long break. Each phase waits for you to start it.
- Use the speaker button to toggle the completion chime. A sleeping device or suspended mobile browser can delay the sound. The countdown catches up when you return.

## Browser and mobile

Run the local server with Node.js. It uses the files in `web/` directly.

```sh
npm run web
```

Open [Stilltime on localhost](http://127.0.0.1:4173/). To preview on a phone connected to the same network, run the command below and open the printed network address on the phone.

```sh
npm run web -- --host 0.0.0.0 --port 4173
```

For an installable phone version, serve the contents of `web/` together on an HTTPS static host. The first online visit caches the app and its built-in landscapes for offline use. Installation and offline caching require HTTPS or a loopback address on the device. A plain HTTP network address supports a live preview. [PWA installation requirements](https://developer.mozilla.org/en-US/docs/Web/Progressive_web_apps/Guides/Making_PWAs_installable)

- **iPhone or iPad** — Open the HTTPS site in Safari. Choose **Share → Add to Home Screen**, enable **Open as Web App** if shown, then tap **Add**. [Apple’s installation guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27)
- **Android** — Open the HTTPS site in Chrome and choose **Install app** or **Add to Home screen** from its menu.

Photos, preferences and the timer stay in the current browser profile or desktop app. Each device keeps its own sessions.

## Build a desktop package

On the target operating system, run

```sh
npm ci
npm test
npm run pack
```

The build uses the host operating system and CPU architecture and writes the runnable app and archive to `dist/`.

| Build host | Output | Launch |
| --- | --- | --- |
| macOS | ZIP containing `Stilltime.app` | Unzip, move the app to Applications and open it. Builds are ad-hoc signed and unnotarized. If Gatekeeper blocks a downloaded copy, use the local build instructions above. |
| Windows | ZIP containing the app folder | Extract the entire folder, then run `Stilltime.exe`. |
| Linux | Compressed tar archive containing the app folder | Extract the archive and run the included `Stilltime` executable. |

To verify the native window, timer persistence and fullscreen behavior in a graphical desktop session, run `node desktop/smoke.js`.

On GitHub, the **Desktop builds** workflow can be started manually or by pushing a version tag such as `v1.0.0`. The workflow builds for Apple silicon, Intel Mac, Windows x64 and Linux x64. Open a completed workflow run and download the matching package under **Artifacts**.

## Photo library and clock appearance

Open **Backdrops** to add several JPEG, PNG or WebP files together. Select a thumbnail to switch, use the star to move favorites to the front, or delete a photo from this device. Removing the selected photo restores Pacific dusk. **Next photo after focus** cycles through imported photos in import order.

Expand **Clock appearance** to choose the font, size, weight and ink for the current backdrop. Auto samples each label separately. The color circles suggest shades from the clock area. Fonts are bundled for offline use under the SIL Open Font License. See the license files in `web/fonts`. Your library and appearance settings stay in local browser or desktop storage. Clearing that storage removes them.

## Weekly in the desktop app

1. Open **Weekly** in the top toolbar and choose your local Obsidian vault root. Stilltime looks for `Journal/weekly/Weekly Review YYYY-MM-Www.md`, for example `Weekly Review 2026-10-W42.md`. Use one file per ISO week. The month and year follow the creation date in the Weekly template.
2. Put ordinary Markdown checkboxes under `## Log`. Stilltime reads nested tasks, ignores fenced queries and excludes `#tmp`. A due date such as 📅 2026-10-22 determines the week. Undated tasks stay in their source week and appear folded in later weeks. The week header returns to the current week.
3. Select a task before starting focus. Finishing the timer records a session. To mark the task done, click its circle in Weekly. This edits the original checkbox, including in older notes. Use Obsidian for recurring tasks, custom statuses and advanced Tasks rules. No plugin or Daily Notes setup is required.
4. Press **Cmd/Ctrl + K** to capture a single line without pausing. **+ Inbox** writes to `### Inbox` under the current week's Log, even when browsing another week. If the weekly file is missing, create it in Obsidian with a Log heading, then click **Retry save** in Weekly. Pending items are kept locally per vault.
5. Expand the time total to review focus by task. Select **Last 7 days** for a rolling view. Pauses and breaks are excluded. Resetting keeps the time already spent. History and task labels are stored with the timer in the app profile and survive removal of the original task.

Stilltime checks the on-disk note before replacing it. Save edits in Obsidian before writing from Stilltime. Refresh after conflicts. Add unique Obsidian block IDs such as `^reading-1` to distinguish identical tasks and retain history when renaming a task in the same note. Without IDs, moving or renaming a task may start a separate history. A source link opens the block when available, otherwise the Log section. The web and mobile versions provide the timer and photo controls independently of the vault.

## Music

Select the music note in the toolbar. Closing the music panel keeps playback running. The timer's speaker button controls the completion chime independently.

- **Local playlists** — enter an optional name, then select **Import local music** or drop multiple audio files. Click a track to play it. Use **Repeat all** (default), **Repeat one**, or **Play once**. The player has seeking, volume and previous/next controls. Select **New playlist** for another list, or **Add tracks** to extend the selected one.
- **M3U / M3U8** — select one UTF-8 playlist and its audio files together. Stilltime matches filenames in order. It cannot read other files from disk or fetch remote streams listed in an M3U. Use unique filenames.
- **Storage** — local tracks are copied into IndexedDB for offline use. Removing tracks or playlists only deletes those copies. Clearing app or browser storage removes them too. Codec support depends on the device. Try standard MP3 or WAV files. Encrypted downloads such as NCM are unsupported.
- **NetEase Cloud Music** — paste a full playlist link such as `https://music.163.com/#/playlist?id=3778678` or its numeric ID. Expand short links first. Stilltime saves the playlist reference. On desktop, adding or selecting it opens the official player in a separate sandboxed window. On the web, choose **Open player**. Use the NetEase controls for playback. The service can limit the track list and playback by track, account or region. **Open NetEase** opens the full playlist on the website. Online songs are not downloaded or included in local repeat modes.

The standard browser and desktop smoke tests use generated WAV tones to check playback. Set `STILLTIME_NETEASE_SMOKE=1` for the optional desktop check of the live public playlist and isolated player window. That check requires network access and verifies track listing only.
