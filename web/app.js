import { setupMusic } from './music.js';
import { gallery } from './gallery.js';
import { setupBoard } from './board.js';
import { createState, restoreState, transition, remainingSeconds, formatTime } from './timer.js';
import { setupPhotos } from './photos.js';

const byId = id => document.getElementById(id);
const desktop = window.focusDesktop;
const timerKey = 'stilltime.timer.v1';
const phases = { focus: 'Focus', short: 'Short break', long: 'Long break' };
const icons = {
  play: '<path d="M7 4.5v15l12-7.5z"/>',
  pause: '<path d="M7 5h3v14H7zm7 0h3v14h-3z"/>',
  reset: '<path d="M4 5v5h5M4.8 10a7.5 7.5 0 1 1-.1 4.6"/>',
  settings: '<path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2.3"/><circle cx="15" cy="17" r="2.3"/>',
  sound: '<path d="M10 5 5 9H2v6h3l5 4zM14 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  mute: '<path d="M10 5 5 9H2v6h3l5 4zM15 9l6 6m0-6-6 6"/>',
  expand: '<path d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"/>',
  contract: '<path d="M9 3v6H3m12-6v6h6m0 6h-6v6m-6 0v-6H3"/>',
  photo: '<rect x="2.5" y="4.5" width="19" height="15" rx="3"/><circle cx="8" cy="10" r="1.3"/><path d="m6 19 8-8 7 6"/>',
  chevron: '<path d="m7 14 5-5 5 5"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  upload: '<path d="M12 16V3m-5 5 5-5 5 5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4"/>'
};
function icon(el, name) {
  if (el.dataset.drawn === name) return;
  el.dataset.drawn = name;
  el.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24">' + icons[name] + '</svg>';
}
document.querySelectorAll('[data-icon]').forEach(el => icon(el, el.dataset.icon));
const panel = byId('panel');
const toggle = byId('toggle');
const preferences = byId('preferences');
const image = byId('landscape');
const fileInput = byId('photo-file');
let state = createState();
let audio;
let fullscreen = false;
let immersive = false;
let idleTimeout;
let messageTimeout;
let wake;
let photos, drawGallery, initialized=false;
const music=byId('music');
const dropMusic=setupMusic(desktop,reveal);
const board=byId('board');
const updateBoard=desktop && setupBoard(desktop,message,reveal);
function message(text) {
  byId('notice').textContent = text;
  clearTimeout(messageTimeout);
  messageTimeout = setTimeout(() => { byId('notice').textContent = ''; }, 4000);
}
function prepareAudio() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    if (audio.state !== 'running') audio.resume().catch(() => {});
  } catch { /* Audio is optional on embedded browsers. */ }
}
function chime() {
  prepareAudio();
  if (!audio) return;
  [660, 880].forEach((frequency, i) => {
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    const t = audio.currentTime + i * .19;
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(.001, t);
    gain.gain.exponentialRampToValueAtTime(.13, t + .02);
    gain.gain.exponentialRampToValueAtTime(.001, t + .85);
    osc.connect(gain).connect(audio.destination);
    osc.start(t); osc.stop(t + .88);
  });
}
async function updateWake() {
  const want = !desktop && fullscreen && state.status === 'running' && !document.hidden;
  if (!want) { if (wake) await wake.release().catch(() => {}); return; }
  if (!wake && navigator.wakeLock) {
    try {
      const lock = await navigator.wakeLock.request('screen');
      wake = lock;
      lock.addEventListener('release', () => { if (wake === lock) wake = null; });
      if (!fullscreen || state.status !== 'running') await lock.release();
    } catch { /* The device can decline a wake lock. */ }
  }
}
function reveal() {
  clearTimeout(idleTimeout);
  document.body.classList.remove('quiet');
  if (fullscreen && state.status === 'running' && !board.open && !panel.open && !music.open) {
    idleTimeout = setTimeout(() => {
      if (!board.open && !panel.open && !music.open && !document.activeElement?.matches('button:focus-visible, input:focus-visible')) {
        document.body.classList.add('quiet');
      }
    }, 2200);
  }
}
function displayTime() {
  const value = formatTime(remainingSeconds(state, Date.now()));
  if (byId('time').textContent !== value) byId('time').textContent = value;
  document.title = state.status === 'ready' ? 'Stilltime · ' + phases[state.phase] : value + ' · ' + phases[state.phase] + ' · Stilltime';
}
function render(next) {
  if (initialized && next.completed > state.completed && next.phase!=='focus') {
    initPhotos.then(async()=>{
      await photos?.advance();
      syncPhotoName();
      drawGallery?.();
    }).catch(err=>message(err.message));
  }
  initialized=true;
  state = next;
  updateBoard?.(state);
  displayTime();
  byId('phase-name').textContent = state.status === 'paused' ? phases[state.phase] + ' · Paused' : phases[state.phase];
  toggle.querySelector('span').textContent = state.status === 'running' ? 'Pause' : state.status === 'paused' ? 'Resume' : state.phase === 'focus' ? 'Start focus' : 'Start break';
  icon(toggle.querySelector('i'), state.status === 'running' ? 'pause' : 'play');
  byId('reset').hidden = state.status === 'ready';
  const session = state.phase === 'focus' ? state.completed % 4 + 1 : (state.completed - 1 + 4) % 4 + 1;
  byId('cycle-label').textContent = 'Session ' + session + ' of 4';
  document.querySelectorAll('.ticks b').forEach((el, i) => {
    el.className = i < session - 1 || (state.phase !== 'focus' && i === session - 1) ? 'done' : i === session - 1 ? 'current' : '';
  });
  const muteLabel = state.settings.sound ? 'Mute chime' : 'Enable chime';
  byId('sound').setAttribute('aria-label', muteLabel);
  byId('sound').title = muteLabel;
  icon(byId('sound').firstElementChild, state.settings.sound ? 'sound' : 'mute');
  reveal();
  updateWake();
}
function saveWeb(next) {
  try { localStorage.setItem(timerKey, JSON.stringify(next)); } catch { /* Keep working without storage. */ }
}
function webAction(action) {
  const previous = state;
  const next = transition(previous, action, Date.now());
  if (next === previous) { displayTime(); return; }
  if (previous.status === 'running' && previous.phase !== next.phase && next.settings.sound) chime();
  saveWeb(next);
  render(next);
}
async function send(action) {
  if (desktop) {
    try { await desktop.dispatch(action); } catch { message('Could not update the timer. Please try again.'); }
  } else webAction(action);
}
function setFullscreen(value) {
  fullscreen = Boolean(value);
  const label = fullscreen ? 'Exit fullscreen' : 'Enter fullscreen';
  byId('expand').title = label + ' (F)';
  byId('expand').setAttribute('aria-label', label);
  icon(byId('expand').firstElementChild, fullscreen ? 'contract' : 'expand');
  reveal();
  updateWake();
}
async function flipFullscreen() {
  try {
    if (desktop) return await desktop.toggleFullscreen();
    if (document.fullscreenElement) return await document.exitFullscreen();
    if (document.documentElement.requestFullscreen && document.fullscreenEnabled) {
      return await document.documentElement.requestFullscreen();
    }
    immersive = !immersive;
    setFullscreen(immersive);
  } catch { message('Fullscreen is unavailable in this window.'); }
}
function syncPhotoName() {
  let title = 'My photo';
  document.querySelectorAll('[data-backdrop]').forEach(button => {
    const active = image.src === new URL(button.dataset.backdrop, document.baseURI).href;
    button.setAttribute('aria-pressed', String(active));
    if (active) title = button.textContent.trim();
  });
  byId('scenery-name').textContent = title;
}
async function changePhoto(change) {
  byId('panel-error').textContent = '';
  try {
    if (!photos) await initPhotos;
    if (!photos) throw new Error('Photo controls are unavailable.');
    await change(); syncPhotoName();
    if (panel.open) panel.close();
  } catch (err) {
    if (panel.open) byId('panel-error').textContent = err.message;
    else message(err.message);
  }
}
function openPanel(kind) {
  const settings = kind === 'settings';
  preferences.hidden = !settings;
  byId('gallery').hidden = settings;
  byId('panel-title').textContent = settings ? 'Timer settings' : 'Backdrops';
  byId('panel-error').textContent = '';
  if (settings) for (const key of ['focus', 'short', 'long']) preferences.elements[key].value = state.settings[key];
  if (!settings) drawGallery?.();
  panel.showModal(); reveal();
}
toggle.addEventListener('click', () => { prepareAudio(); send({type:'toggle'}); });
byId('reset').addEventListener('click', () => send({type:'reset'}));
byId('sound').addEventListener('click', () => { prepareAudio(); send({type:'settings', settings:{sound:!state.settings.sound}}); });
byId('expand').addEventListener('click', flipFullscreen);
byId('scenery').addEventListener('click', () => openPanel('gallery'));
byId('settings').addEventListener('click', () => openPanel('settings'));
byId('close').addEventListener('click', () => panel.close());
panel.addEventListener('close', reveal);
panel.addEventListener('click', e => {
  if (e.target !== panel) return;
  const r = panel.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) panel.close();
});
preferences.addEventListener('submit', async e => {
  e.preventDefault();
  const values = Object.fromEntries(['focus','short','long'].map(key => [key, preferences.elements[key].valueAsNumber]));
  await send({type:'settings',settings:values}); panel.close();
});
byId('choose').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => {
  const files = [...fileInput.files]; if (files.length) changePhoto(() => photos.importFiles(files)); fileInput.value = '';
});
document.querySelectorAll('[data-backdrop]').forEach(button => button.addEventListener('click', () => changePhoto(() => photos.select(button.dataset.backdrop))));
document.addEventListener('dragover', e => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); });
document.addEventListener('drop', e => {
  if (!e.dataTransfer.files.length) return;
  e.preventDefault();
  const files = [...e.dataTransfer.files];
  if (dropMusic(files)) return;
  changePhoto(() => photos.importFiles(files));
});
let pointerControls = false;
document.addEventListener('pointerdown', () => { pointerControls = true; });
for (const event of ['pointermove','pointerdown','focusin','focusout']) document.addEventListener(event, reveal);
document.addEventListener('keydown', e => {
  if (e.key === 'Tab') pointerControls = false;
  if (music.open || board.open || panel.open || e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
  if (e.key === 'Escape' && immersive) { immersive = false; setFullscreen(false); }
  if (e.key.toLowerCase() === 'f') { e.preventDefault(); flipFullscreen(); }
  if (e.code === 'Space' && (pointerControls || !e.target.closest('button, input, [contenteditable]'))) {
    e.preventDefault();
    if (pointerControls && e.target instanceof HTMLButtonElement) e.target.blur();
    prepareAudio(); send({type:'toggle'});
  }
});
document.addEventListener('fullscreenchange', () => setFullscreen(Boolean(document.fullscreenElement)));
const initPhotos = setupPhotos({image, targets:[byId('phase'),byId('time'),byId('task-name')], defaultUrl:'./assets/pacific.webp'})
  .then(controller => { photos = controller; syncPhotoName();
    drawGallery=gallery(photos,changePhoto,syncPhotoName,text=>{byId('panel-error').textContent=text;});
    drawGallery(); })
  .catch(() => message('The backdrop could not be loaded.'));
if (desktop) {
  desktop.onState(render); desktop.onChime(chime); desktop.onFullscreen(setFullscreen);
  render(await desktop.getState()); setFullscreen(await desktop.isFullscreen());
} else {
  const restore = () => {
    let saved;
    try { saved = localStorage.getItem(timerKey); } catch {}
    render(restoreState(saved, Date.now()));
    if (saved && JSON.stringify(state) !== saved) saveWeb(state);
  };
  restore();
  window.addEventListener('storage', e => { if (e.key === timerKey) restore(); });
  if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
function refreshClock() {
  if (desktop) displayTime();
  else webAction({type:'tick'});
}
setInterval(refreshClock, 200);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { refreshClock(); updateWake(); } });
