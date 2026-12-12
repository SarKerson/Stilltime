import { isAudio, isList, neteaseId, playlistUrl, orderedFiles, nextIndex } from './playlist.js';

const el = (id) => document.getElementById(id);
const uid = () => crypto.getRandomValues(new Uint32Array(4)).join('-');
const empty = { revision: 0, lists: [], mode: 'all', active: null };

function openLibrary() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('stilltime-music', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('music');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function read(db, key) {
  return new Promise((resolve, reject) => {
    const request = db.transaction('music').objectStore('music').get(key);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

// Commit the index and its audio together. Only the currently playing
// file is read back into a blob URL, even for a large library.
function commit(db, next, additions = [], removals = []) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('music', 'readwrite');
    const store = tx.objectStore('music');
    const current = store.get('index');
    let failure;
    current.onsuccess = () => {
      if ((current.result?.revision || 0) !== next.revision - 1) {
        failure = Error('Music changed in another window. Reload to continue.');
        tx.abort();
        return;
      }
      for (const [key, file] of additions) store.put(file, key);
      for (const key of removals) store.delete(key);
      store.put(next, 'index');
    };
    tx.oncomplete = resolve;
    tx.onabort = () => reject(failure || Error('Could not save the playlist. Check available storage.'));
  });
}

export function setupMusic(desktop, reveal) {
  const panel = el('music'),
    audio = el('audio'),
    picker = el('audio-files');
  const menu = el('playlists'),
    mode = el('repeat');
  let db,
    library = empty,
    index = 0,
    generation = 0,
    objectUrl,
    appendTo;
  const current = () => library.lists.find((list) => list.id === library.active);
  function report(error) {
    el('music-error').textContent = error?.message || '';
    if (error) panel.scrollTop = 0;
  }
  function highlight() {
    [...el('tracks').children].forEach((row, i) => row.setAttribute('aria-current', index === i));
    el('music-button').classList.toggle('active', !audio.paused);
  }
  function stop() {
    generation++;
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    highlight();
  }
  async function load(position, play = true) {
    const list = current();
    if (!list?.tracks?.length) return;
    report();
    index = (position + list.tracks.length) % list.tracks.length;
    stop();
    const token = generation;
    try {
      const blob = await read(db, list.tracks[index].id);
      if (token !== generation) return;
      if (!blob) throw Error('Track missing. Import it again.');
      objectUrl = URL.createObjectURL(blob);
      audio.src = objectUrl;
      if (play) await audio.play();
    } catch (error) {
      if (token === generation)
        report(error.name === 'NotSupportedError' ? Error('Cannot play this file. Try MP3 or WAV.') : error);
    }
  }
  function online() {
    const id = current().netease;
    if (desktop) desktop.showPlayer(id).catch(report);
    else window.open(playlistUrl(id, true), '_blank', 'noopener,noreferrer');
  }
  function draw() {
    const list = current();
    menu.replaceChildren(...library.lists.map((item) => new Option(item.name, item.id)));
    menu.value = library.active || '';
    mode.value = library.mode;
    el('library-controls').hidden = !list;
    el('local-player').hidden = !list?.tracks;
    el('online-player').hidden = !list?.netease;
    el('new-list').open = !list;
    el('tracks').replaceChildren(
      ...(list?.tracks || []).map((track, i) => {
        const row = document.createElement('li');
        const pick = document.createElement('button');
        pick.className = 'link';
        pick.textContent = i + 1 + '. ' + track.name;
        pick.title = track.name;
        pick.onclick = () => load(i);
        row.append(pick);
        if (list.tracks.length > 1) {
          const remove = document.createElement('button');
          remove.className = 'link';
          remove.textContent = '×';
          remove.setAttribute('aria-label', 'Remove ' + track.name);
          remove.onclick = () =>
            edit(async () => {
              const tracks = list.tracks.filter((t) => t.id !== track.id);
              const lists = library.lists.map((l) => (l.id === list.id ? { ...list, tracks } : l));
              await save({ lists }, [], [track.id]);
              if (i === index) await load(index, !audio.paused);
              else if (i < index) index--;
            });
          row.append(remove);
        }
        return row;
      }),
    );
    highlight();
  }
  async function save(patch, additions, removals) {
    const next = { ...library, ...patch, revision: library.revision + 1 };
    await commit(db, next, additions, removals);
    library = next;
  }
  async function activate(id) {
    await save({ active: id });
    stop();
    if (desktop && current()?.tracks) await desktop.stopPlayer();
    if (current()?.netease && desktop) online();
    else await load(0, false);
  }
  let queue = Promise.resolve();
  function edit(fn) {
    queue = queue
      .then(async () => {
        report();
        if (!db) {
          const connection = await openLibrary();
          library = (await read(connection, 'index')) || empty;
          db = connection;
          draw();
          await load(0, false);
        }
        await fn();
        draw();
      })
      .catch((error) => {
        draw();
        report(error);
      });
  }
  function open() {
    panel.showModal();
    reveal();
    edit(async () => {});
  }
  function add(files, existing) {
    const name = el('list-name').value.trim();
    edit(async () => {
      const ordered = await orderedFiles(files);
      const tracks = ordered.map((file) => ({ id: uid(), name: file.name }));
      const old = library.lists.find((l) => l.id === existing);
      const id = old?.id || uid();
      const title = files.find(isList)?.name || ordered[0].name;
      const list = old
        ? { ...old, tracks: [...old.tracks, ...tracks] }
        : { id, name: name || title.replace(/\.[^.]+$/, ''), tracks };
      const lists = old ? library.lists.map((l) => (l.id === id ? list : l)) : [...library.lists, list];
      await save(
        { active: id, lists },
        tracks.map((t, i) => [t.id, ordered[i]]),
      );
      el('list-name').value = '';
      if (!old) {
        if (desktop) await desktop.stopPlayer();
        await load(0, false);
      }
    });
  }
  el('music-button').onclick = open;
  panel.querySelector('.close').onclick = () => panel.close();
  panel.onclose = reveal;
  el('import-tracks').onclick = () => {
    appendTo = null;
    picker.click();
  };
  el('append-tracks').onclick = () => {
    appendTo = library.active;
    picker.click();
  };
  picker.onchange = () => {
    if (picker.files.length) add([...picker.files], appendTo);
    picker.value = '';
  };
  el('netease').onsubmit = (e) => {
    e.preventDefault();
    const id = neteaseId(el('share').value);
    if (!id)
      return report(Error('Use a full NetEase playlist link or numeric ID. Expand short links first.'));
    const name = el('list-name').value.trim() || '网易云音乐 · ' + id;
    edit(async () => {
      const list = library.lists.find((l) => l.netease === id);
      if (list) await activate(list.id);
      else {
        const active = uid();
        await save({ active, lists: [...library.lists, { id: active, name, netease: id }] });
        stop();
        if (desktop) online();
      }
      el('list-name').value = el('share').value = '';
    });
  };
  menu.onchange = () => {
    const id = menu.value;
    edit(() => activate(id));
  };
  el('remove-playlist').onclick = () => {
    const list = current();
    if (!list || !confirm('Remove ' + list.name + ' and its tracks from Stilltime?')) return;
    edit(async () => {
      const lists = library.lists.filter((l) => l.id !== list.id);
      await save(
        { lists, active: lists[0]?.id || null },
        [],
        list.tracks?.map((t) => t.id),
      );
      stop();
      if (list.netease && desktop) await desktop.stopPlayer();
      await load(0, false);
    });
  };
  el('previous-track').onclick = () => load(index - 1);
  el('next-track').onclick = () => load(index + 1);
  mode.onchange = () => {
    const value = mode.value;
    edit(() => save({ mode: value }));
  };
  audio.onplay = audio.onpause = highlight;
  audio.onerror = () => {
    if (audio.hasAttribute('src')) report(Error('Cannot play this track. Try another file or format.'));
  };
  audio.onended = () => {
    const next = nextIndex(index, current().tracks.length, library.mode);
    if (next >= 0) load(next);
  };
  el('load-player').onclick = online;
  el('stop-player').hidden = !desktop;
  el('stop-player').onclick = () => desktop.stopPlayer().catch(report);
  el('external').onclick = () => {
    const id = current().netease;
    if (desktop) desktop.openMusic(id).catch(report);
    else window.open(playlistUrl(id), '_blank', 'noopener,noreferrer');
  };
  return (files) => {
    if (files.some((f) => /\.ncm$/i.test(f.name))) {
      if (!panel.open) open();
      edit(() => {
        throw Error('Encrypted NCM files cannot be played. Use a NetEase playlist link or local MP3 / WAV.');
      });
      return true;
    }
    if (!files.some((f) => isAudio(f) || isList(f))) return false;
    if (!panel.open) open();
    add(files);
    return true;
  };
}
