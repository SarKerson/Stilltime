import { weekOf, group, summary, lastSeven } from './week.js';

const el = (id) => document.getElementById(id);
function node(tag, text, cls) {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
}
function button(text, action, label) {
  const e = node('button', text, 'link');
  e.onclick = action;
  if (label) e.setAttribute('aria-label', label);
  return e;
}
function duration(ms) {
  const min = Math.floor(ms / 60000);
  if (!min && ms) return Math.floor(ms / 1000) + 's';
  return (min >= 60 ? Math.floor(min / 60) + 'h ' : '') + (min % 60) + 'm';
}
function statistics(week, stats, rolling, toggle) {
  const bars = node('div', null, 'bars');
  stats.days.forEach((ms, i) => {
    const day = node('div');
    const bar = node('b');
    bar.style.height = Math.max(2, (40 * ms) / Math.max(...stats.days, 1)) + 'px';
    day.title = week.days[i] + ' · ' + duration(ms);
    day.append(
      node('small', duration(ms)),
      bar,
      ['S', 'M', 'T', 'W', 'T', 'F', 'S'][new Date(week.days[i] + 'T12:00').getDay()],
    );
    bars.append(day);
  });
  const list = node('details');
  list.append(node('summary', duration(stats.ms) + ' focused · ' + stats.count + ' sessions'));
  for (const row of stats.totals.values()) {
    if (row.ms)
      list.append(
        node(
          'p',
          row.title +
            ' · ' +
            duration(row.ms) +
            ' · ' +
            row.count +
            ' sessions · ' +
            duration(row.all) +
            ' / ' +
            row.sessions +
            ' sessions total',
          'hint',
        ),
      );
  }
  const periods = node('div', null, 'row');
  for (const [i, title] of ['Selected week', 'Last 7 days'].entries()) {
    const choice = button(title, () => toggle(Boolean(i)));
    choice.className = 'chip';
    choice.setAttribute('aria-pressed', rolling === Boolean(i));
    periods.append(choice);
  }
  list.open = !!el('stats').querySelector('details[open]');
  el('stats').replaceChildren(periods, bars, list);
}

export function setupBoard(api, message, reveal) {
  let data,
    state,
    rolling = false,
    offset = 0,
    week = weekOf();
  const panel = el('board');
  const show = el('show-task');
  try {
    show.checked = localStorage.getItem('hideTask') !== 'yes';
  } catch {}
  function clock() {
    const selected = data?.tasks.find((t) => t.id === state?.task?.id);
    el('task-name').textContent = selected?.title || state?.task?.title || '';
    el('task-name').hidden = !show.checked || !state?.task || state.phase !== 'focus';
  }
  async function call(action, payload) {
    try {
      const next = await api.weekly(action, payload);
      if (next.error) throw Error(next.error);
      data = next;
      clock();
      if (panel.open) draw();
      return true;
    } catch (error) {
      el('problem').textContent = error.message;
      el('problem').scrollIntoView({ block: 'nearest' });
      return false;
    }
  }
  function taskRow(task, stats) {
    const row = node('div', null, 'task-row');
    const current = task.id === state.task?.id;
    row.classList.toggle('selected', current);
    row.style.paddingLeft = Math.min(3, task.depth) * 12 + 'px';
    const ref = { name: task.name, id: task.id, version: task.version };
    const done = button(task.done ? '✓' : '○', () => call('complete', ref), 'Complete ' + task.title);
    done.disabled = task.done || task.recurring;
    if (task.recurring) done.title = 'Complete recurring tasks in Obsidian';
    const pick = button(task.title, async () => {
      if (current || (await call('select', ref))) panel.close();
    });
    pick.disabled = task.done;
    pick.setAttribute('aria-pressed', current);
    const ms = stats.totals.get(task.id)?.all;
    const meta = [task.due, ms && duration(ms)].filter(Boolean).join(' · ');
    if (meta) pick.append(node('small', meta));
    const origin = button(
      task.week.slice(-3) + ' ↗',
      () => call('open', ref),
      'Open ' + task.title + ' in Obsidian',
    );
    origin.title = task.name + ' / ' + task.section;
    row.append(done, pick, origin);
    return row;
  }
  function draw() {
    if (!state || !data) return;
    week = weekOf(new Date(), offset);
    el('week').textContent = week.key + ' · ' + week.days[0].slice(5) + ' — ' + week.days[6].slice(5);
    el('theme').textContent = data.weeks.find((w) => w.week === week.key)?.theme || '';
    el('vault').textContent = data.connected ? 'Change vault · ' + data.name : 'Choose Obsidian vault';
    el('vault-hint').textContent = data.connected
      ? 'Reading Log in Journal/weekly'
      : 'Choose a folder containing Journal/weekly to use tasks.';
    const linked = state.task && data.tasks.find((t) => t.id === state.task.id);
    const stale = state.task && (!linked || linked.done);
    el('problem').textContent =
      data.warning ||
      (stale ? 'Task changed or finished in Obsidian. Clear it or select another after this session.' : '');
    el('open-note').hidden = !data.connected;
    el('clear-task').hidden = !state.task;
    el('pending').replaceChildren(
      ...data.pending.map((item) => {
        const row = node('p', item.week + ' · ' + item.title + ' ', 'hint');
        row.append(button('Retry save', () => call('retry', item.id)));
        return row;
      }),
    );
    const now = Date.now();
    const entries = state.history || [];
    const active = state.phase === 'focus' && state.status === 'running';
    const period = rolling ? lastSeven() : week;
    const stats = summary(
      active
        ? [
            ...entries,
            {
              start: state.deadline - Math.round(state.remaining * 1000),
              end: Math.min(now, state.deadline),
              task: state.task,
            },
          ]
        : entries,
      period,
    );
    statistics(period, stats, rolling, (value) => {
      rolling = value;
      draw();
    });
    const tasks = el('tasks');
    const expanded = new Set([...tasks.querySelectorAll('details[open]')].map((d) => d.dataset.label));
    tasks.replaceChildren();
    const groups = ['This week', 'Inbox', 'Overdue', 'Unscheduled · earlier weeks', 'Future', 'Completed'];
    for (const label of groups) {
      const items = data.tasks.filter((t) => group(t, week) === label);
      if (!items.length) continue;
      const section = node('details');
      section.dataset.label = label;
      section.open =
        expanded.has(label) ||
        ['This week', 'Inbox'].includes(label) ||
        items.some((t) => t.id === state.task?.id);
      section.append(node('summary', label + ' · ' + items.length));
      items.sort((a, b) => (a.due || '').localeCompare(b.due || ''));
      for (const task of items) section.append(taskRow(task, stats));
      tasks.append(section);
    }
    if (data.connected && !tasks.children.length) tasks.append(node('p', 'No tasks in Log yet.', 'hint'));
  }
  function open(capture = false) {
    if (!panel.open) panel.showModal();
    reveal();
    if (capture) el('idea').focus();
    else panel.scrollTop = 0;
    call('get');
  }
  el('weekly').hidden = false;
  el('weekly').onclick = () => open();
  panel.querySelector('.close').onclick = () => panel.close();
  panel.onclose = reveal;
  el('vault').onclick = () => call('connect');
  el('refresh').onclick = () => call('refresh');
  el('open-note').onclick = () => call('open', { week: week.key });
  el('clear-task').onclick = () => call('select', null);
  el('prev').onclick = () => {
    offset--;
    rolling = false;
    draw();
  };
  el('next').onclick = () => {
    offset++;
    rolling = false;
    draw();
  };
  el('week').onclick = () => {
    offset = 0;
    rolling = false;
    draw();
  };
  show.onchange = () => {
    try {
      localStorage.setItem('hideTask', show.checked ? 'no' : 'yes');
    } catch {}
    clock();
  };
  el('capture').onsubmit = async (e) => {
    e.preventDefault();
    const submit = e.submitter || el('capture').querySelector('button');
    if (submit.disabled) return;
    submit.disabled = true;
    const queued = data?.pending.length || 0;
    if (await call('capture', { title: el('idea').value, due: el('due').value })) {
      el('capture').reset();
      panel.close();
      message(
        data.pending.length > queued
          ? 'Queued. Create this Weekly and retry in Weekly.'
          : 'Saved to this week’s Inbox',
      );
    }
    submit.disabled = false;
  };
  document.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !el('panel').open && !el('music').open) {
      e.preventDefault();
      open(true);
    }
  });
  api.onWeekly(() => call('get'));
  call('get');
  return (next) => {
    state = next;
    clock();
    if (panel.open) draw();
  };
}
