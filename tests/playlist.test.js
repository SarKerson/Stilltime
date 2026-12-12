import test from 'node:test';
import assert from 'node:assert/strict';
import { neteaseId, playlistUrl, nextIndex, orderedFiles } from '../web/playlist.js';

test('NetEase shares resolve to trusted playlist URLs without forwarding extra parameters', () => {
  for (const source of [
    '123',
    '分享歌单 https://music.163.com/#/playlist?id=123&userid=456',
    'https://y.music.163.com/m/playlist?id=123',
    'https://music.163.com/playlist?id=123',
  ]) {
    assert.equal(neteaseId(source), '123');
  }
  for (const source of [
    'https://example.org/playlist?id=123',
    'https://music.163.com/song?id=123',
    '123<script>',
    '0',
    'https://music.163.com.example.org/playlist?id=123',
  ]) {
    assert.equal(neteaseId(source), null);
    assert.throws(() => playlistUrl(source));
  }
  assert.equal(playlistUrl('123'), 'https://music.163.com/playlist?id=123');
  assert.equal(
    playlistUrl('123', true),
    'https://music.163.com/outchain/player?type=0&id=123&auto=0&height=330',
  );
});
test('playlist boundaries and repeat modes', () => {
  assert.equal(nextIndex(0, 0, 'all'), -1);
  assert.equal(nextIndex(0, 2, 'once'), 1);
  assert.equal(nextIndex(1, 2, 'once'), -1);
  assert.equal(nextIndex(1, 2, 'one'), 1);
  assert.equal(nextIndex(1, 2, 'all'), 0);
  assert.equal(nextIndex(0, 1, 'all'), 0);
});
test('M3U uses explicit local files in playlist order and rejects missing or ambiguous tracks', async () => {
  const list = new File(['#EXTM3U\r\n#EXTINF:1,B\r\nAlbum/B.FLAC\r\nC:\\tracks\\A.mp3'], 'queue.m3u8');
  const a = new File([], 'A.mp3'),
    b = new File([], 'B.FLAC');
  assert.deepEqual(await orderedFiles([a, b, list]), [b, a]);
  await assert.rejects(orderedFiles([list, a]), /B.FLAC/);
  await assert.rejects(orderedFiles([list, a, b, b]), /matching/);
});
