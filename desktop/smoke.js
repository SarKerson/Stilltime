import {musicSmoke} from '../tests/music-smoke.js';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';
import { weekOf } from '../web/week.js';
import { createState } from '../web/timer.js';

const project = path.resolve(fileURLToPath(new URL('../', import.meta.url)));
const packaged = process.env.STILLTIME_EXECUTABLE;
const executablePath = packaged || (await import('electron')).default;
const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'stilltime-desktop-smoke-'));
const launch = () => electron.launch({
  executablePath,
  args: [...(packaged ? [] : [project]), '--user-data-dir=' + profile],
});
let application;
try {
  // Exercise completion in a hidden window without waiting a full focus session.
  const fixture = { ...createState(), status: 'paused', remaining: 6 };
  const savePath = path.join(profile, 'timer.json');
  await fs.writeFile(savePath, JSON.stringify(fixture));
  application = await launch();
  application.context().setDefaultTimeout(12000);
  const page = await application.firstWindow({ timeout: 12000 });
  await page.waitForURL('stilltime://app/index.html');
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    if (!window.isVisible()) return new Promise(resolve => window.once('show', () => resolve()));
  });
  const snapshot = await page.evaluate(() => window.focusDesktop.getState());
  assert.equal(snapshot.status, 'paused');
  assert.equal(snapshot.remaining, 6);
  const modules = await page.evaluate(async () => {
    const { createState } = await import('./timer.js');
    return { phase: createState().phase, secure: isSecureContext, storage: !!indexedDB };
  });
  assert.deepEqual(modules, { phase: 'focus', secure: true, storage: true });

  await application.evaluate(({ Tray, powerSaveBlocker }) => {
    const setToolTip = Tray.prototype.setToolTip;
    Tray.prototype.setToolTip = function (text) {
      globalThis.smokeTray = this;
      return setToolTip.call(this, text);
    };
    // Capture the menu built on click without opening a blocking OS popup in CI.
    Tray.prototype.popUpContextMenu = menu => { globalThis.smokeMenu = menu; };
    const start = powerSaveBlocker.start.bind(powerSaveBlocker);
    powerSaveBlocker.start = type => {
      globalThis.smokeBlocker = start(type);
      return globalThis.smokeBlocker;
    };
  });
  await page.getByRole('button', { name: 'Enter fullscreen' }).click();
  await page.waitForFunction(() => window.focusDesktop.isFullscreen());
  await page.getByRole('button', { name: 'Exit fullscreen' }).waitFor();
  await page.evaluate(() => {
    window.smokeChimes = 0;
    window.focusDesktop.onChime(() => { window.smokeChimes += 1; });
  });
  await page.getByRole('button', { name: 'Resume', exact: true }).click();
  await page.getByRole('button', { name: 'Pause', exact: true }).waitFor();
  const awake = () => application.evaluate(({ powerSaveBlocker }) =>
    powerSaveBlocker.isStarted(globalThis.smokeBlocker));
  assert.equal(await awake(), true);
  if (process.platform !== 'linux') {
    const paused = await application.evaluate(() => {
      globalThis.smokeTray.emit('click');
      const menu = globalThis.smokeMenu;
      const pause = menu.items.find(item => item.label === 'Pause focus');
      pause.click();
      return menu.items[0].label;
    });
    assert.match(paused, /Focus\s+00:0[1-6]/);
    assert.equal((await page.evaluate(() => window.focusDesktop.getState())).status, 'paused');
    if (process.platform === 'darwin') {
      assert.match(await application.evaluate(() => globalThis.smokeTray.getTitle()), /^Ⅱ 00:0[1-6]$/);
    }
    assert.equal(await awake(), false);
    await application.evaluate(() => {
      globalThis.smokeTray.emit('click');
      globalThis.smokeMenu.items.find(item => item.label === 'Resume focus').click();
    });
    assert.equal(await awake(), true);
  }
  await page.evaluate(() => window.focusDesktop.onFullscreen(value => { window.smokeFullscreen = value; }));
  await application.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.focus();
    window.webContents.focus();
    window.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' });
    window.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' });
  });
  await page.waitForFunction(() => window.smokeFullscreen === false, undefined, { timeout: 10000 });
  assert.equal(await awake(), false);
  if (process.platform !== 'linux') {
    const hidden = await application.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows()[0];
      window.close();
      return !window.isDestroyed() && !window.isVisible();
    });
    assert.equal(hidden, true);
  }
  await page.waitForFunction(() => window.smokeChimes === 1, undefined, { polling: 100 });
  const completed = JSON.parse(await fs.readFile(savePath));
  assert.equal(completed.completed, 1);
  assert.equal(completed.phase, 'short');
  assert.equal(completed.status, 'ready');
  if (process.platform !== 'linux') {
    assert.equal(await application.evaluate(({ BrowserWindow }) => {
      globalThis.smokeTray.emit('click');
      globalThis.smokeMenu.items.find(item => item.label === 'Open Stilltime').click();
      return BrowserWindow.getAllWindows()[0].isVisible();
    }), true);
  }
  await application.close();
  application = await launch();
  application.context().setDefaultTimeout(12000);
  const reopened = await application.firstWindow({ timeout: 12000 });
  await reopened.waitForURL('stilltime://app/index.html');
  assert.deepEqual(await reopened.evaluate(() => window.focusDesktop.getState()), completed);
  // The tray pause on Windows and macOS splits a single focus into two segments.
  assert.deepEqual(completed.history.map(entry => entry.complete),
    process.platform === 'linux' ? [true] : [false, true]);
  assert.equal(completed.history.reduce((ms, entry) => ms + entry.end - entry.start, 0),
    fixture.remaining * 1000);
  const weekly=path.join(profile,'demo','Journal','weekly');
  await fs.mkdir(weekly,{recursive:true});
  const today=new Date();
  const filename='Weekly Review '+today.getFullYear()+'-'+String(today.getMonth()+1).padStart(2,'0')+'-'+weekOf(today).key.slice(-3)+'.md';
  const file=path.join(weekly,filename);
  await application.evaluate(({dialog},root)=>{
    dialog.showOpenDialog=async()=>({filePaths:[root]});
  },path.join(profile,'demo'));
  await reopened.locator('#weekly').click();
  await reopened.locator('#vault').click();
  await reopened.getByText('Change vault · demo').waitFor();
  await reopened.locator('#idea').fill('Queued item');
  await reopened.locator('#capture button').click();
  await reopened.locator('#board').waitFor({state:'hidden'});
  await fs.writeFile(file,'## Log\n- [ ] Draft\n## Review\n');
  await reopened.keyboard.press('Control+k');
  await reopened.getByRole('button',{name:'Draft',exact:true}).waitFor();
  await reopened.getByText('Retry save').click();
  await reopened.getByRole('button',{name:'Queued item',exact:true}).waitFor();
  await reopened.locator('#idea').fill('Read later');
  await reopened.locator('#capture button').click();
  await reopened.locator('#weekly').click();
  await reopened.getByRole('button',{name:'Draft',exact:true}).click();
  await reopened.waitForFunction(async()=> (await window.focusDesktop.getState()).task?.title==='Draft');
  await reopened.locator('#weekly').click();
  await reopened.getByRole('button',{name:'Complete Draft',exact:true}).click();
  await reopened.waitForFunction(async()=>!(await window.focusDesktop.getState()).task);
  assert.equal(await fs.readFile(file,'utf8'),'## Log\n- [x] Draft\n\n### Inbox\n- [ ] Queued item\n- [ ] Read later\n## Review\n');
  await reopened.locator('#board .close').click();
  await musicSmoke(reopened);
  console.log('Passed: offline audio, repeat modes and persisted playlists.');
  if (process.env.STILLTIME_NETEASE_SMOKE) {
    await reopened.locator('#music-button').click();
    await reopened.locator('#new-list summary').click();
    await reopened.locator('#share').fill('3778678');
    const opened=application.waitForEvent('window');
    await reopened.locator('#netease button').click();
    const music=await opened;
    await music.locator('#player li').first().waitFor({timeout:30000});
    assert.equal(await music.evaluate(()=>typeof window.focusDesktop),'undefined');
    console.log('NetEase tracks loaded:',await music.locator('#player li').count());
    await reopened.locator('#stop-player').click();
  }
  console.log('Passed: Weekly, deferred capture, file watching, selection, checked source.');
  console.log('Passed: desktop loading, IPC, native fullscreen, display wake lock, available tray controls, completion chime, persistence, and relaunch.');
} finally {
  if (application) await application.close();
  if (path.dirname(profile) === os.tmpdir() && path.basename(profile).startsWith('stilltime-desktop-smoke-')) {
    await fs.rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}
