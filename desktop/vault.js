import fs from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { weekOf, dateKey } from '../web/week.js';

const hash = (text) => createHash('sha256').update(text).digest('hex');
const filename = /^Weekly Review (\d{4})-(0[1-9]|1[012])-W(0[1-9]|[1-4]\d|5[0-3])\.md$/i;
const conflict = 'Note changed or task is ambiguous. Refresh and check the original Log.';
function validDate(value) {
  return /^\d{4}-\d\d-\d\d$/.test(value) && dateKey(new Date(value + 'T12:00')) === value;
}

export function parseNote(name, text, root = '') {
  const [, year, month, num] = name.match(filename);
  // The vault template uses calendar year with ISO week number.
  const week =
    +year + (month === '12' && num === '01' ? 1 : month === '01' && +num > 50 ? -1 : 0) + '-W' + num;
  const lines = text.split(/\r?\n/);
  const version = hash(text);
  const tasks = [];
  let log = false,
    section = '',
    fence = '',
    end = -1,
    inbox = -1,
    logs = 0,
    boxes = 0,
    theme = '',
    inTheme = false;
  const parents = [];
  for (const [i, line] of lines.entries()) {
    if (fence) {
      if (line.trim().startsWith(fence) && /^[~`]+$/.test(line.trim())) fence = '';
      continue;
    }
    const marker = line.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      fence = marker[1];
      continue;
    }
    const heading = line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*$/);
    if (heading) {
      const level = heading[1].length,
        title = heading[2].trim();
      if (log && level <= 3 && inbox === Infinity) inbox = i;
      if (level <= 2) {
        if (log) end = i;
        log = level === 2 && /^Log$/i.test(title);
        if (log) logs++;
        inTheme = title === '本周的命题';
        section = '';
      } else if (log && level === 3) {
        section = title;
        if (/^Inbox$/i.test(title)) {
          inbox = Infinity;
          boxes++;
        }
      }
      parents.length = 0;
      continue;
    }
    if (inTheme && !theme && line.trim()) theme = line.trim();
    if (!log) continue;
    const match = line.match(/^(\s*)[-*+] \[([ xX])\]\s+(.+)$/);
    if (!match) continue;
    const [, indent, status, body] = match;
    while (parents.length && parents.at(-1).indent >= indent.length) parents.pop();
    const context = parents.map((p) => p.title);
    parents.push({ indent: indent.length, title: body });
    if (/#tmp\b/i.test(body)) continue;
    const due = body.match(/📅\s*(\d{4}-\d\d-\d\d)/)?.[1];
    const block = body.match(/\s\^([\w-]+)\s*$/)?.[1];
    const title = body
      .replace(/(?:📅|✅|➕|🛫|⏳)\s*\d{4}-\d\d-\d\d/g, '')
      .replace(/\s\^[\w-]+\s*$/, '')
      .trim();
    const id = hash(JSON.stringify([root, name, block ? ['^', block] : [section, ...context, title]]));
    tasks.push({
      id,
      version,
      name,
      week,
      line: i,
      title,
      block,
      section,
      depth: context.length,
      done: status !== ' ',
      inbox: /^Inbox$/i.test(section),
      due: validDate(due) ? due : null,
      recurring: body.includes('🔁'),
    });
  }
  if (log) end = lines.length;
  if (inbox === Infinity) inbox = end;
  return {
    name,
    week,
    theme,
    version,
    tasks,
    end,
    inbox,
    canAppend: logs === 1 && boxes <= 1 && !(log && fence),
  };
}

export function appendCapture(note, text, item) {
  if (!note.canAppend) throw Error('Check the Log and Inbox headings in your Weekly.');
  const nl = text.includes('\r\n') ? '\r\n' : '\n';
  // Count lines exactly as the parser does, preserving mixed line endings.
  const lines = text.split('\n');
  const additions = [];
  if (note.inbox < 0) additions.push('', '### Inbox');
  additions.push('- [ ] ' + item.title + (item.due ? ' 📅 ' + item.due : ''));
  let at = note.inbox < 0 ? note.end : note.inbox;
  while (at > 0 && !lines[at - 1].trim()) at--;
  if (at === lines.length) return text + nl + additions.join(nl);
  lines.splice(at, 0, additions.join(nl) + nl.slice(0,-1));
  return lines.join('\n');
}

export class Vault {
  constructor(root) {
    this.root = fs.realpathSync(root);
    this.dir = path.join(this.root, 'Journal', 'weekly');
    this.notes = new Map();
    this.scan();
  }
  check() {
    if (fs.realpathSync(this.dir) !== this.dir) throw Error('Use a local Weekly folder without symlinks.');
  }
  read(name) {
    this.check();
    const file = path.join(this.dir, name);
    if (!filename.test(name) || !fs.lstatSync(file).isFile()) throw Error(conflict);
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(fs.readFileSync(file));
  }
  scan(changed) {
    this.check();
    const names = changed ? [changed] : fs.readdirSync(this.dir);
    if (!changed) this.notes.clear();
    for (const name of names) {
      if (!filename.test(name)) continue;
      this.notes.delete(name);
      try {
        this.notes.set(name, parseNote(name, this.read(name), this.root));
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
  }
  weekly(key) {
    const matches = [...this.notes.values()].filter((n) => n.week === key);
    if (matches.length > 1) throw Error('Multiple Weekly notes for this week. Check the vault.');
    return matches[0];
  }
  task(ref) {
    const note = this.notes.get(ref.name);
    const matches = note?.tasks.filter((t) => t.id === ref.id) || [];
    if (matches.length !== 1 || note.version !== ref.version) throw Error(conflict);
    return matches[0];
  }
  write(note, edit) {
    const text = this.read(note.name);
    if (hash(text) !== note.version) throw Error(conflict);
    const next = edit(text);
    const file = path.join(this.dir, note.name);
    const temp = path.join(this.dir, '.stilltime-' + randomUUID());
    try {
      fs.writeFileSync(temp, next, { flag: 'wx', mode: fs.statSync(file).mode & 0o777 });
      if (this.read(note.name) !== text) throw Error(conflict);
      fs.renameSync(temp, file);
    } finally {
      fs.rmSync(temp, { force: true });
    }
    this.notes.set(note.name, parseNote(note.name, next, this.root));
  }
  complete(ref) {
    const task = this.task(ref);
    if (task.recurring || task.done) throw Error('Manage this task in Obsidian.');
    this.write(this.notes.get(task.name), (text) => {
      const lines = text.split('\n');
      lines[task.line] = lines[task.line].replace('[ ]', '[x]');
      return lines.join('\n');
    });
  }
  capture(item) {
    const note = this.weekly(item.week);
    if (!note) return false;
    this.write(note, (text) => appendCapture(note, text, item));
    return true;
  }
  uri(note, task) {
    const anchor = task?.block ? '#^' + task.block : task ? '#Log' : '';
    return (
      'obsidian://open?vault=' +
      encodeURIComponent(path.basename(this.root)) +
      '&file=' +
      encodeURIComponent('Journal/weekly/' + note.name + anchor)
    );
  }
}

export function captureItem(title, due = '', date = new Date()) {
  if (
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 500 ||
    /[\r\n\0]/.test(title) ||
    typeof due !== 'string' ||
    (due && !validDate(due))
  )
    throw Error('Enter a single line and a valid date.');
  return { title: title.trim(), due, week: weekOf(date).key, id: randomUUID() };
}
