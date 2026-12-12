import fs from 'node:fs';
import path from 'node:path';
import { Vault, captureItem } from './vault.js';

export function workspace({ directory, choose, open, select, notify }) {
  const file = path.join(directory, 'weekly.json');
  let config = { pending: [] },
    vault,
    watcher,
    warning = '';
  function save(next) {
    fs.writeFileSync(file + '.tmp', JSON.stringify(next), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
    config = next;
  }
  function connect(root) {
    const next = new Vault(root);
    const watch = fs.watch(next.dir, { persistent: false }, (_, name) => {
      if (next !== vault) return;
      try {
        next.scan(name);
        warning = '';
      } catch {
        warning = 'Weekly unavailable. Check the vault and refresh.';
      }
      notify();
    });
    watch.on('error', () => {
      warning = 'File watching stopped. Reconnect the vault.';
      notify();
    });
    watcher?.close();
    watcher = watch;
    vault = next;
    warning = '';
  }
  try {
    if (fs.existsSync(file)) config = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (config.root) connect(config.root);
  } catch {
    warning = 'Vault unavailable. Reconnect to resume.';
  }

  function snapshot() {
    const notes = [...(vault?.notes.values() || [])];
    return {
      warning,
      connected: !!vault,
      name: config.root && path.basename(config.root),
      tasks: notes.flatMap((n) => n.tasks),
      weeks: notes.map(({ week, theme }) => ({ week, theme })),
      pending: config.pending
        .filter((p) => p.root === config.root)
        .map(({ id, title, week }) => ({ id, title, week })),
    };
  }
  return async (action, data) => {
    try {
      if (action === 'get') return snapshot();
      if (action === 'refresh') {
        if (config.root) connect(config.root);
      } else if (action === 'connect') {
        const root = await choose();
        if (root) {
          connect(root);
          if (vault.root !== config.root) select(null);
          save({ ...config, root: vault.root });
        }
      } else if (action === 'select' && !data) {
        select(null);
      } else {
        if (!vault || vault.root !== config.root)
          throw Error('Choose a vault containing Journal/weekly first.');
        if (action === 'select') {
          const task = vault.task(data);
          if (task.done) throw Error('This task is already complete.');
          select({ id: task.id, title: task.title });
        } else if (action === 'complete') {
          vault.complete(data);
          select(null, data.id);
        } else if (action === 'open') {
          const task = data.id && vault.task(data);
          const note = task ? vault.notes.get(task.name) : vault.weekly(data.week);
          if (!note) throw Error('Create this Weekly in Obsidian first.');
          await open(vault.uri(note, task));
        } else if (action === 'capture') {
          const item = captureItem(data.title, data.due);
          if (!vault.capture(item))
            save({ ...config, pending: [...config.pending, { ...item, root: config.root }] });
        } else if (action === 'retry') {
          const item = config.pending.find((p) => p.id === data && p.root === vault.root);
          if (!item || !vault.capture(item)) throw Error('Create the original Weekly first, then retry.');
          save({ ...config, pending: config.pending.filter((p) => p !== item) });
        } else throw Error('Unknown Weekly action.');
      }
      return snapshot();
    } catch (error) {
      return { error: error.code ? 'Check access to the vault and Journal/weekly folder.' : error.message };
    }
  };
}
