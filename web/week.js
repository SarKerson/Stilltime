// ISO weeks use the year of Thursday, even around New Year.
export function dateKey(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return [date.getFullYear(), pad(date.getMonth() + 1), pad(date.getDate())].join('-');
}

export function weekOf(date = new Date(), offset = 0) {
  const monday = new Date(date);
  monday.setHours(12, 0, 0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + offset * 7);
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = new Date(monday);
    day.setDate(day.getDate() + i);
    return dateKey(day);
  });
  const year = days[3].slice(0, 4);
  const n = 1 + Math.floor((Date.parse(days[3]) - Date.parse(year + '-01-01')) / 604800000);
  return { key: year + '-W' + String(n).padStart(2, '0'), days };
}

export function lastSeven(date = new Date()) {
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(date);
    d.setDate(d.getDate() + i - 6);
    return dateKey(d);
  });
  return { days };
}

export function group(task, week) {
  if (task.done) return task.week === week.key ? 'Completed' : null;
  if (task.due) {
    if (task.due < week.days[0]) return 'Overdue';
    return task.due > week.days[6] ? 'Future' : 'This week';
  }
  if (task.week < week.key) return 'Unscheduled · earlier weeks';
  if (task.week > week.key) return 'Future';
  return task.inbox ? 'Inbox' : 'This week';
}

// A running focus segment starts at deadline minus remaining. Pausing,
// resetting or changing task closes it. Settings changes leave it intact.
export function track(before, after, now) {
  const running = (s) => s.phase === 'focus' && s.status === 'running';
  if (!running(before) || (running(after) && before.task?.id === after.task?.id)) return after;
  const end = Math.min(now, before.deadline);
  const start = before.deadline - Math.round(before.remaining * 1000);
  if (end <= start) return after;
  const entry = { start, end, task: before.task, complete: after.completed > before.completed };
  return { ...after, history: [...(before.history || []), entry] };
}

export function summary(entries, week) {
  const days = Array(7).fill(0);
  const totals = new Map();
  let count = 0;
  for (const { start, end, task, complete } of entries) {
    const id = task?.id || '';
    if (!totals.has(id))
      totals.set(id, { title: task?.title || 'Unassigned', all: 0, ms: 0, count: 0, sessions: 0 });
    const row = totals.get(id);
    row.all += end - start;
    if (complete) row.sessions++;
    for (let t = start; t < end; ) {
      const day = new Date(t);
      const i = week.days.indexOf(dateKey(day));
      const next = Math.min(end, day.setHours(24, 0, 0, 0));
      if (i >= 0) {
        days[i] += next - t;
        row.ms += next - t;
        if (complete && next === end) {
          count++;
          row.count++;
        }
      }
      t = next;
    }
  }
  return { days, totals, count, ms: days.reduce((a, b) => a + b, 0) };
}
