import assert from 'node:assert/strict';

// Generate a short, quiet PCM tone without shipping music or needing a codec.
function tone(frequency) {
  const rate = 8000,
    samples = rate / 2;
  const wav = Buffer.alloc(44 + samples * 2);
  wav.write('RIFF');
  wav.writeUInt32LE(wav.length - 8, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16);
  wav.writeUInt16LE(1, 20);
  wav.writeUInt16LE(1, 22);
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28);
  wav.writeUInt16LE(2, 32);
  wav.writeUInt16LE(16, 34);
  wav.write('data', 36);
  wav.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++)
    wav.writeInt16LE(Math.round(90 * Math.sin((2 * Math.PI * frequency * i) / rate)), 44 + 2 * i);
  return { name: frequency + '.wav', mimeType: 'audio/wav', buffer: wav };
}

export async function musicSmoke(page) {
  await page.locator('#music-button').click();
  await page.locator('#list-name').fill('Quiet');
  await page.locator('#audio-files').setInputFiles([tone(220), tone(330)]);
  await page.locator('#tracks li').nth(1).waitFor();
  await page.evaluate(() => {
    window.heard = [];
    document.querySelector('#audio').addEventListener('playing', () => {
      window.heard.push(document.querySelector('#tracks [aria-current=true] button').textContent);
    });
  });
  await page.locator('#tracks li button').first().click();
  await page.locator('#music .close').click();
  await page.waitForFunction(() => window.heard.length >= 3);
  assert.deepEqual(await page.evaluate(() => window.heard.slice(0, 3)), [
    '1. 220.wav',
    '2. 330.wav',
    '1. 220.wav',
  ]);
  await page.locator('#music-button').click();
  await page.locator('#repeat').selectOption('one');
  await page.waitForFunction(() => window.heard.length >= 6);
  assert.equal(await page.evaluate(() => new Set(window.heard.slice(-2)).size), 1);
  await page.locator('#repeat').selectOption('once');
  await page.waitForFunction(() => document.querySelector('#audio').ended);
  await page.reload();
  await page.locator('#music-button').click();
  await page.getByText('2. 330.wav', { exact: true }).waitFor();
  assert.equal(await page.locator('#repeat').inputValue(), 'once');
  assert.equal(await page.locator('#playlists option:checked').textContent(), 'Quiet');
  await page.locator('#next-track').click();
  await page.waitForFunction(() => document.querySelector('#audio').currentTime > 0);
  await page.getByLabel('Remove 220.wav').click();
  await page.getByText('1. 330.wav', { exact: true }).waitFor();
  await page.locator('#music .close').click();
}
