# Stilltime

A photo-led Pomodoro timer for a second screen. The Mac menu bar shows the same countdown as the fullscreen window. The Windows and Linux desktop versions provide tray controls, and the web version works on phones.

## Download

Download the archive for your computer from [GitHub Releases](https://github.com/SarKerson/Stilltime/releases/latest). Choose **darwin-arm64** for an Apple silicon Mac, **darwin-x64** for an Intel Mac, **win32-x64** for Windows, or **linux-x64** for Linux.

![Stilltime with the Pacific dusk backdrop](docs/stilltime.png)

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
