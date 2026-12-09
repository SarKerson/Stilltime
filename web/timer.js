const defaultSettings = { focus: 25, short: 5, long: 15, sound: true };
const phases = ['focus', 'short', 'long'];
const maxMinutes = 180;

export function createState() {
  return {
    phase: 'focus',
    status: 'ready',
    remaining: defaultSettings.focus * 60,
    deadline: null,
    completed: 0,
    settings: { ...defaultSettings },
  };
}

function mergeSettings(current, updates) {
  const settings = { ...current };
  for (const phase of phases) {
    const minutes = updates?.[phase];
    if (Number.isInteger(minutes) && minutes >= 1 && minutes <= maxMinutes) {
      settings[phase] = minutes;
    }
  }
  if (typeof updates?.sound === 'boolean') settings.sound = updates.sound;
  return settings;
}

function readyPhase(state, phase) {
  return { ...state, phase, status: 'ready', deadline: null, remaining: state.settings[phase] * 60 };
}

function settle(state, now) {
  if (state.status !== 'running' || now < state.deadline) return state;
  if (state.phase !== 'focus') return readyPhase(state, 'focus');
  const completed = state.completed + 1;
  const phase = completed % 4 === 0 ? 'long' : 'short';
  return readyPhase({ ...state, completed }, phase);
}

export function restoreState(raw, now = Date.now()) {
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return createState();
    }
  }
  const state = createState();
  if (!raw || typeof raw !== 'object') return state;
  state.settings = mergeSettings(state.settings, raw.settings);
  state.completed = Number.isSafeInteger(raw.completed) && raw.completed >= 0 ? raw.completed : 0;
  const ready = readyPhase(state, phases.includes(raw.phase) ? raw.phase : 'focus');
  if (!Number.isFinite(raw.remaining) || raw.remaining <= 0 || raw.remaining > maxMinutes * 60) return ready;
  if (raw.status === 'paused') return { ...ready, status: 'paused', remaining: raw.remaining };
  if (raw.status !== 'running' || !Number.isSafeInteger(raw.deadline)) return ready;
  return settle({ ...ready, status: 'running', remaining: raw.remaining, deadline: raw.deadline }, now);
}

export function transition(previous, action, now = Date.now()) {
  const state = settle(previous, now);
  switch (action.type) {
    case 'toggle': {
      // A late pause click belongs to the expired session. Leave its successor ready.
      if (state !== previous) return state;
      if (state.status === 'running') {
        const remaining = (state.deadline - now) / 1000;
        return { ...state, status: 'paused', remaining, deadline: null };
      }
      return { ...state, status: 'running', deadline: now + Math.round(state.remaining * 1000) };
    }
    case 'reset':
      return readyPhase(state, state.phase);
    case 'settings': {
      const settings = mergeSettings(state.settings, action.settings);
      const remaining = state.status === 'ready' ? settings[state.phase] * 60 : state.remaining;
      return { ...state, settings, remaining };
    }
    default:
      return state;
  }
}

export function remainingSeconds(state, now = Date.now()) {
  const seconds = state.status === 'running' ? (state.deadline - now) / 1000 : state.remaining;
  return Math.max(0, Math.ceil(seconds));
}

export function formatTime(seconds) {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, '0');
  return minutes + ':' + String(seconds % 60).padStart(2, '0');
}
