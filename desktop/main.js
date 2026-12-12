import {
  app, dialog, BrowserWindow, ipcMain, Menu, nativeImage, powerMonitor, powerSaveBlocker, protocol, shell, Tray,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createState, formatTime, remainingSeconds, restoreState, transition } from '../web/timer.js';

import { playlistUrl } from '../web/playlist.js';
import { track } from '../web/week.js';
import { workspace } from './workspace.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.join(directory, '../web');
const icons = path.join(directory, 'icons');
const startUrl = 'stilltime://app/index.html';
const mac = process.platform === 'darwin';
const linux = process.platform === 'linux';
const phaseNames = { focus: 'Focus', short: 'Short break', long: 'Long break' };

let window;
let tray;
let state;
let savePath;
let quitting = false;
let lastCaption = '';
let displayBlocker;

app.setName('Stilltime');
app.commandLine.appendSwitch('lang', 'en-US');
protocol.registerSchemesAsPrivileged([{
  scheme: 'stilltime',
  privileges: { standard: true, secure: true, supportFetchAPI: true },
}]);

async function serveLocalPage(request) {
  const url = new URL(request.url);
  if (url.host !== 'app' || request.method !== 'GET') return new Response(null, { status: 404 });

  let name;
  try {
    name = decodeURIComponent(url.pathname).slice(1) || 'index.html';
  } catch {
    return new Response(null, { status: 400 });
  }
  if (name.split('/').includes('..') || /[\\:\0]/.test(name) || path.isAbsolute(name)) {
    return new Response(null, { status: 403 });
  }

  try {
    const data = await fs.promises.readFile(path.join(webRoot, name));
    const types = {
      '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
      '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
      '.ico': 'image/x-icon', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json',
      '.webmanifest': 'application/manifest+json',
    };
    return new Response(data, { headers: {
      'Content-Type': types[path.extname(name)] ?? 'application/octet-stream',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; media-src 'self' blob: data:; object-src 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff',
    } });
  } catch {
    return new Response(null, { status: 404 });
  }
}

function persist() {
  try {
    fs.writeFileSync(savePath + '.tmp', JSON.stringify(state), { mode: 0o600 });
    fs.renameSync(savePath + '.tmp', savePath);
  } catch (error) {
    console.error('Unable to save the timer.', error);
  }
}

function loadTimer() {
  savePath = path.join(app.getPath('userData'), 'timer.json');
  try {
    const raw = JSON.parse(fs.readFileSync(savePath, 'utf8'));
    const now = Date.now();
    const before = restoreState(raw, -Infinity);
    before.history = Array.isArray(raw.history) ? raw.history.filter(entry =>
      Number.isSafeInteger(entry?.start) && Number.isSafeInteger(entry.end) &&
      entry.end > entry.start && entry.end - entry.start <= 180 * 60000) : [];
    before.task = typeof raw.task?.id==='string' && typeof raw.task.title==='string' ? raw.task : null;
    return track(before, transition(before, {type:'tick'}, now), now);
  } catch {
    return createState();
  }
}

function showWindow() {
  if (!window || window.isDestroyed()) createWindow();
  if (window.isMinimized()) window.restore();
  window.show();
  window.focus();
}

function toggleFullscreen() {
  const next = !window.isFullScreen();
  window.setFullScreen(next);
  return next;
}

function syncDisplaySleep(fullscreen = window?.isFullScreen()) {
  const keepAwake = state.status === 'running' && window && !window.isDestroyed() &&
    window.isVisible() && !window.isMinimized() && fullscreen;
  if (keepAwake && displayBlocker === undefined) {
    displayBlocker = powerSaveBlocker.start('prevent-display-sleep');
  } else if (!keepAwake && displayBlocker !== undefined) {
    powerSaveBlocker.stop(displayBlocker);
    displayBlocker = undefined;
  }
}

function menuForTray() {
  const time = formatTime(remainingSeconds(state, Date.now()));
  const actionLabel = { ready: 'Start', running: 'Pause', paused: 'Resume' }[state.status];
  return Menu.buildFromTemplate([
    { label: phaseNames[state.phase] + '  ' + time, enabled: false },
    { label: actionLabel + ' ' + phaseNames[state.phase].toLowerCase(), click: () => update({ type: 'toggle' }) },
    { type: 'separator' },
    { label: 'Open Stilltime', click: showWindow },
    { label: 'Quit Stilltime', click: () => app.quit() },
  ]);
}

function refreshTray(now) {
  if (!tray) return;
  const time = formatTime(remainingSeconds(state, now));
  const title = (state.status === 'paused' ? 'Ⅱ ' : '') + time;
  const caption = 'Stilltime · ' + phaseNames[state.phase] + ' · ' + title + ' · ' + state.status;
  if (caption === lastCaption) return;
  lastCaption = caption;
  if (mac) tray.setTitle(title, { fontType: 'monospacedDigit' });
  tray.setToolTip(caption);
  // AppIndicator hosts render the attached menu instead of delivering a click.
  if (linux) tray.setContextMenu(menuForTray());
}

function update(action) {
  const now = Date.now();
  const before = state;
  state = transition(state, action, now);
  if (action.type === 'bind') {
    if (state.phase === 'focus' && state.status !== 'ready') {
      if (action.task) throw Error('Finish or reset this focus before switching tasks.');
      // Close the old segment without restarting the countdown.
      const remaining = state.status === 'running' ? (state.deadline-now)/1000 : state.remaining;
      state = {...state, remaining};
    }
    state = {...state, task:action.task};
  }
  if (state !== before) state = track(before, state, now);
  if (state !== before) {
    syncDisplaySleep();
    persist();
    if (window && !window.isDestroyed()) window.webContents.send('timer:state', state);
    if (before.status === 'running' && before.deadline <= now && before.settings.sound) {
      if (window && !window.isDestroyed() && !window.webContents.isCrashed()) {
        window.webContents.send('timer:chime');
      } else {
        shell.beep();
      }
    }
  }
  refreshTray(now);
  return state;
}

function createTray() {
  const asset = mac ? 'timerTemplate.png' : (linux ? 'stilltime.png' : 'stilltime.ico');
  const image = nativeImage.createFromPath(path.join(icons, asset));
  if (mac) image.setTemplateImage(true);
  tray = new Tray(image);
  if (!linux) {
    const openMenu = () => {
      update({ type: 'tick' });
      tray.popUpContextMenu(menuForTray());
    };
    tray.on('click', openMenu);
    tray.on('right-click', openMenu);
  }
  refreshTray(Date.now());
}

function createWindow() {
  window = new BrowserWindow({
    width: 1080, height: 700, minWidth: 340, minHeight: 370,
    title: 'Stilltime', backgroundColor: '#28393f', show: false,
    icon: path.join(icons, 'stilltime.png'), autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(directory, 'preload.cjs'), sandbox: true, contextIsolation: true,
      nodeIntegration: false, autoplayPolicy: 'no-user-gesture-required',
    },
  });
  window.once('ready-to-show', () => window.show());
  window.on('close', event => {
    if (!quitting && !linux) {
      event.preventDefault();
      window.hide();
    }
  });
  window.on('closed', () => { closePlayer(); window = undefined; });
  for (const event of ['hide', 'minimize', 'closed', 'leave-full-screen']) {
    window.on(event, () => syncDisplaySleep(false));
  }
  for (const event of ['show', 'restore']) window.on(event, () => syncDisplaySleep());
  window.on('enter-full-screen', () => syncDisplaySleep(true));
  window.on('enter-full-screen', () => window.webContents.send('window:fullscreen-changed', true));
  window.on('leave-full-screen', () => window.webContents.send('window:fullscreen-changed', false));
  window.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && window.isFullScreen()) {
      event.preventDefault();
      window.setFullScreen(false);
    }
  });
  window.webContents.on('will-navigate', event => event.preventDefault());
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.loadURL(startUrl);
}

// NetEase requires first-party storage. Keep remote content out of the
// timer renderer and its privileged preload, including the vault bridge.
let player;
function closePlayer() {
  if (player && !player.isDestroyed()) player.destroy();
  player = undefined;
}

function showPlayer(id) {
  const target = playlistUrl(id, true);
  if (player && !player.isDestroyed() && player.webContents.getURL() === target) {
    if (player.isMinimized()) player.restore();
    player.show();
    return;
  }
  closePlayer();
  const remote = new BrowserWindow({
    title: '网易云音乐', width: 400, height: 520, minWidth: 310, minHeight: 350,
    autoHideMenuBar: true, parent: window,
    webPreferences: {
      partition: 'stilltime-netease', sandbox: true, nodeIntegration: false, contextIsolation: true,
    },
  });
  player = remote;
  const contents = remote.webContents;
  contents.session.setPermissionRequestHandler((_wc, _permission, reply) => reply(false));
  contents.session.setPermissionCheckHandler(() => false);
  const blockDownload = event => event.preventDefault();
  const session = contents.session;
  session.on('will-download', blockDownload);
  remote.once('closed', () => session.off('will-download', blockDownload));
  contents.setWindowOpenHandler(() => ({ action:'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
  contents.on('will-redirect', event => event.preventDefault());
  remote.on('closed', () => {
    if (player === remote) player = undefined;
  });
  return remote.loadURL(target).catch(() => {
    if (player !== remote) return;
    closePlayer();
    throw Error('NetEase is unavailable. Try opening the playlist in your browser.');
  });
}

function registerBridge() {
  const weekly = workspace({
    directory:app.getPath('userData'),
    choose:async () => (await dialog.showOpenDialog(window, {
      title:'Choose Obsidian vault', properties:['openDirectory'],
    })).filePaths[0],
    open:uri => shell.openExternal(uri),
    notify:() => window?.webContents.send('weekly:changed'),
    select:(task, only) => {
      if (!only || state.task?.id === only) update({type:'bind',task});
    },
  });
  const commands = {
    'weekly:action': weekly,
    'music:player': showPlayer,
    'music:stop': closePlayer,
    'music:open': id => shell.openExternal(playlistUrl(id)),
    'timer:get': () => update({ type: 'tick' }),
    'timer:dispatch': action => {
      if (!['toggle', 'reset', 'settings', 'tick'].includes(action?.type)) {
        throw new Error('Unsupported timer action.');
      }
      return update(action);
    },
    'window:toggle-fullscreen': toggleFullscreen,
    'window:fullscreen': () => window.isFullScreen(),
  };
  for (const [channel, command] of Object.entries(commands)) {
    ipcMain.handle(channel, (event, ...args) => {
      if (event.sender !== window?.webContents || event.senderFrame !== window.webContents.mainFrame ||
          event.senderFrame.url !== startUrl) throw new Error('Unknown app window.');
      return command(...args);
    });
  }
}

function createAppMenu() {
  // Keep native editing shortcuts, particularly in duration inputs on macOS.
  const quit = { label: 'Quit Stilltime', accelerator: 'CmdOrCtrl+Q', click: () => app.quit() };
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: mac ? 'Stilltime' : 'File', submenu: [
      { label: 'Open Stilltime', click: showWindow }, { type: 'separator' }, quit,
    ] },
    { label: 'Edit', submenu: [
      { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
      { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' },
    ] },
    { label: 'View', submenu: [
      { label: 'Toggle Full Screen', accelerator: mac ? 'Ctrl+Command+F' : 'F11', click: toggleFullscreen },
    ] },
    ...(mac ? [{ role: 'windowMenu' }] : []),
  ]));
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (app.isReady()) showWindow(); });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { if (linux) app.quit(); });
  app.on('activate', () => { if (state) showWindow(); });
  app.whenReady().then(() => {
    protocol.handle('stilltime', serveLocalPage);
    state = loadTimer();
    // Recover an elapsed phase once, even when the app remained closed overnight.
    persist();
    registerBridge();
    createAppMenu();
    createTray();
    createWindow();
    powerMonitor.on('resume', () => update({ type: 'tick' }));
    setInterval(() => update({ type: 'tick' }), 250).unref();
  });
}
