// Store numeric IDs only. Shared text and URLs never become iframe sources.
export function neteaseId(value) {
  const text = value.trim();
  const valid = (id) => (/^[1-9]\d{0,19}$/.test(id) ? id : null);
  if (valid(text)) return text;
  const link = text.match(/https?:\/\/[^\s]+/i)?.[0];
  if (!link) return null;
  try {
    const url = new URL(link);
    if (!['music.163.com', 'y.music.163.com'].includes(url.hostname)) return null;
    const page = url.hash.startsWith('#/') ? new URL(url.hash.slice(1), url.origin) : url;
    if (!/^\/(?:m\/)?playlist\/?$/.test(page.pathname)) return null;
    return valid(page.searchParams.get('id'));
  } catch {
    return null;
  }
}

export function playlistUrl(id, embed = false) {
  if (typeof id !== 'string' || neteaseId(id) !== id) throw Error('Invalid playlist ID.');
  return (
    'https://music.163.com/' +
    (embed ? 'outchain/player?type=0&id=' + id + '&auto=0&height=330' : 'playlist?id=' + id)
  );
}

export const isList = (file) => /\.m3u8?$/i.test(file.name);
export const isAudio = (file) =>
  file.type.startsWith('audio/') || /\.(mp3|wav|flac|m4a|aac|oga|ogg|opus|webm)$/i.test(file.name);

// File pickers do not grant access to paths written in a playlist. Match
// only explicitly selected files and never fetch URLs from an imported list.
export async function orderedFiles(files) {
  const lists = files.filter(isList);
  const audio = files.filter((f) => !isList(f) && isAudio(f));
  if (lists.length > 1) throw Error('Choose one M3U playlist at a time.');
  if (!lists.length) {
    if (!audio.length) throw Error('Select audio files to import.');
    return audio;
  }
  const names = (await lists[0].text())
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'));
  if (!names.length) throw Error('Empty playlist.');
  return names.map((line) => {
    const name = line.split(/[\\/]/).pop();
    const matches = audio.filter((file) => file.name === name);
    if (matches.length !== 1)
      throw Error('Select the playlist together with one matching file for ' + name + '.');
    return matches[0];
  });
}

export function nextIndex(index, length, mode) {
  if (!length) return -1;
  if (mode === 'one') return index;
  if (index + 1 === length && mode === 'once') return -1;
  return (index + 1) % length;
}
