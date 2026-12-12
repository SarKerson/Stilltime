import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Vault, parseNote, captureItem } from '../desktop/vault.js';
import { summary, track, weekOf, group } from '../web/week.js';
import { createState, transition } from '../web/timer.js';

const name = 'Weekly Review 2026-10-W42.md';
const source = [
  '## Habits',
  '- [ ] skip',
  '## 本周的命题',
  'Build',
  '## Task this week',
  '```tasks',
  '- [ ] skip',
  '```',
  '## Log',
  '### Monday',
  '- [ ] Parent',
  '  - [ ] Write 📅 2026-10-22 ^abc',
  '- [ ] Ignore #tmp',
  '~~~md',
  '- [ ] example',
  '~~~',
  '### Inbox',
  '- [ ] Idea',
  '## Review',
  '- [ ] skip',
  '',
].join('\r\n');
function fixture(t, text = source) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'stilltime-vault-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'Journal', 'weekly');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, text);
  return { file, vault: new Vault(root) };
}

test('only Log tasks, including subtasks, are grouped across ISO weeks', () => {
  const note = parseNote(name, source);
  assert.equal(note.theme, 'Build');
  assert.deepEqual(
    note.tasks.map((t) => t.title),
    ['Parent', 'Write', 'Idea'],
  );
  const [parent, child, idea] = note.tasks;
  assert.equal(child.depth, 1);
  assert.equal(child.block, 'abc');
  const current = weekOf(new Date(2026, 9, 15));
  const next = weekOf(new Date(2026, 9, 22));
  assert.equal(group(child, current), 'Future');
  assert.equal(group(child, next), 'This week');
  assert.equal(group(child, weekOf(new Date(2026, 9, 29))), 'Overdue');
  assert.equal(group(parent, next), 'Unscheduled · earlier weeks');
  assert.equal(group(idea, current), 'Inbox');
  assert.equal(weekOf(new Date(2021, 0, 1)).key, '2020-W53');
  assert.equal(parseNote('Weekly Review 2021-01-W53.md', '').week, '2020-W53');
});
test('only the source checkbox changes, preserving CRLF, tags and block IDs', (t) => {
  const { file, vault } = fixture(t);
  const task = vault.weekly('2026-W42').tasks[1];
  vault.complete(task);
  assert.equal(fs.readFileSync(file, 'utf8'), source.replace('[ ] Write', '[x] Write'));
  assert.throws(() => vault.complete(task), /ambiguous/);
});
test('external edits and ambiguous duplicates reject writes', (t) => {
  const { file, vault } = fixture(t);
  const task = vault.weekly('2026-W42').tasks[1];
  fs.writeFileSync(file, source + 'edit');
  assert.throws(() => vault.complete(task), /changed/);
  assert.equal(fs.readFileSync(file, 'utf8'), source + 'edit');
  fs.writeFileSync(file, '## Log\n- [ ] repeat\n- [ ] repeat');
  vault.scan();
  assert.throws(() => vault.complete(vault.weekly('2026-W42').tasks[0]), /ambiguous/);
});
test('capture inserts inside Inbox, never into another week or heading', (t) => {
  const { file, vault } = fixture(t);
  assert.equal(vault.capture(captureItem('later', '', new Date(2026, 9, 21))), false);
  vault.capture(captureItem('A', '2026-10-22', new Date(2026, 9, 15)));
  assert.equal(
    fs.readFileSync(file, 'utf8'),
    source.replace('## Review', '- [ ] A 📅 2026-10-22\r\n## Review'),
  );
  assert.throws(() => captureItem('bad\n## heading'));
  assert.throws(() => captureItem('bad', '2026-02-30'));
});
test('creates a single Inbox and rejects a missing Log', (t) => {
  const { file, vault } = fixture(t, '## Log\ntext\n## Review');
  const item = captureItem('Test', '', new Date(2026, 9, 15));
  vault.capture(item);
  vault.capture(item);
  assert.equal(fs.readFileSync(file, 'utf8'), '## Log\ntext\n\n### Inbox\n- [ ] Test\n- [ ] Test\n## Review');
  fs.writeFileSync(file, '## Habits');
  vault.scan();
  assert.throws(() => vault.capture(item), /Log/);
});
test('focus ledger excludes pauses and breaks, retains resets and splits across weeks', () => {
  const date = new Date(2026, 9, 18, 23, 59, 50);
  let state = { ...createState(), task: { id: 'a', title: 'Write' } };
  function act(type, seconds) {
    const now = +date + seconds * 1000;
    state = track(state, transition(state, { type }, now), now);
  }
  act('toggle', 0);
  act('toggle', 15);
  act('toggle', 25);
  act('reset', 30);
  act('toggle', 40);
  act('tick', 1700);
  act('toggle', 1800);
  act('tick', 2400);
  assert.equal(state.history.length, 3);
  assert.equal(summary(state.history, weekOf(date)).ms, 10000);
  const stats = summary(state.history, weekOf(date, 1));
  assert.equal(stats.ms, 1510000);
  assert.equal(stats.count, 1);
  assert.equal(stats.totals.get('a').all, 1520000);
});

test('a stale capture is rejected even if only unrelated text changed', (t) => {
  const { file, vault } = fixture(t);
  fs.writeFileSync(file, source + 'changed');
  assert.throws(() => vault.capture(captureItem('idea', '', new Date(2026, 9, 15))), /changed/);
  assert.equal(fs.readFileSync(file, 'utf8'), source + 'changed');
});
test('a symlink cannot redirect a write outside the vault', { skip: process.platform === 'win32' }, (t) => {
  const { file, vault } = fixture(t);
  const task = vault.weekly('2026-W42').tasks[1];
  fs.renameSync(file, file + '.other');
  fs.symlinkSync(file + '.other', file);
  assert.throws(() => vault.complete(task));
  assert.equal(fs.readFileSync(file + '.other', 'utf8'), source);
});

test('mixed line endings keep the capture inside Log', t => {
  const { file, vault } = fixture(t, '## Log\r\n### Inbox\n- [ ] A\n## Review\r\ntext');
  vault.capture(captureItem('B', '', new Date(2026, 9, 15)));
  assert.equal(fs.readFileSync(file, 'utf8'), '## Log\r\n### Inbox\n- [ ] A\n- [ ] B\r\n## Review\r\ntext');
});
